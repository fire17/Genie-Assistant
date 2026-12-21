// One private database per Genie deployment. Only the authenticated account
// can enumerate its inbox. An account does not need to have signed in to receive.
import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

export const hash = data => createHash('sha256').update(data).digest('base64url');
export const token = () => randomBytes(32).toString('base64url');
export function requireThat(ok,code='invalid',status=400) {
  if (!ok) throw Object.assign(new Error(code),{code,status});
}

export function inboxStore(file,key,clock=Date.now) {
  requireThat(Buffer.isBuffer(key) && key.length===32,'configuration');
  const db = new DatabaseSync(file);
  db.exec([
    'PRAGMA journal_mode=WAL','PRAGMA synchronous=FULL','PRAGMA foreign_keys=ON','PRAGMA busy_timeout=2500',
    'CREATE TABLE IF NOT EXISTS identities(id TEXT PRIMARY KEY, login TEXT NOT NULL, revision INTEGER DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, owner TEXT REFERENCES identities, expires INTEGER)',
    'CREATE TABLE IF NOT EXISTS challenges(state TEXT PRIMARY KEY, browser TEXT, target TEXT, expires INTEGER)',
    'CREATE TABLE IF NOT EXISTS conversations(owner TEXT REFERENCES identities, peer TEXT REFERENCES identities, latest INTEGER DEFAULT 0, seen INTEGER DEFAULT 0, blocked INTEGER DEFAULT 0, PRIMARY KEY(owner,peer))',
    'CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY, author TEXT REFERENCES identities, recipient TEXT REFERENCES identities, nonce TEXT, stamp INTEGER, body BLOB, UNIQUE(author,nonce))',
    'CREATE INDEX IF NOT EXISTS by_peer ON messages(author,recipient,seq)',
    'CREATE INDEX IF NOT EXISTS by_time ON messages(author,stamp)',
    'CREATE INDEX IF NOT EXISTS by_expiry ON sessions(expires)',
    'CREATE INDEX IF NOT EXISTS challenge_expiry ON challenges(expires)'
  ].join(';'));
  function tx(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result=work();db.exec('COMMIT');return result }
    catch(e) { db.exec('ROLLBACK');throw e }
  }
  const sql=s=>db.prepare(s);
  const record=sql('INSERT INTO identities(id,login) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET login=excluded.login');
  // An old conversation remains tied to its original numeric identity.
  // Disambiguate recycled names before rendering another account with that handle.
  function identity(profile){
    sql("UPDATE identities SET login=login||' (#'||id||')' WHERE login=? COLLATE NOCASE AND id<>?").run(profile.login,profile.id);
    record.run(profile.id,profile.login);
  }
  const edge=sql('INSERT OR IGNORE INTO conversations(owner,peer) VALUES (?,?)');
  const getPeer=sql('SELECT c.*,i.login FROM conversations c JOIN identities i ON c.peer=i.id WHERE c.owner=? AND c.peer=?');
  const bump=sql('UPDATE identities SET revision=revision+1 WHERE id=?');
  const session=sql('SELECT id,login,revision FROM sessions JOIN identities ON owner=id WHERE digest=? AND expires>?');
  const revoke=sql('DELETE FROM sessions WHERE digest=?');
  const already=sql('SELECT * FROM messages WHERE author=? AND nonce=?');
  const history=sql('SELECT * FROM messages WHERE ((author=? AND recipient=?) OR (author=? AND recipient=?)) AND seq<? ORDER BY seq DESC LIMIT 51');
  const previews=sql('SELECT c.peer,c.seen,p.login,c.blocked,m.* FROM conversations c JOIN identities p ON c.peer=p.id LEFT JOIN messages m ON c.latest=m.seq WHERE c.owner=? ORDER BY c.latest DESC,c.peer');
  const unread=sql('SELECT COUNT(*) AS count FROM messages WHERE author=? AND recipient=? AND seq>?');
  const aad=m=>Buffer.from(JSON.stringify([m.author,m.recipient,m.nonce,m.stamp]));
  function seal(meta,text) {
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(aad(meta));
    return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]);
  }
  function open(m) {
    const b=m.body,d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    d.setAAD(aad(m));d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString('utf8');
  }
  // Catch accidental key changes before accepting new messages into an existing store.
  try { const first=sql('SELECT * FROM messages LIMIT 1').get();if(first)open(first) }
  catch { db.close();throw new Error('Inbox storage key does not match the database') }
  function peer(me,jid,includeBlocked=false) {
    requireThat(typeof jid==='string' && jid.startsWith(me+'.'));
    const p=getPeer.get(me,jid.slice(me.length+1));
    requireThat(p && (!p.blocked||includeBlocked),'missing',404);
    return p;
  }
  function expire() {
    sql('DELETE FROM sessions WHERE expires<=?').run(clock());
    sql('DELETE FROM challenges WHERE expires<=?').run(clock());
  }
  return {
    close:()=>db.close(),expire,
    begin(browser,target) {
      expire();
      const state=token();
      sql('INSERT INTO challenges VALUES (?,?,?,?)').run(hash(state),hash(browser),target,clock()+600000);
      return state;
    },
    consume(state,browser) {
      const r=sql('DELETE FROM challenges WHERE state=? AND browser=? AND expires>? RETURNING target')
        .get(hash(state),hash(browser),clock());
      requireThat(r,'expired',403);return r.target;
    },
    login(profile,previous) {
      return tx(()=>{
        const raw=token();
        revoke.run(hash(previous));
        identity(profile);
        sql('INSERT INTO sessions VALUES (?,?,?)').run(hash(raw),profile.id,clock()+30*86400000);
        return raw;
      });
    },
    logout:raw=>revoke.run(hash(raw)),
    user:raw=>session.get(hash(raw),clock()),
    add(me,profile) {
      requireThat(me!==profile.id,'self');
      return tx(()=>{
        identity(profile);edge.run(me,profile.id);bump.run(me);
        const jid=me+'.'+profile.id;peer(me,jid);
        return {jid};
      });
    },
    list(me) {
      const chats=[],blocked=[];
      for(const row of previews.all(me)){
        const jid=me+'.'+row.peer,address='@'+row.login;
        if(row.blocked){blocked.push({jid,address,blocked:true});continue}
        chats.push({jid,address,name:row.login,at:row.stamp||0,canSend:!row.login.includes('#'),mine:row.author===me,
          text:row.seq?open(row):'GitHub · Genie',unread:unread.get(row.peer,me,row.seen).count});
      }
      return {chats,blocked};
    },
    thread(me,jid,before=Number.MAX_SAFE_INTEGER) {
      const p=peer(me,jid);
      requireThat(Number.isSafeInteger(before)&&before>0);
      const rows=history.all(me,p.peer,p.peer,me,before);
      const more=rows.length>50;
      if(more)rows.pop();
      return {messages:rows.reverse().map(m=>({id:String(m.seq),at:m.stamp,mine:m.author===me,text:open(m)})),
        before:more?rows[0].seq:undefined};
    },
    mark(me,jid,id) {
      const p=peer(me,jid);
      if(String(p.latest)===id && p.seen<p.latest){
        sql('UPDATE conversations SET seen=latest WHERE owner=? AND peer=?').run(me,p.peer);
        bump.run(me);
      }
      return {ok:true};
    },
    block(me,jid,blocked) {
      const p=peer(me,jid,true);
      requireThat(typeof blocked==='boolean');
      sql('UPDATE conversations SET blocked=? WHERE owner=? AND peer=?').run(+blocked,me,p.peer);
      bump.run(me);return {ok:true};
    },
    send(me,{jid,text,address,confirmed,nonce}) {
      const p=peer(me,jid);
      requireThat(!p.login.includes('#') && address==='@'+p.login,'changed',409);
      requireThat(confirmed===true && typeof text==='string' && text.trim() && text.length<=4096 &&
        typeof nonce==='string' && /^[a-f0-9]{32}$/.test(nonce));
      return tx(()=>{
        const old=already.get(me,nonce);
        if(old) {
          requireThat(old.recipient===p.peer && open(old)===text,'duplicate',409);
          return {sent:true,id:String(old.seq)};
        }
        const stamp=clock();
        requireThat(!getPeer.get(p.peer,me)?.blocked,'unavailable',403);
        requireThat(sql('SELECT count(*) n FROM messages WHERE author=? AND stamp>?').get(me,stamp-60000).n<30,'limited',429);
        const body=seal({author:me,recipient:p.peer,nonce,stamp},text);
        const seq=sql('INSERT INTO messages(author,recipient,nonce,stamp,body) VALUES (?,?,?,?,?)')
          .run(me,p.peer,nonce,stamp,body).lastInsertRowid;
        edge.run(p.peer,me);
        for(const [owner,other] of [[me,p.peer],[p.peer,me]]){
          sql('UPDATE conversations SET latest=? WHERE owner=? AND peer=?').run(seq,owner,other);
          bump.run(owner);
        }
        return {sent:true,id:String(seq)};
      });
    }
  };
}
