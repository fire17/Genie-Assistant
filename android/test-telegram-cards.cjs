// Offline synthetic shares only. The renderer must create no links, actions,
// imports or map requests, even for URL-like text in a contact or poll.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright-core');

async function test(){
 const {describeCard}=await import('./telegram/cards.js');
 const describe=(media,attributes={})=>describeCard({media,...attributes});
 const untrusted='<img src="https://invalid.test/">',secret='EXCLUDED';
 const share={type:'contact',firstName:untrusted,lastName:'Example',phoneNumber:'+000 001',userId:secret,vcard:secret};
 const contact=describe(share);
 assert.deepEqual(contact,{kind:'contact',name:untrusted+' Example',phone:'+000 001'});
 assert.equal(describe({...share,phoneNumber:'javascript:alert(1)'}).phone,'');
 const location={type:'location',latitude:0,longitude:-3.5,accessHash:secret};
 const venue=describe({type:'venue',title:'מיקום',address:'https://invalid.test/',location,source:secret});
 assert.deepEqual(venue,{kind:'location',title:'מיקום',address:'https://invalid.test/',latitude:0,longitude:-3.5});
 assert.deepEqual(describe(location),{kind:'location',latitude:0,longitude:-3.5});
 for(const data of [{latitude:91},{longitude:-181},{longitude:NaN},{type:'live_location'},{hasSpoiler:true}])
  assert.equal(describe({...location,...data}),undefined);
 const media={type:'poll',question:'בחירה',results:{totalVoters:5,recentVoters:[secret]},answers:[
  {text:'Option 1',result:{voters:3},data:secret},{text:untrusted,result:{voters:0}},{text:'אפשרות',voters:0}]};
 const poll=describe(media);
 assert.deepEqual(poll.options,[{text:'Option 1',votes:3},{text:untrusted,votes:0},{text:'אפשרות'}]);
 assert.equal(poll.total,5);
 const hidden=describe({...media,hideResultsUntilClose:true});
 assert.equal(hidden.total,undefined);
 assert(hidden.options.every(o=>!('votes'in o)));
 assert.equal(describe({...media,isClosed:true,hideResultsUntilClose:true}).total,5);
 assert.equal(describe({get type(){throw Error('bad share')}}),undefined);
 for(const sample of [share,media,location]){
  for(const attr of [{ttlPeriod:10},{isContentProtected:true},{raw:{media:{ttlSeconds:10}}}])
   assert.equal(describe(sample,attr),undefined);
  assert.equal(describe({...sample,ttlSeconds:10}),undefined);
  assert(!JSON.stringify(describe(sample)).includes(secret))
 }
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:320,height:700}});
  const requests=[];
  await page.route('**/*',r=>{requests.push(r.request().url());return r.abort()});
  const root=__dirname+'/../src/chat/';
  for(const style of ['polls','shared-items','telegram-cards'])await page.addStyleTag({path:root+style+'.css'});
  await page.evaluate(()=>{
   window.stage=document.body;
   window.node=(name,cls,text)=>{
    const el=document.createElement(name);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el
   };
   window.iconEl=(_,cls)=>node('span',cls)
  });
  await page.addScriptTag({path:root+'telegram-cards.js'});
  for(const dir of ['rtl','ltr']){
   const result=await page.evaluate(({dir,cards})=>{
    stage.replaceChildren();stage.dir=dir;stage.style.width='210px';
    for(const card of cards)telegramCards.render({card},stage);
    return {
     text:stage.textContent,
     actions:stage.querySelectorAll('a,button,input,img,iframe,video').length,
     bars:[...stage.querySelectorAll('.pollBar')].map(el=>el.style.getPropertyValue('--votes')),
     fits:stage.scrollWidth<=stage.clientWidth
    }
   },{dir,cards:[contact,venue,poll,hidden]});
   assert(result.text.includes(untrusted)&&result.text.includes('0.00000, -3.50000'));
   assert(result.text.includes(dir==='ltr'?'Read only':'לקריאה בלבד'));
   assert.deepEqual(result.bars,['60%','0%']);
   assert.equal(result.actions,0);
   assert(result.fits)
  }
  assert.deepEqual(requests,[])
 }finally{await browser.close()}
 console.log('Telegram read-only card extraction, protection, safe rendering and RTL/LTR layout passed')
}
test().catch(e=>{console.error(e);process.exitCode=1});
