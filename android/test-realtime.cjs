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
   const raw=atob(window.invite.split('GC1-')[1].slice(0,64).replace(/-/g,'+').replace(/_/g,'/'));
   const claim=Array.from(raw.slice(32),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
   const frames=[];let resume;
   window.inject=data=>{
    const body=new TextEncoder().encode(JSON.stringify(data)),size=new Uint8Array(4);
    new DataView(size.buffer).setUint32(0,body.length);frames.push(size,body);
    resume?.();resume=null
   }
   inject({kind:'hello',v:1,id:'1'.repeat(32),claim,greeting:'Ready',design:1,views:window.GenieHost?1:0,
    profile:{name:'Studio',scope:'agent',harness:'Codex',via:'codex'}});
   accept({remoteId:()=>'a'.repeat(64),async readExact(){
    if(!frames.length)await new Promise(resolve=>resume=resolve);
    return frames.shift()
   },close(){},write(bytes){const m=JSON.parse(new TextDecoder().decode(bytes.slice(4)));window.writes.push(m)}})
  };
  return {nodeId:()=>'e'.repeat(64),accept:()=>new Promise(resolve=>accept=resolve),close(){}}
 }};
`;
async function run(browser,dir,width,height,android,fieldTest=false){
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
  if(fieldTest&&dir==='rtl')await p.addInitScript(()=>localStorage.setItem('genie.ui.message-bar.v1','{'))
  await p.goto('https://example.invalid/?phone&messages');
  if(android)await p.evaluate(([w,h])=>deviceInsets(w,h,24,16,0),[width,height]);
  await q('#stage.in-chat').waitFor();
  await q('#stage').evaluate((e,d)=>e.dir=d,dir);
  if(fieldTest){
   await q('#chatRows .contact:visible').first().tap()
   await q('#draft').waitFor()
   await p.waitForTimeout(350)
   const sample=dir==='rtl'?'ניפגש מחר?':'See you tomorrow?'
   await q('#draft').fill(sample)
   await q('#draft').evaluate(el=>{el.setSelectionRange(2,5);el.blur()})
   const openBar=async()=>{
    await tap('#roomMore')
    const option=q('#menu').getByText(/Message bar|שורת ההודעה/)
    await option.tap()
    await q('.rtInline').waitFor()
    await p.waitForTimeout(340)
   }
   await p.evaluate(()=>{
    window.wire=[]
    Object.assign(window.GenieHost,{paired:()=>true,control:m=>wire.push(JSON.parse(m)),realtime:mic=>wire.push({mic})})
   })
   const top=await q('#roomMore').boundingBox()
   const radius=()=>q('#messageField').evaluate(el=>getComputedStyle(el).borderTopLeftRadius)
   const draft=()=>q('#draft').evaluate(el=>[el.value,el.selectionStart,el.selectionEnd])
   const baseline=await draft()
   const stock=await radius()
   await openBar()
   await screenshot('field')
   assert.equal(await p.evaluate(()=>wire.length),0)
   await q('.rtBegin').evaluate(b=>b.click())
   assert.equal(await p.evaluate(()=>wire.length),0)
   await tap('.rtBegin')
   await p.waitForFunction(()=>wire.some(x=>x.mic))
   await p.waitForTimeout(360)
   const outcome=await p.evaluate(()=>{
    deviceEvent('J',JSON.stringify({type:'ready'}))
    const emit=payload=>deviceEvent('realtime',JSON.stringify(payload))
    const last=()=>wire.findLast(m=>m.type==='response.create')?.response
    emit({type:'input_audio_buffer.committed',item_id:'synthetic'})
    const first=last()
    let n=0
    function command(args,name='surface_view'){
     const call_id='c'+(++n)
     emit({type:'response.done',response:{status:'completed',metadata:last().metadata,output:[
      {type:'function_call',status:'completed',call_id,name,arguments:JSON.stringify(args)}
     ]}})
     return JSON.parse(wire.find(m=>m.item?.call_id===call_id).item.output)
    }
    const inspect=command({op:'inspect',name:'field'})
    const forbidden=command({op:'inspect',name:'rows'})
    const present=field=>command({op:'present',changes:{field}})
    const edit=present({radius:9,during:['recent','historyScroll',600],effect:{height:3,color:'#ffd490',curve:['sin',['mul',14,'x']]}})
    const follow=last()
    const switchEvent=present({during:['recent','fieldFocus',600]})
    const switched=command({op:'inspect',name:'field'}).edit
    document.querySelector('#draft').dispatchEvent(new FocusEvent('focusin',{bubbles:true}))
    const drawing=()=>getComputedStyle(document.querySelector('#messageField'),'::after').clipPath
    const wave=drawing()
    const straight=present({effect:{curve:0}})
    const line=drawing()
    const invalid=present({effect:{color:'red'}})
    const denied=command({kind:'send'},'phone_action')
    return {inspect,forbidden,edit,switchEvent,switched,wave,straight,line,invalid,denied,tool:first.tools.map(t=>t.name),follow:follow.instructions,
     leak:JSON.stringify(wire).includes(document.querySelector('#draft').value)}
   })
   assert.deepEqual(outcome.tool,['surface_view'])
   assert.equal(outcome.inspect.bounds,null)
   assert.equal(outcome.forbidden.error,'unknown-region')
   assert.equal(outcome.edit.applied,true)
   assert.equal(outcome.switchEvent.applied,true)
   const during=['recent','fieldFocus',600]
   const effect={height:3,color:'#ffd490',curve:['sin',['mul',14,'x']]}
   assert.deepEqual(outcome.switched,{radius:9,during,effect})
   assert.equal(outcome.straight.applied,true)
   assert(outcome.wave.startsWith('polygon(')&&outcome.line.startsWith('polygon('))
   assert.notEqual(outcome.wave,outcome.line)
   assert.equal(outcome.invalid.error,'color')
   assert.equal(outcome.denied.error,'not-executed')
   assert(!outcome.leak&&outcome.follow.includes('revision is 1'))
   assert.equal(await radius(),'9px')
   assert.deepEqual(await draft(),baseline)
   assert.deepEqual(await q('#roomMore').boundingBox(),top)
   assert.equal(await q('.genieCallStop').count(),0)
   assert.equal(await q('.rtKeep').innerText(),dir==='rtl'?'שמירה לשיחות':'Save for chats')
   await screenshot('field-active')
   await tap('.rtKeep')
   assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('genie.ui.message-bar.v1')).field),
    {radius:9,during,effect:{...effect,curve:0}})
   assert.equal(await radius(),'9px')
   assert.equal(await p.evaluate(()=>wire.at(-1)?.mic),false)
   // A scroll can drive the preview. Keyboard activation of a history
   // control must close voice before the action handler runs.
   await openBar()
   await tap('.rtBegin')
   await p.waitForFunction(()=>wire.at(-1)?.mic)
   await p.evaluate(()=>{
    const button=document.createElement('button')
    button.id='fieldPlaybackProbe'
    button.onclick=()=>{window.micAtClick=wire.at(-1)?.mic}
    document.querySelector('#history').append(button)
    button.focus()
   })
   await p.keyboard.press('Enter')
   assert.equal(await p.evaluate(()=>window.micAtClick),false)
   assert.equal(await q('.rtInline').count(),0)
   assert.equal((await draft())[0],sample)
   await q('#draft').fill('')
   await q('#leaveRoom').tap()
   await p.waitForTimeout(360)
   await tap('#compose');await tap('#chatRows .feedConnect');await tap('.gcPrimary:enabled')
   await p.evaluate(()=>window.connectAgent())
   await q('#stage[data-peer=chat]').waitFor()
   await p.waitForTimeout(360)
   await screenshot('agent-rest')
   assert.equal(await q('.chatField').last().evaluate(el=>getComputedStyle(el).borderTopLeftRadius),'9px')
   const appearance=()=>q('.chatField').last().evaluate(el=>getComputedStyle(el).borderTopLeftRadius)
   const beginPeer=async()=>{
    await p.evaluate(()=>wire.length=0)
    await tap('.rtAccess')
    await tap('.rtBegin')
    await p.waitForFunction(()=>wire.some(x=>x.mic))
    await p.waitForTimeout(360)
   }
   const input=q('.chatDraft').last()
   await input.fill('Local test')
   await input.evaluate(el=>{el.focus();el.setSelectionRange(1,4)})
   await beginPeer()
   assert.deepEqual(await input.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),[true,1,4])
   await screenshot('agent-active')
   assert.equal(await q('.rtStrip:visible').count(),0)
   const diff=await p.evaluate(()=>{
    const stage=document.querySelector('#stage'),rule=document.querySelector('.gcRule').getBoundingClientRect()
    const line=getComputedStyle(document.querySelector('#voiceStrip'))
    if(line.visibility!=='visible'||+line.opacity===0)return Infinity
    return Math.abs(stage.getBoundingClientRect().top+parseFloat(line.top)-rule.y-rule.height/2)
   })
   assert(diff<=2,'Magic Line position drift '+diff)
   const response=await p.evaluate(()=>{
    deviceEvent('J',JSON.stringify({type:'ready'}))
    const emit=payload=>deviceEvent('realtime',JSON.stringify(payload))
    const last=()=>wire.findLast(m=>m.type==='response.create')?.response
    emit({type:'input_audio_buffer.committed',item_id:'agent-session'})
    const tryEdit=call_id=>emit({type:'response.done',response:{status:'completed',metadata:last().metadata,output:[
     {type:'function_call',status:'completed',call_id,name:'surface_view',arguments:JSON.stringify({op:'present',changes:{field:{radius:18}}})}
    ]}})
    tryEdit('edit')
    window.late=()=>tryEdit('late')
    return JSON.parse(wire.find(m=>m.item?.call_id==='edit').item.output)
   })
   assert(response.applied,JSON.stringify(response))
   assert.equal(await appearance(),'18px')
   await p.evaluate(()=>{deviceEvent('pause','');window.late()})
   assert.equal(await p.evaluate(()=>wire.at(-1)?.mic),false)
   assert.equal(await q('.rtInline,#stage[data-line-surface]').count(),0)
   assert.equal(await appearance(),'9px')
   await tap('.rtAccess')
   await tap('.rtReset')
   assert.equal(await input.inputValue(),'Local test')
   assert.equal(await appearance(),stock)
   assert.equal(await p.evaluate(()=>localStorage.getItem('genie.ui.message-bar.v1')),null)
   await beginPeer()
   await tap('.gcBack')
   await q('#stage[data-peer]').waitFor({state:'detached'})
   assert.equal(await p.evaluate(()=>wire.at(-1)?.mic),false)
   assert.equal(await q('.rtInline,#stage[data-line-surface]').count(),0)

   assert.equal(await p.evaluate(()=>writes.some(m=>m.kind==='text'||m.kind==='designSession')),false)
   assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
   console.log(dir,width,'shared field',stock,'->9px',baseline.slice(1))
   return
  }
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
  if(android){
   // A private voice preview can start from an existing conversation even
   // when the computer does not offer layout tools. It needs no text event.
   await q('.chatDraft').last().fill('Synthetic private draft');
   await p.evaluate(()=>{
    window.previewWire=[];
    Object.assign(GenieHost,{paired:()=>true,control:packet=>previewWire.push(JSON.parse(packet)),
     realtime:enabled=>previewWire.push({mic:enabled})})
   });
   const following=()=>q('.gcStream').evaluate(el=>el.latest.following());
   await tap('.rtStrip');
   assert.equal(await following(),false,'a covered room cannot acknowledge a new reply');
   await tap('.rtStartVoice');
   assert.equal(await following(),false,'voice preview stays private');
   await p.waitForFunction(()=>previewWire.some(m=>m.mic));
   await p.evaluate(()=>{
    deviceEvent('J',JSON.stringify({type:'ready'}));
    const send=m=>deviceEvent('realtime',JSON.stringify(m));
    send({type:'input_audio_buffer.committed',item_id:'synthetic-first'});
    const metadata=previewWire.findLast(m=>m.type==='response.create').response.metadata;
    send({type:'response.done',response:{metadata,status:'completed',output:[{
     type:'function_call',status:'completed',call_id:'synthetic-move',name:'inbox_view',
     arguments:JSON.stringify({op:'move',base:0,delta:2})}]}});
   });
   assert.equal(await get('shift'),'2');
   assert(!await p.evaluate(()=>JSON.stringify(previewWire).includes('Synthetic private draft')));
   await tap('.rtEnd');
   await p.waitForFunction(()=>previewWire.at(-1)?.mic===false);
   assert.equal(await get('shift'),null);
   await tap('.rtClose');
   assert.equal(await following(),true,'returning to the visible end resumes read tracking');
   assert.equal(await q('.chatDraft').last().inputValue(),'Synthetic private draft');
   assert.equal(await p.evaluate(()=>writes.some(m=>m.kind==='text'||m.kind==='designSession')),false);
   await p.evaluate(()=>GenieHost.paired=()=>false)
  }
  await tap('.rtStrip');await screenshot('agent');if(android)await q('.rtViewConsent input').check();else assert(!await q('.rtViewConsent').count());await tap('.rtStart');
  const session=()=>p.evaluate(()=>writes.findLast(m=>m.kind==='designSession'&&!m.stop));
  const first=await session();assert.equal(first.group,false);
  await q('.chatDraft').last().fill('Try a warmer palette');
  await tap('#agentPanel .chatSend');
  await p.waitForFunction(()=>writes.some(m=>m.kind==='text'));
  let mid=await p.evaluate(()=>writes.find(m=>m.kind==='text').id);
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
   assert(!await patch(6,{palette:'ice'}),'a local edit supersedes a pending agent result');
   await q('.chatDraft').last().fill('Keep my draft');
  }else assert(!await patch(1,{selectorGap:'center'}));
  const older=mid;
  await q('.chatDraft').last().fill('Actually, use apricot now');
  await tap('#agentPanel .chatSend');
  // Receipt for the first send can arrive after the correction. A late
  // visual result must be blocked as soon as the new request was composed.
  assert(!await patch(6,{palette:'ice'},{event:older}));
  await p.evaluate(id=>inject({kind:'receipt',id,status:'delivered'}),older);
  await p.waitForFunction(id=>writes.some(m=>m.kind==='text'&&m.id!==id),older);
  mid=await p.evaluate(()=>writes.findLast(m=>m.kind==='text').id);
  await q('.chatDraft').last().fill('Keep my draft');
  assert(!await patch(6,{palette:'ice'},{event:older}),'ignore delayed first request');
  assert(await patch(6,{palette:'apricot',shape:'soft'}));
  assert(await patch(7,{text:'larger',wallpaper:'ocean'}));
  assert(!await patch(1,{palette:'lagoon'}));
  assert.equal(await get('palette'),'apricot');
  assert.equal(await q('.chatDraft').last().inputValue(),'Keep my draft');
  const sendView=async(seq,view,extra={})=>{
   const id=(++index).toString(16).padStart(32,'0');
   await p.evaluate(m=>inject(m),{kind:'designPatch',seq,view,id,sid:first.sid,audience:'single',event:mid,...extra});
   await p.waitForFunction(id=>writes.some(m=>m.kind==='designAck'&&m.id===id),id);
   return p.evaluate(id=>writes.find(m=>m.kind==='designAck'&&m.id===id).view,id)
  };
  if(android){
   assert.equal(first.views,1);
   assert.equal(await sendView(8,{op:'catalog'},{event:'0'.repeat(32)}),undefined);
   assert.equal(await sendView(8,{op:'catalog'},{event:older}),undefined);
   const all=await sendView(8,{op:'catalog'});
   assert(all.regions.includes('search'));
   const info=await sendView(9,{op:'inspect',name:'search'});
   assert(!JSON.stringify(info).includes('Keep my draft'));
   assert.equal((await sendView(10,{op:'present',base:0,changes:{search:{css:'display:none'}}})).error,'invalid-field');
   const composed=await sendView(11,{op:'present',base:0,changes:{
    sources:{order:['grid','main','rail'],spacing:4},search:{radius:8,effect:{height:4,color:'#55eedd',curve:['sin',['mul','x',18]]}}
   }});
   assert.equal(composed.revision,1);
   assert.equal((await sendView(12,{op:'adjust',base:1,delta:2})).revision,2);
   assert.equal((await sendView(13,{op:'stock',base:1})).error,'stale');
   assert.equal(await sendView(14,{op:'stock',base:2},{audience:'group'}),undefined);
   assert.equal((await sendView(15,{op:'present',base:2,changes:{search:{effect:{curve:0}}}})).error,'range');
   await p.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='10px');
   assert.equal(await q('.chatDraft').last().inputValue(),'Keep my draft')
  }else assert.equal(await sendView(8,{op:'catalog'}),undefined);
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
  if(android)await p.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='10px');
  await menu();await tap('.rtStock');await tap('.rtClose');
  assert.equal(await q('#inbox').getAttribute('data-visual-preview'),null);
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
  await require("./tests/MagicLive.cjs")(browser,android);
  await run(browser,'ltr',390,850,android,true)
  await run(browser,'rtl',320,695,android,true)
  for(const page of [android,null]){
   await run(browser,'ltr',390,850,page);await run(browser,'rtl',320,695,page)
  }
 }
 finally{await browser.close()}
 console.log('Realtime previews, chat consent, replay, group scope, history and stock restore passed.')
})().catch(e=>{console.error(e);process.exitCode=1})
