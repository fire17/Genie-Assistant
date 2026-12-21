// Run behind TLS on the same origin as the hosted Genie app. The GitHub
// token lives only for the authenticated GET /user and never enters the app.
import http from 'node:http';
import { isAbsolute } from 'node:path';
import { inboxStore,hash,token,requireThat } from './store.mjs';

const prefix='/genie-inbox/';
const valid=/^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
function account(p) {
  requireThat(p?.type==='User' && typeof p.login==='string' && valid.test(p.login) &&
    Number.isSafeInteger(p.id) && p.id>0,'missing',404);
  return {id:String(p.id),login:p.login};
}
function cookie(req,name) {
  return req.headers.cookie?.split(/;\s*/).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
}
function setCookie(name,value,seconds) {
  return name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+seconds;
}
async function body(req) {
  requireThat(req.headers['content-type']==='application/json','invalid',415);
  const parts=[];let size=0;
  for await(const chunk of req){
    size+=chunk.length;requireThat(size<=32768,'invalid',413);parts.push(chunk);
  }
  let q;
  try { q=JSON.parse(Buffer.concat(parts).toString('utf8')) }catch{}
  requireThat(q && typeof q==='object'&&!Array.isArray(q));return q;
}

export function service({origin,file,key,client,secret,upstream=fetch,clock=Date.now}) {
  const host=new URL(origin);
  requireThat(host.protocol==='https:'&&origin===host.origin&&client&&secret,'configuration');
  const db=inboxStore(file,key,clock),callback=origin+prefix+'callback';
  const sid='__Host-genie-gh',binding='__Host-genie-gh-challenge';
  const cleanup=setInterval(db.expire,3600000);cleanup.unref();
  async function github(url,opts={}) {
    const r=await upstream(url,{...opts,headers:{Accept:'application/json','User-Agent':'Genie-GitHub-Inbox',...opts.headers},
      redirect:'error',signal:AbortSignal.timeout(10000)});
    if(r.status===429||r.status===403)requireThat(false,'limited',429);
    if(r.status===404)requireThat(false,'missing',404);
    requireThat(r.ok,'unavailable',502);
    return r.json();
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    function respond(data,status=200){
      res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));
    }
    let returning=false;
    try{
      requireThat(req.headers.host===host.host,'invalid',403);
      const url=new URL(req.url,origin);
      requireThat(url.origin===origin && url.pathname.startsWith(prefix),'missing',404);
      const op=url.pathname.slice(prefix.length),raw=cookie(req,sid);
      if(op==='callback'&&req.method==='GET'){
        returning=true;
        const state=url.searchParams.get('state'),verifier=cookie(req,binding);
        requireThat(state && verifier,'expired',403);
        const target=db.consume(state,verifier);
        const code=url.searchParams.get('code');
        requireThat(code && !url.searchParams.has('error'),'cancelled',403);
        const ticket=await github('https://github.com/login/oauth/access_token',{method:'POST',
          body:new URLSearchParams({client_id:client,client_secret:secret,redirect_uri:callback,code,code_verifier:verifier})});
        requireThat(ticket.access_token && !ticket.scope,'authorization',403);
        const profile=account(await github('https://api.github.com/user',{
          headers:{Authorization:'Bearer '+ticket.access_token}
        }));
        const next=db.login(profile,raw);
        res.writeHead(303,{Location:target+'#github-connected','Set-Cookie':[
          setCookie(binding,'',0),setCookie(sid,next,30*86400)]});
        res.end();return;
      }
      requireThat(req.method==='POST'&&req.headers.origin===origin,'forbidden',403);
      const q=await body(req);
      if(op==='begin'){
        const verifier=token(),state=db.begin(verifier,q.iphone===true?'/iphone/app.html':'/');
        const params=new URLSearchParams({client_id:client,redirect_uri:callback,scope:'',state,
          code_challenge:hash(verifier),code_challenge_method:'S256'});
        res.setHeader('Set-Cookie',setCookie(binding,verifier,600));
        return respond({location:'https://github.com/login/oauth/authorize?'+params});
      }
      const me=db.user(raw);
      if(op==='state')return respond(me?{enabled:true,account:me.id,login:me.login,revision:me.revision}:{enabled:false});
      requireThat(me && me.id===q.account,'cancelled',401);
      switch(op){
        case 'logout':
          db.logout(raw);res.setHeader('Set-Cookie',setCookie(sid,'',0));return respond({ok:true});
        case 'lookup':{
          requireThat(typeof q.login==='string'&&valid.test(q.login),'handle');
          const other=account(await github('https://api.github.com/users/'+q.login));
          requireThat(other.login.toLowerCase()===q.login.toLowerCase(),'changed',409);
          requireThat(db.user(raw)?.id===me.id,'cancelled',401);
          return respond(db.add(me.id,other));
        }
        case 'list':return respond(db.list(me.id));
        case 'thread':return respond(db.thread(me.id,q.jid,q.before));
        case 'read':return respond(db.mark(me.id,q.jid,q.id));
        case 'block':return respond(db.block(me.id,q.jid,q.blocked));
        case 'send':return respond(db.send(me.id,q));
        default:requireThat(false,'missing',404);
      }
    }catch(e){
      if(returning){res.writeHead(303,{Location:'/#github-retry'});res.end();return}
      if(e.status)respond({error:e.code},e.status);
      else respond({error:'unavailable'},503);
    }
  });
  server.on('close',()=>{clearInterval(cleanup);db.close()});
  return server;
}

if(import.meta.main){
  process.umask(0o077);
  const {GENIE_ORIGIN:origin,GENIE_INBOX_DB:file,GENIE_INBOX_KEY:k,
    GITHUB_CLIENT_ID:client,GITHUB_CLIENT_SECRET:secret}=process.env;
  if(!origin||!file||!isAbsolute(file)||!client||!secret||!/^[a-f0-9]{64}$/i.test(k||'')){
    throw Error('Missing private inbox configuration. See src/github-inbox/README.md.');
  }
  const app=service({origin,file,key:Buffer.from(k,'hex'),client,secret});
  app.listen(Number(process.env.PORT||8787),'127.0.0.1');
  process.once('SIGTERM',()=>app.close());
}
