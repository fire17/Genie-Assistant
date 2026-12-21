// Draw exactly the same inputs with and without WASM. Compare visible,
// premultiplied channels so transparent RGB noise cannot hide a real change.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const read=file=>fs.readFileSync(__dirname+'/../'+file,'utf8');
const embedded=require('../src/core/embed.cjs');
for(const file of ['docs/demo/index.html','docs/composer/index.html'])assert.ok(read(file).includes(embedded),file);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage();
  const rows=await page.evaluate(([engine,draw,renderer])=>{
   const scene=`
    const canvas=document.createElement('canvas');
    canvas.width=936;canvas.height=312;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    c.setTransform(2.4,0,0,2.4,0,156-2.4*Y);
    const user={now:.7,lit:.6,slow:.3,phase:1.8};
    const ai={now:.62,lit:.34,slow:.12,phase:.9};
    return (fade,t,style={},moving=true)=>{
     c.clearRect(0,Y-68,390,136);
     hairline(c,t,fade,t,182,{user,ai},{elapsedMotion:t,style:{...defaults,...style},moving,glitter:fade});
     return c.getImageData(0,0,936,312).data
    }
   `;
   const reference=new Function(draw+scene)();
   const compiled=new Function(engine+draw+'\n'+renderer+';if(!genieCore)throw Error("No WASM");'+scene)();
   const samples=[
    ['idle',0,.1],['opening',.45,.127],['duplex',1,1.8],
    ['fills',1,3.2,{waveLine:0,glass:0}],['no glow',1,7.3,{halo:0,outer:0}],
    ['outlines',1,8.65,{waveFill:0}],['reduced motion',1,0,{},false],
    ['custom',.67,4.7,{amplitude:135,elasticity:57,aiFill3:0,userLine1:32}]
   ];
   return samples.map(([name,...args])=>{
    const a=reference(...args),b=compiled(...args);
    let total=0,outliers=0,alpha=0;
    for(let i=0;i<a.length;i++){
     const error=Math.abs(i%4===3?a[i]-b[i]:(a[i]*a[i|3]-b[i]*b[i|3])/255);
     total+=error;
     if(error>4)outliers++;
     if(i%4===3)alpha+=b[i]
    }
    return {name,mean:total/a.length,outliers,alpha}
   })
  },[embedded,read('src/chat/draw.js'),read('src/core/canvas.js')]);
  for(const row of rows){
   console.log(row.name,'mean absolute error',row.mean.toFixed(6),'channels over 4',row.outliers);
   assert.ok(row.alpha>100000&&row.mean<.005&&row.outliers<100,row.name)
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
