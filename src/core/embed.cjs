const fs=require('node:fs'),crypto=require('node:crypto');
const read=f=>fs.readFileSync(__dirname+'/'+f);
const hash=crypto.createHash('sha256');
for(const f of ['genie.c','genie.h','style.def','genie.wasm'])hash.update(read(f));
if(hash.digest('hex')!==String(read('genie.sha256')).trim())throw Error('Rebuild src/core/build.sh before packaging');
const keys=[...String(read('style.def')).matchAll(/STYLE\((\w+),/g)].map(m=>m[1]);
module.exports=`const genieCore=(()=>{
 try{
  const bytes=Uint8Array.from(atob('${read('genie.wasm').toString('base64')}'),s=>s.charCodeAt(0));
  const e=new WebAssembly.Instance(new WebAssembly.Module(bytes),{env:Math}).exports;
  const keys=${JSON.stringify(keys)};
  return {e,keys,wheel:new Float32Array(e.memory.buffer,e.dial(0),28),p:new Float32Array(e.memory.buffer,e.start(),15+keys.length),q:new Float32Array(e.memory.buffer,e.buffer(),32768)}
 }catch{return null}
})();\n`;
