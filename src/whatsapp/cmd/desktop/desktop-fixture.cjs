// Offline host fixture. No network, browser permissions or paired devices.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/desktop.js','utf8');
module.exports=function desktopFixture(respond=()=>({cached:true}),globals={}){
 const ops=[],events={},prompts=[];
 let result,time=0;
 const document={hidden:false,focused:true,hasFocus:()=>document.focused,
  head:{append(){}},createElement:()=>({}),addEventListener(k,fn){events[k]=fn}};
 const window={addEventListener(k,fn){events[k]=fn},waReply(id,s){result=JSON.parse(s)},
  genieConsent(data){prompts.push(data);return false}};
 vm.runInNewContext(source,{
  window,document,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  sessionStorage:{setItem(){}},setInterval(){},setTimeout,Date:{now:()=>time},
  async fetch(path,init){
   assert.equal(path,'/request');
   const r=JSON.parse(init.body);ops.push(r);
   return {ok:true,json:()=>respond(r)}
  },...globals
 });
 const bridge=window.GenieWhatsApp,bind=bridge.takeTapBinder();
 assert.equal(bridge.takeTapBinder,undefined);
 function tap(action,{trusted=true,phase=2,control={},type='click'}={}){
  let capture;
  const button={isConnected:true,closest:()=>null,addEventListener(k,fn){assert.equal(k,type);capture=fn},...control};
  bind(button,()=>structuredClone(action),type);
  capture({isTrusted:trusted,eventPhase:phase});
  return button
 }
 async function send(data){
  result=null;await bridge.request(1,JSON.stringify(data));
  assert(result);return result
 }
 return {document,window,events,prompts,ops,tap,send,advance:ms=>time+=ms,
  async click(data){tap(data);return send(data)},
  async denied(data){assert.deepEqual(await send(data),{error:'cancelled'})}}
};
