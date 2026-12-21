// Run offline in CI. Assert a single engine and explicit host capabilities.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),os=require('node:os'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.resolve(root,p),'utf8');
const base='src/composer/engine/',core=read(base+'writer.js')+'\n'+read(base+'language.js');
const web=read('docs/composer/index.html'),phone=read('docs/demo/index.html');
assert(web.includes(core)&&phone.includes(core));assert(!/new WebSocket|\/compose\/event|messageHandlers\.composer/.test(web));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-build-'));
try{
 for(const mode of ['mac','local']){
  execFileSync(process.execPath,[path.join(root,'src/composer/build.cjs'),mode,temp]);
  const html=read(path.join(temp,'index.html'));
  assert(html.includes(core)&&html.includes(read(base+'compose-trace.js')));
  assert.equal(html.includes('new WebSocket'),mode==='local');
  assert.equal(html.includes('messageHandlers.composer'),mode==='mac')
 }
}finally{fs.rmSync(temp,{recursive:true,force:true})}
const {VoiceWriter,deviceEdit,readPassage,previewParts}=new Function(core+'\n'+read(base+'device-edit.js')+'\nreturn {VoiceWriter,deviceEdit,readPassage,previewParts}')();
assert.equal(deviceEdit('Change six to seven.','We meet at six.',null,0).text,'We meet at seven.');
assert.equal(deviceEdit('תשני את היום למחר','ניפגש היום',null,0).text,'ניפגש מחר');
assert.equal(deviceEdit('change six to 9','six six',null,0).action,'ask');
assert.equal(deviceEdit('change six to 9','six six',[4,7],0).text,'six 9');
assert.equal(deviceEdit('write literally undo','Hello',null,5).text,'Hello undo');
assert.equal(deviceEdit('add a red heart','Hello',null,5).text,'Hello ❤️');
assert.equal(readPassage('One. Two.','@last:1:sentences'),'Two.');
assert(previewParts('No, I meant Friday').some(p=>p.kind==='correction'));
let value='Hello',request;
const w=new VoiceWriter({stopReading(){},reading:()=>false,limit:6000,selection:()=>null,read:()=>value,render(){},replace:t=>value=t,post:m=>request=m});
w.receive({type:'writer_ready'});w.receive({type:'writing_turn',item:'one'});
assert.equal(request.draft,'Hello');value='I typed this';w.manual();
w.receive({type:'written',item:'one',action:'write',text:'late'});
assert.equal(value,'I typed this');assert.equal(w.status,'manual');
console.log('PASS shared engine, host isolation, mixed input, Hebrew, English, selections, readback and markers');
