import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { service } from './server.mjs';
import { hash } from './store.mjs';

export const route='/genie-inbox/';
export const sample=(login,id)=>({login,id,type:'User'});
const nonce=()=>randomBytes(16).toString('hex');
export async function fixture(origin="https://genie.invalid"){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-github-tests-'));
  const file=path.join(dir,'test.sqlite'),key=randomBytes(32);
  let now=Date.now(),server;
  const users=new Map([['north',sample('north',111)],['south',sample('south',222)],['west',sample('west',333)]]);
  const grants=new Map();
  function consent(location,login){
    const u=new URL(location),q=u.searchParams;
    assert.equal(u.origin,'https://github.com');
    assert.equal(u.pathname,'/login/oauth/authorize');
    assert.equal(q.get('scope'),'');assert.equal(q.get('code_challenge_method'),'S256');
    assert.equal(q.get('redirect_uri'),origin+route+'callback');
    const code=nonce();
    grants.set(code,{challenge:q.get('code_challenge'),login});
    return q.get('redirect_uri')+'?'+new URLSearchParams({state:q.get('state'),code});
  }
  const upstream=async(url,opts)=>{
    if(url==='https://github.com/login/oauth/access_token'){
      const q=opts.body,access=grants.get(q.get('code'));
      assert.equal(q.get('redirect_uri'),origin+route+'callback');
      assert.equal(hash(q.get('code_verifier')),access.challenge);
      grants.delete(q.get('code'));
      return Response.json({access_token:access.login,scope:''});
    }
    if(url==='https://api.github.com/user'){
      return Response.json(users.get(opts.headers.Authorization.slice(7)));
    }
    assert.match(url,/^https:\/\/api\.github\.com\/users\/[a-z0-9-]+$/i);
    assert(!opts.headers.Authorization);
    const profile=users.get(url.split('/').at(-1).toLowerCase());
    return profile?Response.json(profile):Response.json({},{status:404});
  };
  async function start(){
    server=service({origin,file,key,client:'fixture',secret:nonce(),upstream,clock:()=>now});
    server.listen(0,'127.0.0.1');await once(server,'listening');
  }
  async function stop(){server.close();await once(server,'close')}
  await start();
  async function dispatch(url,{method='POST',cookie='',data={},source=origin}={}){
    const u=new URL(url,origin+route);
    assert.equal(u.origin,origin);
    return new Promise((resolve,reject)=>{
      const req=http.request({host:'127.0.0.1',port:server.address().port,path:u.pathname+u.search,
        headers:{Host:u.host,'Content-Type':'application/json',Origin:source,Cookie:cookie},method},res=>{
        let raw='';res.setEncoding('utf8');res.on('data',bytes=>raw+=bytes);
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,json:raw?JSON.parse(raw):undefined}));
      });
      req.on('error',reject);req.end(method==='GET'?undefined:JSON.stringify(data));
    });
  }
  async function signin(login){
    const start=await dispatch('begin'),url=consent(start.json.location,login);
    const binding=start.headers['set-cookie'][0].split(';')[0];
    const res=await dispatch(url,{method:'GET',cookie:binding});
    assert.equal(res.headers.location,'/#github-connected');
    const sid=res.headers['set-cookie'][1];
    assert.match(sid,/HttpOnly; Secure; SameSite=Lax/);
    const cookie=sid.split(';')[0],account=String(users.get(login).id);
    async function api(op,q={}){
      const {json}=await dispatch(op,{cookie,data:{account,...q}});return json
    }
    return {cookie,account,api};
  }
  return {forward:(req,res)=>server.emit("request",req,res),dispatch,signin,consent,users,file,advance:n=>now+=n,restart:async()=>{await stop();await start()},
    close:async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true})}};
}

if(import.meta.main) {
 test('first sign-in retrieves the full history with sender gone, across restart and a rename',async t=>{
  const f=await fixture();t.after(f.close);
  const a=await f.signin('north');
  const {jid}=await a.api('lookup',{login:'south'});
  const send=(text,k=nonce())=>a.api('send',{jid,text,nonce:k,address:'@south',confirmed:true});
  const k=nonce(),msg='private sample 0',first=await send(msg,k);
  assert.equal(first.sent,true);assert.deepEqual(await send(msg,k),first);
  assert.equal((await send('different',k)).error,'duplicate');
  for(let i=1;i<64;i++){
    if(i%25===0)f.advance(61000);
    assert.equal((await send('private sample '+i)).sent,true);
  }
  await a.api('logout');assert.equal((await a.api('state')).enabled,false);
  for(const suffix of ['','-wal'])if(fs.existsSync(f.file+suffix))assert(!fs.readFileSync(f.file+suffix).includes(msg));
  await f.restart();
  f.users.set('south',sample('south',555));f.users.set('renamed',sample('renamed',222));
  const reused=await f.signin('south');
  assert.deepEqual((await reused.api('list')).chats,[]);
  assert.equal((await reused.api('thread',{jid})).error,'invalid');
  const b=await f.signin('renamed');
  const list=await b.api('list'),other=list.chats[0].jid;
  assert.equal(list.chats[0].unread,64);
  const last=await b.api('thread',{jid:other}),prior=await b.api('thread',{jid:other,before:last.before});
  assert.deepEqual([...prior.messages,...last.messages].map(m=>m.text),Array.from({length:64},(_,i)=>'private sample '+i));
  assert.equal((await b.api('read',{jid:other,id:first.id})).ok,true);
  assert.equal((await b.api('list')).chats[0].unread,64);
  await b.api('read',{jid:other,id:last.messages.at(-1).id});
  assert.equal((await b.api('list')).chats[0].unread,0);
  await b.api('block',{jid:other,blocked:true});
  const back=await f.signin('north');
  assert.equal((await back.api('send',{jid,address:'@renamed',text:'blocked',nonce:nonce(),confirmed:true})).error,'unavailable');
  assert.equal((await b.api('list')).chats.length,0);
  await b.api('block',{jid:other,blocked:false});
  assert.equal((await b.api('thread',{jid:other})).messages.length,50);
  assert.equal((await back.api('send',{jid,address:'@south',text:'old address',nonce:nonce(),confirmed:true})).error,'changed');
 });
 test('rejects cross-origin requests, session mixups, stolen or repeated callbacks, wrong recipients and expired grants',async t=>{
  const f=await fixture();t.after(f.close);
  assert.equal((await f.dispatch('begin',{source:'https://unrelated.invalid'})).status,403);
  const begin=await f.dispatch('begin'),callback=f.consent(begin.json.location,'north');
  const cookie=begin.headers['set-cookie'][0].split(';')[0];
  assert.equal((await f.dispatch(callback,{method:'GET'})).headers.location,'/#github-retry');
  const get=()=>f.dispatch(callback,{method:'GET',cookie});
  assert.equal((await get()).headers.location,'/#github-connected');
  assert.equal((await get()).headers.location,'/#github-retry');
  const b=await f.signin('south');
  assert.equal((await b.api('list',{account:'111'})).error,'cancelled');
  assert.equal((await b.api('lookup',{login:'private/notes'})).error,'handle');
  assert.equal((await b.api('lookup',{login:'south'})).error,'self');
  assert.equal((await b.api('lookup',{login:'unknown'})).error,'missing');
  assert.equal((await b.api('thread',{jid:'222.111'})).error,'missing');
  assert.equal((await f.dispatch('list')).status,401);
  f.advance(31*86400000);
  assert.equal((await b.api('state')).enabled,false);
 });
 test('throttling, input validation, logout and separate account histories',async t=>{
  const f=await fixture();t.after(f.close);
  const sender=await f.signin('north');
  const {jid}=await sender.api('lookup',{login:'south'});
  const send=(q={})=>sender.api('send',{jid,address:'@south',confirmed:true,nonce:nonce(),text:'test',...q});
  assert.equal((await send({text:'a'.repeat(4097)})).error,'invalid');
  assert.equal((await send({confirmed:false})).error,'invalid');
  for(let i=0;i<30;i++)assert((await send()).sent);
  assert.equal((await send()).error,'limited');
  f.advance(60001);
  assert.equal((await send()).sent,true);
  const stranger=await f.signin('west');
  assert.equal((await stranger.api('thread',{jid})).error,'invalid');
  assert.deepEqual((await stranger.api('list')).chats,[]);
  await sender.api('logout');assert.equal((await send()).error,'cancelled');
  const recipient=await f.signin('south');
  assert.equal((await recipient.api('list')).chats[0].unread,31);
 });

}
