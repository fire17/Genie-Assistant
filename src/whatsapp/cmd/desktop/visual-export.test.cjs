const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('selected desktop photo saves only a complete, authorized stream',async()=>{
 let opened=true,transfer=true,pickers=0,downloads=0,saved=0,aborted=0,bytes=0;
 const handle='A'.repeat(26),filename='Genie-test.jpg';
 const window={addEventListener(){},async showSaveFilePicker(options){
  pickers++;assert.equal(options.suggestedName,filename);
  return {async createWritable(){return new WritableStream({
   write(block){bytes+=block.byteLength},close(){saved++},abort(){aborted++}
  })}}
 }};
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},TransformStream,
  document:{head:{append(){}},createElement:()=>({})},sessionStorage:{setItem(){}},setInterval(){},
  async fetch(url,init){
   downloads++;assert.equal(url,'/genie-document/'+handle);assert.equal(init.mode,'same-origin');
   assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');
   return new Response(new Uint8Array(transfer?512:256),{headers:{'Content-Length':'512'}})
  }
 });
 const save=()=>window.GenieWhatsApp.saveVisual(filename,handle,512,()=>opened);
 const first=save();opened=false;
 assert.equal(await first,false);assert.equal(downloads,0);
 opened=true;assert.equal(await save(),true);
 assert.deepEqual([bytes,saved,downloads],[512,1,1]);
 transfer=false;await assert.rejects(save());
 assert.deepEqual([pickers,saved,aborted],[3,1,1]);
});
