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
  await emit('end')
  await emit('request',JSON.stringify({id:9,grant:'late',command:null}))
  const out=await p.evaluate(()=>events.map(e=>e.id??e))
  assert.deepEqual(out,[0,1,2,3,4,5,6,7,8,-1])
  assert.deepEqual(errors,[])
  console.log('Magic Line: Codex-only tap, captions, edit, correction, highlight, local activation and close passed')
 }catch(e){console.error(errors,await p.evaluate(()=>events?.map(e=>e.id??e)));throw e}
 finally{await p.close()}
}
