// Use the real browser store, message framing and lifecycle with a synthetic Mac.
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright-core');
const source=fs.readFileSync('src/iphone/directory.js','utf8');
const harness=`<!doctype html><script>
window.genieLocalServices=()=>[{id:'telegram',state:'active',account:'Work',secret:'secret'}, {id:'gmail',state:'action',account:'private@example.test'}];
window.ops=[];window.payloads=[];
${source}
</script>`;
const remote=`export default async function(){}
 export class IrohLink{
  static async bind(key){return new IrohLink()}
  close(){}
  async connect(host,protocol){
   let response,header;
   return {close(){},alpn:()=>protocol,remoteId:()=>window.badIdentity?'wrong':host,
    async write(frame){
     if(new DataView(frame.buffer).getUint32(0)!==frame.length-4)throw Error();
     const text=new TextDecoder().decode(frame.slice(4)),e=text.indexOf('\\n'),op=text.slice(0,e),payload=text.slice(e+1);
     ops.push(op);
     let body;
     if(op==='request')body='200\\n123456';
     else if(op==='confirm')body=window.decline?'403\\n':'200\\nlinked';
     else if(op==='directory'){
      payloads.push(payload);
      const here=JSON.parse(payload);
      const devices=[{kind:'mac',name:'Desk',id:'a'.repeat(32),lastSeen:Date.now(),services:[{id:'telegram',state:'syncing'}]},
       {...here,primary:false,lastSeen:Date.now()},{kind:'android',id:'b'.repeat(32),lastSeen:1,name:'Phone',services:[]}];
      body=window.revoked?'403\\n':'200\\n'+JSON.stringify({devices});
     }else if(op==='unlink')body='204\\n';else throw Error();
     header=true;response=new TextEncoder().encode(body)
    },
    async readExact(size){
     if(header){header=false;if(size!==4)throw Error();const buf=new Uint8Array(4);new DataView(buf.buffer).setUint32(0,response.length);return buf}
     if(size!==response.length)throw Error();
     return response
    }}
  }
 }`;
(async()=>{
 const b=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'});
 try{
  const p=await b.newPage({userAgent:'iPhone'}),url='https://example.test/';
  p.setDefaultTimeout(3500);
  await p.route('**/*',r=>r.fulfill(r.request().url()===url?{body:harness,contentType:'text/html'}:
   {contentType:'text/javascript',body:remote}));
  await p.goto(url);
  const compare=()=>p.evaluate(()=>genieWebDirectory.compare('genie-mac://connect/v2/'+'c'.repeat(64)));
  await assert.rejects(p.evaluate(()=>genieWebDirectory.compare('https://example.test/')));
  await p.evaluate(()=>window.badIdentity=true);await assert.rejects(compare());
  assert.deepEqual(await p.evaluate(()=>ops),[]);
  await p.evaluate(()=>window.badIdentity=false);
  assert.equal(await compare(),'123456');
  await p.evaluate(()=>genieWebDirectory.cancel());
  await assert.rejects(p.evaluate(()=>genieWebDirectory.confirm('A')));
  await compare();
  assert.deepEqual(await p.evaluate(()=>ops),['request','request']);
  await p.evaluate(()=>window.decline=true);
  await assert.rejects(p.evaluate(()=>genieWebDirectory.confirm('A')));
  assert.deepEqual(await p.evaluate(()=>genieWebDirectory.state().links),[]);
  await p.evaluate(()=>{window.decline=false;return genieWebDirectory.confirm('Phone')});
  await p.waitForFunction(()=>genieWebDirectory.state().devices.length===2);
  const report=await p.evaluate(()=>JSON.parse(payloads[0]));
  assert.equal(report.kind,'iphone');
  assert.deepEqual(report.services,[{id:'telegram',state:'active',account:'Work'},{id:'gmail',state:'action'}]);
  const data=await p.evaluate(()=>genieWebDirectory.state());
  assert.equal(data.links.length,1);assert.equal(data.devices[1].lastSeen,1);
  assert.doesNotMatch(JSON.stringify(data),/seed|secret|@|cccccccc/);
  await p.reload();
  await p.waitForFunction(()=>ops.includes('directory'));
  assert.deepEqual(await p.evaluate(()=>ops),['directory']);
  await p.evaluate(()=>{window.revoked=true;window.dispatchEvent(new Event('online'))});
  await p.waitForFunction(()=>!genieWebDirectory.state().devices.length);
  await p.evaluate(()=>genieWebDirectory.unlink(genieWebDirectory.state().links[0].ref));
  await p.waitForFunction(()=>ops.includes('unlink'));
  await p.reload();await p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,60)));
  assert.deepEqual(await p.evaluate(()=>ops),[]);
  console.log('Browser directory: consent, peer identity, framing, alias filtering, restart, revoke, unlink passed')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
