// A real packaged chat with an in-memory agent and no device/service access.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const markup=require('../src/chat/build.cjs')();
function androidUI(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-live-'));
 try{
  const dest=path.join(dir,'phone.html');
  execFileSync(process.execPath,['android/pack.cjs',dest]);
  return fs.readFileSync(dest,'utf8')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
const transport=String.raw`
 export default async function(){}
 export const IrohLink={async bind(){
  let accept;
  window.connectAgent=()=>{
   const raw=atob(window.invite.split('GC1-')[1].replace(/-/g,'+').replace(/_/g,'/'));
   const claim=Array.from(raw.slice(32),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
   const frames=[];let resume;
   window.inject=data=>{
    const body=new TextEncoder().encode(JSON.stringify(data)),size=new Uint8Array(4);
    new DataView(size.buffer).setUint32(0,body.length);frames.push(size,body);
    resume?.();resume=null
   }
   inject({kind:'hello',v:1,id:'1'.repeat(32),claim,greeting:'Ready',design:1,
    profile:{name:'Studio',scope:'agent',harness:'Codex',via:'codex'}});
   accept({remoteId:()=>'a'.repeat(64),async readExact(){
    if(!frames.length)await new Promise(resolve=>resume=resolve);
    return frames.shift()
   },close(){},write(bytes){const m=JSON.parse(new TextDecoder().decode(bytes.slice(4)));window.writes.push(m)}})
  };
  return {nodeId:()=>'e'.repeat(64),accept:()=>new Promise(resolve=>accept=resolve),close(){}}
 }};
`;
async function run(browser,dir,width,height,android){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 const errors=[],requests=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(5000);
 await p.route('**/*',r=>{
  if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',body:android||markup});
  if(r.request().url().endsWith('/irohman_web.js'))return r.fulfill({contentType:'text/javascript',body:transport});
  requests.push(r.request().url());return r.abort()
 });
 if(android)await p.addInitScript(()=>{
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){}}
 });
 await p.addInitScript(()=>{
  window.writes=[];
  window.WebSocket=class{constructor(){throw Error('unexpected connection')}};
  Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){window.invite=text}}})
 });
 const q=s=>p.locator(s),tap=s=>q(s).tap();
 const get=key=>q('#glass').getAttribute('data-rt-'+key);
 async function menu(){
  await tap('#inboxMore');
  await q('#menu').getByText(/Realtime|מצב זמן אמת/).tap();
  await q('.rtSheet').waitFor()
 }
 async function screenshot(what){
  if(process.env.GENIE_PREVIEW_TEST_DIR)await p.screenshot({animations:'disabled',path:process.env.GENIE_PREVIEW_TEST_DIR+'/'+dir+'-'+what+'.png'})
 }
 try{
  await p.goto('https://example.invalid/?phone&messages');
  if(android)await p.evaluate(([w,h])=>deviceInsets(w,h,24,16,0),[width,height]);
  await q('#stage.in-chat').waitFor();
  await q('#stage').evaluate((e,d)=>e.dir=d,dir);
  await menu();
  await tap('[data-option=orchid]');await tap('[data-option=large]');
  assert.equal(await get('palette'),'orchid');assert.equal(await get('text'),'large');
  assert(await q('.rtSheet').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.scrollHeight<=e.clientHeight+1));
  await q('.rtBody').evaluate(b=>b.scrollTop=0);await screenshot('panel');
  await tap('.rtSave');await tap('.rtClose');
  await p.reload();await q('#stage.in-chat').waitFor();
  assert.equal(await get('palette'),'orchid');
  await q('#stage').evaluate((e,d)=>e.dir=d,dir);
  await menu();await tap('.rtStock');assert.equal(await get('palette'),null);
  await tap('.rtHistory');await tap('.rtPersonal');
  assert.equal(await get('text'),'large');await tap('.rtUndo');
  await tap('.rtHistory');await tap('.rtLibrary summary');
  await q('.rtStep').first().waitFor();assert.equal(await q('.rtStep').count(),2);
  await tap('.rtStep:last-child');assert.equal(await get('palette'),'orchid');assert.equal(await get('text'),null);
  await tap('.rtUndo');assert.equal(await get('palette'),null);await tap('.rtClose');
  await tap('#compose');await tap('#chatRows .feedConnect');await tap('.gcPrimary:enabled');
  await p.evaluate(()=>window.connectAgent());
  await q('#stage[data-peer=chat]').waitFor();
  await tap('.rtStrip');await screenshot('agent');await tap('.rtStart');
  const session=()=>p.evaluate(()=>writes.findLast(m=>m.kind==='designSession'&&!m.stop));
  const first=await session();assert.equal(first.group,false);
  await q('.chatDraft').last().fill('Try a warmer palette');
  await tap('#agentPanel .chatSend');
  await p.waitForFunction(()=>writes.some(m=>m.kind==='text'));
  const mid=await p.evaluate(()=>writes.find(m=>m.kind==='text').id);
  assert.equal(await p.evaluate(()=>writes.find(m=>m.kind==='text').design),first.sid);
  await q('.chatDraft').last().fill('Keep my draft');
  await p.evaluate(()=>inject({kind:'text',text:'{"palette":"ice"}',id:'9'.repeat(32)}));
  let index=0;
  async function patch(seq,changes,extra={}){
   const id=(++index).toString(16).padStart(32,'0');
   await p.evaluate(m=>inject(m),{kind:'designPatch',seq,changes,id,sid:first.sid,audience:'single',event:mid,...extra});
   await p.waitForFunction(id=>writes.some(m=>m.kind==='designAck'&&m.id===id),id);
   return p.evaluate(id=>writes.find(m=>m.kind==='designAck'&&m.id===id).applied,id)
  }
  assert(!await patch(1,{text:'small'},{event:'0'.repeat(32)}));
  assert(!await patch(1,{text:'small'},{audience:'group'}));
  assert(!await patch(1,{palette:'ice',css:'display:none'}));
  assert.equal(await get('palette'),null);
  assert(!await patch(1,{selectorGap:'20px'}));
  if(android){
   await tap('.rtStrip');await tap('.rtPeek');
   await q('#chatKinds').waitFor();
   const loc=()=>q('#chatKinds').evaluate(b=>{
    const r=b.getBoundingClientRect(),h=b.closest('.titlebar').getBoundingClientRect();
    return {x:r.left+r.width/2,mid:h.left+h.width/2,opacity:getComputedStyle(b.closest('.glass-content')).opacity}
   });
   await p.waitForTimeout(450);
   const start=await loc();assert.equal(start.opacity,'1');
   assert(await patch(1,{selectorGap:'near'}));await p.waitForTimeout(370);
   const near=await loc();await screenshot('near');
   assert(await patch(2,{selectorGap:'wide'}));await p.waitForTimeout(370);
   const wide=await loc();await screenshot('wide');
   assert((wide.x-near.x)*(dir==='ltr'?1:-1)>15,JSON.stringify({near,wide}));
   assert(await patch(3,{selectorGap:'center',searchShape:'round'}));await p.waitForTimeout(370);
   const center=await loc();assert(Math.abs(center.x-center.mid)<1,JSON.stringify(center));await screenshot('center-live');
   assert(!await patch(2,{selectorGap:'near'}));
   assert.equal(await get('selectorGap'),'center');
   assert.equal(await q('.rtTarget').inputValue(),'selectorGap');
   assert(await q('[data-option=center]').isVisible());
   assert(await q('.rtSheet').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   assert(await q('#chatKinds').evaluate(e=>e.closest('.glass-content').inert));
   assert(await patch(4,{selectorGap:'stock',searchShape:'stock'}));await p.waitForTimeout(370);
   assert(Math.abs((await loc()).x-start.x)<1);
   assert.equal(await get('spacing'),null);
   assert(!await patch(5,{shift:2}));
   assert(!await patch(5,{selectorGap:'left',text:'large'}));
   assert(await patch(5,{selectorGap:'left'}));
   assert(!await patch(5,{selectorGap:'left'}));
   await p.waitForTimeout(150);
   assert(Math.abs((await loc()).x-start.x+2)<1);
   await tap('.rtFine .rtNudge:last-child');
   assert.equal(await get('shift'),null);
   await tap('.rtClose');assert.equal((await session()).sid,first.sid);
   const count=()=>p.evaluate(()=>writes.filter(m=>m.kind==='text').length),before=await count();
   for(const [text,shift] of [['עוד טיפה שמאלה','-2'],['עוד','-4'],['a bit right','-2'],['ימינה',null]]){
    await q('.chatDraft').last().fill(text);await tap('#agentPanel .chatSend');
    assert.equal(await get('shift'),shift)
   }
   assert.equal(await count(),before);
   await q('.chatDraft').last().fill('Keep my draft');
  }else assert(!await patch(1,{selectorGap:'center'}));
  assert(await patch(6,{palette:'apricot',shape:'soft'}));
  assert(await patch(7,{text:'larger',wallpaper:'ocean'}));
  assert(!await patch(1,{palette:'lagoon'}));
  assert.equal(await get('palette'),'apricot');
  assert.equal(await q('.chatDraft').last().inputValue(),'Keep my draft');
  await screenshot('chat');
  await tap('.rtStrip');await tap('.rtSave');
  assert(!await patch(8,{palette:'ice'}));
  await tap('.rtHistory');await q('.rtLibrary summary').first().tap();await q('.rtStep').first().waitFor();await screenshot('history');
  await tap('.rtEdit');await q('.rtConsent input').check();await tap('.rtStart');
  const second=await session();assert.notEqual(second.sid,first.sid);
  assert(await patch(1,{palette:'ice'},{sid:second.sid,audience:'group'}));
  await tap('#agentPanel .gcBack');
  assert(!await patch(2,{palette:'lagoon'},{sid:second.sid,audience:'group'}));
  await menu();await tap('.rtStart');const third=await session();
  assert.notEqual(third.sid,second.sid);assert(!third.group);
  assert(!await patch(4,{text:'small'},{sid:third.sid,event:mid}));
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
  assert(!await patch(5,{palette:'lagoon'},{sid:third.sid,event:mid}));
  assert(await p.evaluate(id=>writes.some(m=>m.kind==='designSession'&&m.stop&&m.sid===id),third.sid));
  await p.reload();await q('#stage.in-chat').waitFor();assert.equal(await get('palette'),'apricot');
  await menu();await tap('.rtStock');await tap('.rtClose');
  if(android){
   await menu();await tap('.rtPeek');await tap('[data-option=far]');
   assert.equal(await get('selectorGap'),'far');
   await tap('.rtFine .rtNudge:first-child');assert.equal(await get('shift'),'-2');
   await tap('.rtSave');await tap('.rtClose');
   await p.reload();await q('#stage.in-chat').waitFor();assert.equal(await get('selectorGap'),'far');
   assert.equal(await get('shift'),'-2');
   await menu();await tap('.rtStock');assert.equal(await get('shift'),null);await tap('.rtClose')
  }
  await p.reload();await q('#stage.in-chat').waitFor();assert.equal(await get('palette'),null);
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
 }catch(e){console.error(errors);await screenshot('failed');throw e}
 finally{await p.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const android=androidUI();
  for(const page of [android,null]){
   await run(browser,'ltr',390,850,page);await run(browser,'rtl',320,695,page)
  }
 }
 finally{await browser.close()}
 console.log('Realtime previews, chat consent, replay, group scope, history and stock restore passed.')
})().catch(e=>{console.error(e);process.exitCode=1})
