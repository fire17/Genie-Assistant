// Exercise the shipped renderer with an unpaired, synthetic phone Codex port.
// No real audio, account, service, pairing or screen data.
const assert=require('node:assert/strict')
module.exports=async function magicLive(browser,html){
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
 const errors=[]
 try{
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(3500)
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort())
  await p.addInitScript(()=>{
   window.events=[]
   window.GenieProviders={jerryStartMode(){}}
   const stray=()=>events.push('wrong-route')
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
    overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},
    control:stray,send:stray,realtime:stray,realtimeLayout:stray,listen:stray,
    magicLive(key,id,value){events.push({key,id,value:value&&JSON.parse(value)})}}
  })
  await p.goto('https://appassets.androidplatform.net/index.html')
  await p.evaluate(()=>deviceInsets(390,844,24,16,0))
  await p.locator('#chatKinds').waitFor()
  await p.waitForTimeout(350)
  await p.locator('#stripe').tap()
  await p.waitForFunction(()=>events.length>0)
  const start=await p.evaluate(()=>events[0])
  assert.equal(start.id,0)
  assert.match(start.key,/^[a-f0-9]{32}$/)
  const emit=(type,value='')=>p.evaluate(([key,t,v])=>window.genieMagicLive(key,t,v),[start.key,type,value])
  const rpc=async(id,grant,command)=>{
   await emit('request',JSON.stringify({id,grant,command}))
   await p.waitForFunction(n=>events.some(m=>m.id===n),id)
   return p.evaluate(n=>events.find(m=>m.id===n).value,id)
  }
  await emit('started','gpt-live-1.1-codex')
  await p.evaluate(()=>deviceEvent('D',''))
  await emit('onset')
  await emit('userDelta','החיפוש')
  await emit('userDone','עגל את שדה החיפוש')
  await emit('assistantDone','{"op":"activate"}')
  assert.equal(await p.evaluate(()=>events.length),1)
  const first=await rpc(1,'a',null)
  assert.equal(first.tool.name,'inbox_view')
  assert(!first.tool.parameters.properties.op.enum.includes('activate'))
  const view=await rpc(2,'a',{op:'present',changes:{search:{radius:12}}})
  assert.equal(view.result.applied,true)
  assert.equal(view.finished,true)
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='12px')
  await p.locator('.rtUse').tap()
  await emit('userDone','Show unread chats')
  const choose=await rpc(3,'b',null)
  const hints=JSON.parse(choose.instructions.split('Current layout capabilities: ')[1])
  const option=hints.localControls.find(c=>c.choice==='unread')
  assert(option)
  await emit('onset')
  assert.deepEqual(await rpc(4,'b',{op:'activate',ticket:option.ticket}),{})
  await emit('userDone','Actually, point to Unread')
  const again=await rpc(5,'c',null)
  const current=JSON.parse(again.instructions.split('Current layout capabilities: ')[1])
  const unread=current.localControls.find(c=>c.choice==='unread')
  assert.notEqual(unread.ticket,option.ticket)
  const point=await rpc(6,'c',{op:'point',name:unread.target})
  assert(point.result.indicated)
  await emit('userDone','Show only unread chats')
  const apply=await rpc(7,'d',null)
  const controls=JSON.parse(apply.instructions.split('Current layout capabilities: ')[1]).localControls
  const answer=await rpc(8,'d',{op:'activate',ticket:controls.find(c=>c.choice==='unread').ticket})
  assert(answer.result.executed)
  // Both a real signed icon and arbitrary future nested controls use
  // local accessibility descriptions. No model-facing caption dictionary.
  await emit('feedback','available')
  await p.locator('.rtFeedback').tap()
  await emit('feedback','sharing')
  await emit('profile',JSON.stringify({limit:8,version:1,repair:false}))
  const directory=async(id,g,text,final=text)=>{
   await emit('onset')
   await emit('userDelta',text)
   const packet=await rpc(id,g,null)
   const hints=JSON.parse(packet.instructions.split('Current layout capabilities: ')[1])
   assert(hints.visible.length<=8)
   assert.equal(packet.repair,false)
   assert(!packet.instructions.includes('Sensitive label'))
   await emit('userDone',final) // A matching final must not interrupt its own tool.
   return hints
  }
  const hit=async(id,g,hints,selector)=>{
   assert(hints.focus,'expected a unique local speech match')
   const box=await p.locator(selector).boundingBox()
   assert(box)
   const reply=await rpc(id,g,{op:'point',name:hints.focus})
   assert(reply.result.indicated)
   const glow=await p.locator('[data-visual-cue]').boundingBox()
   assert(glow&&Math.abs(glow.x-box.x)<6&&Math.abs(glow.y-box.y)<6)
  }
  const cat=await directory(9,'d','אתה רואה את החתול')
  assert(cat.visible.some(n=>n.graphic&&n.name===cat.focus))
  await hit(10,'d',cat,'#jerryKey')
  await p.evaluate(()=>{
   const box=document.createElement('div')
   box.innerHTML='<div><button id="probe" aria-label="Sensitive label telescope">◇</button><div data-visual-private><button title="telescope">X</button></div></div>'
   box.style.cssText='position:fixed;top:90px;left:190px;z-index:2000'
   document.querySelector('#inbox').append(box)
  })
  const unknown=await directory(11,'e','point to the telescope')
  await hit(12,'e',unknown,'#probe')
  // A corrected final vetoes the entire comparison even when only the
  // second option references the old target. A fresh comparison still works.
  const compare=name=>({op:'compare',variants:[{search:{radius:18}},{[name]:{style:{'border-radius':'5px'}}}]})
  const corrected=await directory(13,'f','compare the telescope','actually I mean the cat')
  assert(corrected.focus)
  const stale=await rpc(14,'f',compare(corrected.focus))
  assert.equal(stale.result.error,'target-lost')
  assert.equal(await p.locator('#inbox .lookup').evaluate(el=>getComputedStyle(el).borderRadius),'12px')
  const currentTarget=await directory(15,'g','compare the telescope')
  assert(currentTarget.focus)
  const fresh=await rpc(16,'g',compare(currentTarget.focus))
  assert.equal(fresh.result.applied,true)
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='18px')
  await p.evaluate(()=>document.querySelector('#probe').setAttribute('data-visual-lock','personal'))
  const hidden=await directory(17,'h','point to the telescope')
  assert(!hidden.focus)
  assert(!hidden.visible.some(n=>n.name===unknown.focus))
  await emit('feedback','off')
  assert.equal(await p.locator('.rtFeedback').count(),0)
  await emit('end')
  await emit('request',JSON.stringify({id:9,grant:'late',command:null}))
  const out=await p.evaluate(()=>events.map(e=>e.id??e))
  assert.deepEqual(out,[0,1,2,3,4,5,6,7,8,-2,9,10,11,12,13,14,15,16,17,-1])
  assert.deepEqual(errors,[])
  console.log('Magic Line: Codex-only tap, captions, edit, correction, highlight, unregistered nodes, local activation and close passed')
 }catch(e){console.error(errors,await p.evaluate(()=>events?.map(e=>e.id??e)));throw e}
 finally{await p.close()}
}
