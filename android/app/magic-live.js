// The native Codex session owns WebRTC and both transcript streams. The
// signed renderer owns the view contract and the final authority to act.
// Normalize typed handoffs to the existing visual turn driver, without a
// network socket, a second microphone or a general native command channel.
function phoneMagicPort(s,design){
 const key=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
 let closed=false,serial=0,spoken='',ended=false,grant='',pending=null,frame=null,receipt=null
 const notify=msg=>s.ws?.onmessage?.({data:JSON.stringify(msg)})
 const driver=design.visualCall({captionsArmed:true,send,notify,stopPlayback(){}})
 const valid=()=>!closed&&call===s&&!document.hidden
 function reply(payload){
  const request=pending
  pending=null
  if(request&&valid())GenieHost.magicLive(key,request.id,JSON.stringify(payload))
 }
 function done(response,output=[],status='completed'){
  if(!response)return
  driver.event({type:'response.done',response:{metadata:response.metadata,id:response.metadata.layout,status,output}})
 }
 function cancel(){
  grant=''
  receipt=null
  if(pending)reply({})
  driver.supersede()
 }
 function send(msg){
  if(!valid())return
  if(msg.type==='response.cancel'){
   const previous=frame
   frame=null
   grant=''
   reply({})
   // Settle the cancelled generation before accepting a new handoff.
   if(previous)done(previous,[],'cancelled')
  }else if(msg.type==='conversation.item.create'){
   if(pending&&msg.item?.call_id===grant+':'+pending.id)
    receipt=JSON.parse(msg.item.output)
  }else if(msg.type==='response.create'){
   const r=frame=msg.response
   driver.event({type:'response.created',response:{metadata:r.metadata,id:r.metadata.layout}})
   if(!pending||!grant){frame=null;done(r,[],'cancelled');return}
   if(pending.command===null){
    if(!r.tools.length){reply({});frame=null;done(r);return}
    // Codex registers a tool once per handoff. The actual base and operation
    // tickets are refreshed by the driver after every verified step.
    const tool=structuredClone(r.tools[0])
    const fields=tool.parameters.properties
    if(fields.base)delete fields.base.enum
    if(fields.ticket)delete fields.ticket.enum
    reply({tool,instructions:r.instructions})
   }else{
    const result=receipt||{error:'unverified'}
    receipt=null
    const finished=!r.tools.length||result.applied===true||result.indicated===true
    reply({result,finished,...(finished?{}:{next:r.instructions})})
    if(finished){grant='';frame=null;done(r)}
   }
  }
 }
 function onset(){
  if(spoken&&!ended)return
  ended=false
  spoken='voice-'+(++serial)
  driver.event({type:'input_audio_buffer.speech_started',item_id:spoken})
 }
 function request(data){
  const q=JSON.parse(data)
  if(!Number.isSafeInteger(q.id)||q.id<1||!q.grant||pending)return
  if(q.command===null){
   if(grant)cancel()
   if(!spoken)onset()
   grant=q.grant
   pending=q
   const item_id=spoken
   spoken=''
   driver.event({type:'input_audio_buffer.speech_stopped',item_id})
   driver.event({type:'input_audio_buffer.committed',item_id})
   return
  }
  if(q.grant!==grant||!frame?.tools.length){
   GenieHost.magicLive(key,q.id,'{}')
   return
  }
  pending=q
  const response=frame
  frame=null
  const id=grant+':'+q.id
  const item={type:'function_call',name:response.tools[0].name,id,call_id:id,status:'completed',arguments:JSON.stringify(q.command)}
  driver.event({type:'response.output_item.done',response_id:response.metadata.layout,item})
  done(response,[item])
 }
 function receive(type,value){
  if(!valid())return
  if(type==='started'){notify({type:'ready'});deviceStatus();phoneToast('Live 1.1 · Codex')}
  else if(type==='end'){
   stop()
   if(value){
    const he=stage.dir==='rtl'
    const reason=/^(signin|account|subscription|missing|consent)$/.test(value)?
     (he?'יש לחבר את Codex בטלפון עם חשבון ChatGPT':'Connect Codex on the phone with ChatGPT'):
     value==='busy'?(he?'Codex עסוק כרגע':'Codex is busy'):value
    phoneToast('Live 1.1 · '+reason)
   }
  }else if(type==='request')request(value)
  else if(type==='expired'&&value===grant)cancel()
  else if(type==='tool-status'&&grant){
   cancel()
   phoneToast('Live 1.1 · הפעולה לא אומתה')
  }else if(type==='level')deviceOutput=clamp(Number(value)/100)
  else if(type==='onset'||type==='userDelta'||type==='userDone'){
   if(type!=='userDone'||!spoken)onset()
   deviceInput=type==='userDone'?0:.55
   if(type==='onset')return
   const final=type==='userDone'
   driver.event({type:'conversation.item.input_audio_transcription.'+(final?'completed':'delta'),
    item_id:spoken,...(final?{transcript:value}:{delta:value})})
   if(final){ended=true;driver.event({type:'input_audio_buffer.speech_stopped',item_id:spoken})}
  }
 }
 return {key,driver,receive,start:()=>GenieHost.magicLive(key,0,''),close(){
  if(closed)return
  closed=true
  pending=frame=receipt=null
  GenieHost.magicLive(key,-1,'')
  driver.close()
 }}
}
window.genieMagicLive=(key,type,data)=>{
 const port=call?.magic
 if(port&&port.key===key)port.receive(type,data)
}
