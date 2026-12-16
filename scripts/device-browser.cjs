// Explicit integration test against an owner-created, otherwise unused test guest.
// No recording files or private invitations are written to the project.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
const base=process.argv.includes('--pages')?'https://assistant.akeyo.io/':'http://127.0.0.1:43721/';
const file=process.env.GENIE_LAB_INVITE;
if(!file)throw Error('Provide the private invitation file in GENIE_LAB_INVITE.');
(async()=>{
 const browser=await chromium.launch({args:['--mute-audio','--use-fake-device-for-media-stream']});
 try{
  const page=await browser.newPage({viewport:{width:1060,height:920}});
  page.setDefaultTimeout(25000);
  await page.addInitScript(()=>{
    window.received=0;
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      window.received+=this.buffer?.length||0;
      return start.apply(this,args)
    }
  });
  await page.goto(base+'device.html#'+fs.readFileSync(file).toString('base64'));
  await page.waitForSelector('canvas:visible');
  assert.equal(new URL(page.url()).hash.length,0);
  await page.click('#tone');
  await page.waitForFunction(()=>window.received>=4800);
  await page.waitForFunction(()=>document.querySelector('#latency').textContent.includes('ms'));
  console.log('Android frame, invitation removal and guest tone passed.',await page.innerText('#latency'));
  await page.click('#disconnect');
  await page.waitForSelector('canvas',{state:'hidden'});
 }finally{await browser.close()}
})().catch(()=>{console.error('Android browser check failed. Verify the test guest, sole viewer and audio transport.');process.exitCode=1});
