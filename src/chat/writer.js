// Plain-text host adapter. Only the host can read/replace the current draft,
// render feedback, finish listening or post an isolated editor request.
class VoiceWriter {
 constructor(host){
  this.host=host;
  this.past=[];this.future=[];this.revision=0;
  this.reset()
 }
 reset(){
  clearTimeout(this.expire);
  this.lastRead='';this.ready=false;this.clarification='';this.status='';
  this.current=null;this.queue=[];this.heard=new Map();
 }
 get busy(){return !!(this.current||this.queue.length||this.heard.size)}
 get caption(){return Array.from(this.heard.values()).at(-1)?.caption||''}
 manual(){
  this.host.stopReading();
  this.revision++;this.past=[];this.future=[];
  this.status='';this.clarification='';
  this.host.render()
 }
 travel(redo=false,manual=true){
  const from=redo?this.future:this.past,to=redo?this.past:this.future;
  const current=this.host.read();
  if(!from.length){this.status='empty';return this.host.render()}
  this.host.stopReading();if(manual)this.revision++;
  this.clarification='';to.push(current);
  this.host.replace(from.pop());
  this.status=redo?'redo':'undo';
  if(manual)this.host.travel?.(current,this.host.read(),this.status);
  this.host.render()
 }
 receive(m){
  if(m.type==='writer_ready'){this.ready=true;return this.host.render()}
  if(!this.ready||!m.item)return;
  if(m.type==='written'){
   if(this.current?.item!==m.item)return;
   clearTimeout(this.expire);
   const job=this.current;
   this.heard.delete(m.item);this.current=null;
   if(job.revision!==this.revision||job.draft!==this.host.read())this.status='manual';
   else this.apply(m,job);
   this.host.trace?.(job,m,this.status,this.host.read(),this.clarification);
   this.next();return
  }
  if(m.type==='writing_start'||m.type==='writing_turn'){
   if(!this.heard.has(m.item)){
    const wasReading=this.host.reading();
    this.host.stopReading();
    this.heard.set(m.item,{item:m.item,revision:this.revision,caption:'',wasReading,began:performance.now()});
    this.status=''
   }
   const t=this.heard.get(m.item);
   if(m.type==='writing_turn'&&!t.committed){
    t.committed=true;this.queue.push(t);
    return this.next()
   }
  }else if(m.type==='dictation'){
   const t=this.heard.get(m.item);
   // Captions are transient. A late or failed transcript cannot alter a draft.
   if(!t||m.failed)return;
   t.caption=(m.done?m.text||t.caption:t.caption+(m.text||'')).slice(-6000);
   this.host.preview?.(t,m.done)
  }
  this.host.render()
 }
 next(){
  // A second utterance may already be complete by the time the first
  // revision arrives. Build its context only when that revision is applied.
  while(!this.current&&this.queue.length){
   const job=this.queue.shift();
   if(job.revision!==this.revision){this.heard.delete(job.item);this.status='manual';continue}
   job.started=performance.now();job.draft=this.host.read();job.selection=this.host.selection();this.current=job;
   this.expire=setTimeout(()=>this.receive({type:'written',item:job.item,action:'failed'}),16000);
   this.host.post({type:'edit',item:job.item,draft:job.draft,canRedo:!!this.future.length,wasReading:!!job.wasReading,selection:job.selection,clarification:this.clarification})
  }
  this.host.render()
 }
 readScope(spec,selection){
  // If another utterance has already started, it takes priority over playback.
  if(this.busy)return;
  const draft=this.host.read();
  const passage=readPassage(draft,spec,selection,this.past.at(-1),this.lastRead);
  if(passage)this.host.readBack(passage);
  else this.status=draft.trim()?'noPassage':'emptyDraft'
 }
 apply({action,text,scope},job){
  this.clarification='';
  // A conflicting literal cue can veto an action, never authorize one or
  // supply text. Only an editor revision may reach the actual draft.
  if(literalDictation(job.caption)&&!['write','ask','keep','failed'].includes(action)){
   this.status='failed';return
  }
  switch(action){
   case 'read':this.readScope(text,job.selection);break;
   case 'stop_reading':this.host.stopReading();this.status='stopped';break;
   case 'stream_on':case 'stream_off':this.host.streamOption(action==='stream_on');break;
   case 'blocked':this.status='blocked';break;
   case 'write_read':
   case 'write':{
    if(typeof text!=='string'||text.length>this.host.limit){this.status='failed';break}
    let selection=job.selection;
    if(job.selection){
     const [start,end]=job.selection;
     const prefix=job.draft.slice(0,start),suffix=job.draft.slice(end);
     if(text.length<prefix.length+suffix.length||!text.startsWith(prefix)||!text.endsWith(suffix)){
      this.status='failed';break
     }
     selection=[start,text.length-suffix.length]
    }
    if(text===job.draft)this.status='keep';
    else{
     this.past.push(job.draft);if(this.past.length>40)this.past.shift();
     this.future=[];
     this.host.replace(text);
     this.status='updated'
    }
    if(action==='write_read')this.readScope(scope,selection);
    break
   }
   case 'undo':case 'redo':this.travel(action==='redo',false);break;
   case 'ask':this.clarification=text||'מה לשנות?';break;
   case 'finish':if(!this.busy)this.host.finish();break;
   case 'keep':this.status='keep';break;
   default:this.status='failed'
  }
 }
}
