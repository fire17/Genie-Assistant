// A paired phone has its own Realtime transport. Use the same editor requests
// and response validator as the desktop bridge. Captions never edit a draft.
function deviceWriter(control,notify){
 let key='',config='',asr='',streaming=false,job=null,reading=null;
 const items=new Map();
 function emit(type,fields={}){if(key)notify({type,key,...fields})}
 function configure(live,language){
  streaming=live;
  asr='transcriber_'+crypto.randomUUID();
  const transcription=live?{model:'gpt-realtime-whisper',delay:'minimal'}:{model:'gpt-4o-transcribe'};
  if(live&&['en','he'].includes(language))transcription.language=language;
  control({type:'session.update',event_id:asr,session:{type:'realtime',audio:{input:{transcription}}}})
 }
 function finish(id,result){
  if(!job||id!==job.id)return;
  const {item}=job;
  clearTimeout(job.timer);job=null;
  emit('written',{item,...result})
 }
 function edit(m){
  const turn=items.get(m.item);
  if(!turn?.committed||turn.used)return;
  turn.used=true;
  const id='writer_'+crypto.randomUUID(),req=writeRequest(id,m.item,m);
  if(!req||job)return emit('written',{item:m.item,action:'failed'});
  job={item:m.item,id,timer:setTimeout(()=>finish(id,{action:'failed'}),14000)};
  control(req)
 }
 function stopRead(){
  const r=reading;if(!r)return;
  clearTimeout(r.timer);reading=null;
  control({type:'stop_reading',tag:r.tag});
  if(r.response)control({type:'response.cancel',event_id:'read_cancel_'+crypto.randomUUID(),response_id:r.response})
 }
 function endRead(failed,remainingMs=0){
  const r=reading;if(!r)return;
  clearTimeout(r.timer);r.response=null;
  if(failed)stopRead();
  else r.timer=setTimeout(()=>{if(r===reading)reading=null},remainingMs+250);
  emit('read_end',{id:r.id,failed,remainingMs})
 }
 function readPart(){
  const r=reading;
  r.tag='read_'+crypto.randomUUID();r.response=null;r.started=false;
  clearTimeout(r.timer);r.timer=setTimeout(()=>endRead(true),18000);
  control(readRequest(r.tag,r.parts.shift()))
 }
 function close(){
  clearTimeout(job?.timer);job=null;stopRead();
  items.clear();key=config=asr=''
 }
 function reply(m){
  if(m.type==='screen'){
   const next=m.writer===true&&/^[a-zA-Z0-9-]{1,50}$/.test(m.dictate||'')?m.dictate:'';
   // Leaving a draft closes its call. Ignore transient screen updates during
   // that teardown so no dictated phrase can turn into a phone command.
   if(!next)return;
   const changed=key!==next;
   if(changed){close();key=next}
   const state=JSON.stringify([m.streaming,m.language]);
   if(config!==state){config=state;configure(m.streaming===true,m.language)}
   if(changed)emit('writer_ready');
   return
  }
  if(!key||m.key!==key)return;
  if(m.type==='edit')edit(m);
  if(m.type==='finish_writing'){stopRead();control({type:'finish_writing'})}
  if(m.type==='cancel_read'&&m.id===reading?.id)stopRead();
  if(m.type==='read_draft'&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=6000&&
     /^[a-zA-Z0-9-]{1,64}$/.test(m.id)){
   stopRead();reading={id:m.id,parts:passages(m.text)};readPart()
  }
 }
 function event(e){
  const meta=e.response?.metadata,id=e.item_id;
  if(e.type==='error'){
   const tag=e.error?.event_id;
   if(tag===asr&&streaming){configure(false);emit('stream_unavailable')}
   if(tag&&tag===job?.id)finish(tag,{action:'failed'});
   if(tag&&tag===reading?.tag)endRead(true);
   return
  }
  if(meta?.writer){
   if(e.type==='response.done')finish(meta.writer,readEdit(e.response));
   return
  }
  if(e.type==='read.started'){
   if(reading&&reading.tag===e.tag){
    reading.started=true;emit('read_audio',{id:reading.id,native:true})
   }
   return
  }
  if(meta?.readback){
   if(reading?.tag!==meta.readback)return;
   if(e.type==='response.created')reading.response=e.response.id;
   if(e.type==='response.done'){
    if(!reading.started||e.response.status!=='completed')endRead(true);
    else if(reading.parts.length)readPart();
    else endRead(false,e.remainingMs)
   }
   return
  }
  if(!id)return;
  if(e.type==='input_audio_buffer.speech_started'||e.type==='input_audio_buffer.committed'){
   if(!items.has(id)){
    if(items.size>=128)items.delete(items.keys().next().value);
    items.set(id,{});emit('writing_start',{item:id});stopRead()
   }
   if(e.type==='input_audio_buffer.committed'&&!items.get(id).committed){
    items.get(id).committed=true;emit('writing_turn',{item:id})
   }
  }else if(items.has(id)&&e.type.startsWith('conversation.item.input_audio_transcription.')){
   const done=!e.type.endsWith('.delta');
   emit('dictation',{item:id,done,failed:e.type.endsWith('.failed'),text:done?e.transcript:e.delta})
  }
 }
 return {reply,event,close,get active(){return !!key}}
}
