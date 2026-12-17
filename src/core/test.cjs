// Compare every command and path coordinate across independent native and
// browser builds, including non-default layer visibility and overlapping speech.
const assert=require('node:assert/strict'),fs=require('node:fs'),exec=require('node:child_process').execFileSync;
const tmp=fs.mkdtempSync(require('node:os').tmpdir()+'/genie-core-');
try{
 const {p,q,e,keys}=new Function(require('./embed.cjs')+';return genieCore')();
 const defaults=new Function(fs.readFileSync(__dirname+'/../chat/draw.js','utf8')+';return defaults')();
 assert.deepEqual(keys,Object.keys(defaults));
 assert.deepEqual([...p.slice(15)],Object.values(defaults));
 exec(process.env.CC||'cc',['-O3','-ffp-contract=off','-std=c11','-Wall','-Werror','genie.c','test.c','-lm','-o',tmp+'/driver'],{cwd:__dirname});
 const data=exec(tmp+'/driver',[],{maxBuffer:8*1024*1024,stdio:['ignore','pipe','inherit']});
 let offset=0,total=0,worst=0;
 function compare(n){
  assert.equal(n,data.readInt32LE(offset));offset+=4;
  for(let i=0;i<n;i++,offset+=4){
   const error=Math.abs(q[i]-data.readFloatLE(offset));
   if(!(error<=.001))assert.fail('Mismatch at '+i+' in frame '+total+' error '+error);
   worst=Math.max(worst,error)
  }
  total++
 }
 for(let j=0;j<32;j++){
  p[0]=j*.375;p[1]=j*.125;p[3]=j*.25;
  p[4]=p[5]=j<4?j*.25:1;p[6]=+(j!==6);
  p[15+keys.indexOf('waveLine')]=j===7?0:100;
  p[15+keys.indexOf('waveFill')]=j===8?0:88;
  p[15+keys.indexOf('glass')]=j===9?0:82;
  e.meter(0,.045,(j%7)/6,72);e.meter(1,.045,(j%3)/2,72);
  compare(e.frame())
 }
 compare(e.compact(347,2,.7,.3));assert.equal(offset,data.length);
 assert.equal(e.compact(0,0,0,0),0);assert.equal(e.compact(10001,0,0,0),0);
 console.log('C and WebAssembly agree on',total,'frames. Largest absolute error',worst);
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
