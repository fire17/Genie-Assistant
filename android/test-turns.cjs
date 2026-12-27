const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const turns=new Function(require('./protocol.cjs')+';return deviceTurns')();
const call={type:'function_call',name:'phone_action',call_id:'requested',status:'completed',arguments:JSON.stringify({kind:'timer',text:'Set a timer for three minutes.',seconds:180})};
const response=(...output)=>({type:'response.done',response:{status:'completed',output}});
function setup(){
 const wire=[],phone=[];
 const session=turns(m=>wire.push(m),m=>phone.push(m),()=>phone.push({type:'interrupted'}));
 const commit=id=>session.event({type:'input_audio_buffer.committed',item_id:id});
 return {session,commit,wire,phone,actions:()=>phone.filter(m=>m.type==='phone_action')};
}
test('the panel resumes a committed second turn once when speech stops late',()=>{
 const {session,wire,commit,phone}=setup();
 session.adopt({turn:'one',active:true});
 session.event(response());
 session.event({type:'input_audio_buffer.speech_started'});
 commit('two');commit('two');
 assert.equal(wire.length,0);
 session.event({type:'input_audio_buffer.speech_stopped'});
 session.event({type:'input_audio_buffer.speech_stopped'});
 commit('two');
 assert.deepEqual(wire.map(m=>m.type),['response.create']);
 session.event({type:'response.created',response:{id:'second'}});
 session.event(response());
 assert.deepEqual(phone.slice(-2).map(e=>e.type),['responding','done']);
 session.close()
});
test('an unsolicited tool call cannot open a widget',()=>{
 const {session,actions}=setup();
 session.event(response(call));
 assert.equal(actions().length,0);
});
test('one spoken request opens one timer and receives a speech-only acknowledgement',()=>{
 const {session,commit,wire,actions}=setup();
 commit('turn');commit('turn');
 session.event(response(call,{...call,call_id:'second'}));
 assert.equal(actions().length,1);
 assert.equal(actions()[0].args.seconds,180);
 session.reply({type:'phone_result',id:call.call_id,result:{status:'started'}});
 assert.equal(wire.at(-1).response.tool_choice,'none');
 session.event(response(call));
 assert.equal(actions().length,1);
 assert.equal(wire.filter(m=>m.type==='response.create').length,2);
 session.close()
});
test('interruption discards stale audio and stale actions',()=>{
 const {session,commit,wire,actions}=setup();
 commit('old');
 session.event({type:'input_audio_buffer.speech_started'});
 assert.equal(wire.at(-1).type,'response.cancel');
 assert.equal(session.audible(),false);
 session.event(response(call));
 assert.equal(actions().length,0);
 session.event({type:'input_audio_buffer.speech_stopped'});
 commit('next');
 assert.equal(session.audible(),true);
 assert.equal(wire.at(-1).response.tool_choice,'auto');
});
test('the installation supports system Assist without Home privileges',()=>{
 const manifest=fs.readFileSync(__dirname+'/AndroidManifest.xml','utf8');
 assert.doesNotMatch(manifest.slice(manifest.indexOf("<application")),/android.intent.category.HOME/);
 assert.match(manifest,/android.service.voice.VoiceInteractionService/);
 assert.equal((manifest.match(/android.permission.BIND_VOICE_INTERACTION/g)||[]).length,3);
 assert.match(fs.readFileSync(__dirname+'/res/xml/interaction.xml','utf8'),/android:supportsAssist="true"/)
});
test('system and direct activation both render in place and keep the app icon separate',()=>{
 const source=file=>fs.readFileSync(__dirname+'/app/'+file,'utf8');
 const sessions=source('Sessions.java'),assistant=source('Assistant.java');
 assert.doesNotMatch(sessions,/startAssistantActivity|Genie\.class|Invocation\.class/);
 assert.match(sessions,/new GenieSurface\(window.getContext\(\),this\)/);
 assert.match(assistant,/getBoolean\("directTap",false\)/);
 assert.match(assistant,/a\.showSession\(new Bundle\(\),0\)/);
 assert.match(assistant,/new DirectWindow\(/);
 assert.match(source('DirectWindow.java'),/new GenieSurface\(context,this\)/);
 assert.doesNotMatch(fs.readFileSync(__dirname+'/AndroidManifest.xml','utf8'),/android.intent.action.(VOICE_)?ASSIST"/);
});
test('Android callback leaves navigation to the launcher and shares the direct window',()=>{
 const source=file=>fs.readFileSync(__dirname+'/app/'+file,'utf8');
 const sessions=source('Sessions.java'),assistant=source('Assistant.java');
 const callback=sessions.slice(sessions.indexOf('class Callback'),sessions.indexOf('class Floating'));
 assert.match(callback,/setUiEnabled\(false\)/);
 assert.match(callback,/Assistant\.assistantCallback\(\)/);
 assert.doesNotMatch(callback,/getWindow\(|startActivity|new GenieSurface/);
 assert.match(assistant,/openOverlay\(false\)/);
 assert.match(assistant,/openOverlay\(true\)/);
 assert.equal(assistant.match(/new DirectWindow\(/g).length,1);
 const direct=source('DirectWindow.java');
 assert.equal(direct.match(/fromTap\?/g).length,1);
 assert.match(direct,/params.setTitle\(fromTap\?/);
});

const compose={type:'screen',dictate:'draft-1',writer:true,streaming:true,language:'he'};
test('a spoken handoff starts writing without a second assistant reply',()=>{
 const {session,wire,phone,commit,actions}=setup();
 commit('open');
 session.event(response({...call,arguments:JSON.stringify({kind:'message',recipient:'maya',text:'Write to Maya'})}));
 session.reply(compose);
 session.reply({type:'phone_result',id:call.call_id,result:{status:'draft'}});
 session.reply(compose);
 assert.equal(wire.filter(e=>e.type==='response.create').length,1);
 assert.equal(phone.filter(e=>e.type==='writer_ready').length,1);
 assert.equal(wire.find(e=>e.type==='session.update').session.audio.input.transcription.language,'he');
 commit('body');commit('body');
 assert.equal(phone.filter(e=>e.type==='writing_turn').length,1);
 session.event(response(call));
 assert.equal(actions().length,1);
 session.close()
});
test('only a committed item in the current draft can authorize one isolated edit',()=>{
 const {session,wire,phone,commit,actions}=setup();
 session.reply(compose);
 const edit={type:'edit',item:'first',key:compose.dictate,draft:'Start a timer.'};
 session.reply(edit);commit(edit.item);
 session.reply({...edit,key:'other'});
 assert.equal(wire.length,1);
 session.reply(edit);session.reply(edit);
 assert.equal(wire.length,2);
 const {metadata,conversation,input,tools}=wire.at(-1).response;
 assert.equal(conversation,'none');
 assert.deepEqual(input[1],{type:'item_reference',id:'first'});
 assert.deepEqual(tools.map(t=>t.name),['revise_draft']);
 const invalid=response(call);
 invalid.response.metadata=metadata;session.event(invalid);
 assert.equal(phone.at(-1).action,'failed');
 assert.equal(actions().length,0);
 commit('second');session.reply({...edit,item:'second'});
 const stale=response({type:'function_call',status:'completed',name:'revise_draft',arguments:'{"action":"write","text":"old"}'});
 stale.response.metadata=wire.at(-1).response.metadata;
 session.reply({...compose,dictate:'new-draft'});
 session.event(stale);
 assert.equal(phone.at(-1).type,'writer_ready');
 assert.equal(phone.at(-1).key,'new-draft');
 assert.equal(phone.filter(e=>e.type==='written').length,1);
 session.close()
});
test('streaming failure falls back to editing with the original audio, and interrupted reads cannot resume',()=>{
 const {session,wire,phone,commit}=setup();
 session.reply(compose);
 session.event({type:'error',error:{event_id:wire.at(-1).event_id}});
 assert.equal(phone.at(-1).type,'stream_unavailable');
 assert.equal(wire.at(-1).session.audio.input.transcription.model,'gpt-4o-transcribe');
 session.reply({type:'read_draft',key:compose.dictate,id:'reading',text:'hello'});
 const metadata=wire.at(-1).response.metadata;
 session.event({type:'response.created',response:{metadata,id:'r'}});
 session.event({type:'input_audio_buffer.speech_started',item_id:'interrupt'});
 assert.equal(wire.at(-1).response_id,'r');
 session.event({type:'read.started',tag:metadata.readback});
 assert(!phone.some(e=>e.type==='read_audio'));
 commit('interrupt');
 session.reply({type:'edit',item:'interrupt',draft:'hello',key:compose.dictate});
 assert.equal(wire.at(-1).response.input[1].id,'interrupt');
 session.close()
});

test('native voice continues into one widget without repeating the microphone turn',()=>{
 const {session,commit,wire,actions}=setup();
 const state={turn:'native1',active:true,discard:false,speaking:false,pending:false};
 session.adopt(state);commit('native1');
 assert.equal(wire.length,0);
 session.event(response(call));
 session.adopt(state);session.event(response(call));
 assert.equal(actions().length,1);
 session.reply({type:'phone_result',id:call.call_id,result:{status:'done'}});
 assert.equal(wire.at(-1).response.tool_choice,'none');
 session.close()
});
test('native cancellation or empty turn never authorizes a late tool result',()=>{
 for(const extra of [{turn:''},{active:false},{discard:true},{speaking:true}]){
  const {session,actions}=setup();
  session.adopt({turn:'abc',active:true,...extra});
  session.event(response(call));assert.equal(actions().length,0);session.close()
 }
});
test('interrupted native tool cannot suppress the next committed request',()=>{
 const {session,actions,wire}=setup();
 session.adopt({turn:'later',active:true,discard:true,speaking:false,pending:true});
 session.event(response(call));assert.equal(actions().length,0);
 assert.equal(wire.at(-1).response.tool_choice,'auto');
 session.event(response({...call,call_id:'second'}));assert.equal(actions().length,1);
 session.close()
});

test('clock waits for its own transcript and ignores a prior utterance',()=>{
 const actions=[];
 const session=turns(()=>{},m=>{if(m.type==='phone_action')actions.push(m)},()=>{},true);
 const transcript=item_id=>session.event({type:'conversation.item.input_audio_transcription.completed',item_id,transcript:'Set an alarm in two minutes'});
 session.event({type:'input_audio_buffer.committed',item_id:'now'});
 session.event(response(call));transcript('old');
 assert.equal(actions.length,0);
 transcript('now');transcript('now');
 assert.equal(actions.length,1);
 assert.equal(actions[0].heard,'Set an alarm in two minutes');
 session.close()
});
test('a new speaker cancels a pending clock and the next action still works',()=>{
 const actions=[];
 const session=turns(()=>{},m=>{if(m.type==='phone_action')actions.push(m)},()=>{},true);
 session.event({type:'input_audio_buffer.committed',item_id:'old'});
 session.event(response(call));
 session.event({type:'input_audio_buffer.speech_started'});
 session.event({type:'input_audio_buffer.speech_stopped'});
 session.event({type:'input_audio_buffer.committed',item_id:'next'});
 session.event({type:'conversation.item.input_audio_transcription.completed',item_id:'next',transcript:'A timer please'});
 session.event(response({...call,call_id:'nextcall'}));
 assert.deepEqual(actions.map(m=>m.id),['nextcall']);
 session.close()
});
