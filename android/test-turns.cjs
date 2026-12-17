const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const turns=new Function(fs.readFileSync(__dirname+'/app/turns.js','utf8')+';return deviceTurns')();
const call={type:'function_call',name:'phone_action',call_id:'requested',status:'completed',arguments:JSON.stringify({kind:'timer',text:'Set a timer for three minutes.',seconds:180})};
const response=(...output)=>({type:'response.done',response:{status:'completed',output}});
function setup(){
 const wire=[],phone=[];
 const session=turns(m=>wire.push(m),m=>phone.push(m),()=>phone.push({type:'interrupted'}));
 const commit=id=>session.event({type:'input_audio_buffer.committed',item_id:id});
 return {session,commit,wire,phone,actions:()=>phone.filter(m=>m.type==='phone_action')};
}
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
