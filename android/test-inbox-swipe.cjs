// Synthetic linked chats only. Exercise the Android panel callback and the
// touch path used by the browser or a thread using shared media controls.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright-core');

async function checkOrder(page,list,dir){
 const names=()=>page.locator('#chatRows .contact .meta strong').allTextContents();
 const arrange=page.locator('.listBody>.listArrange'),ordered=page.locator('.listPosition');
 const save=page.locator('.listSave');
 const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('genie.inbox.lists'))[0]);
 const initial=await stored();
 await list.tap();
 assert(await arrange.isDisabled());
 for(const i of [3,2,4])await page.locator('.listMember').filter({hasText:new RegExp('Example '+i+'$')}).tap();
 await arrange.tap();
 const orderNames=()=>ordered.locator('bdi').allTextContents();
 assert.deepEqual(await orderNames(),['Example 1','Example 2','Example 3','Example 4']);
 const pin=dir==='rtl'?'לראש הרשימה':'Move to top';
 assert(await ordered.first().getByRole('button',{name:pin}).isDisabled());
 const third=ordered.nth(2);
 await third.getByRole('button',{name:pin}).tap();
 await page.keyboard.press('Enter'); // At the top, the next enabled control moves the same chat down.
 assert.deepEqual(await orderNames(),['Example 1','Example 3','Example 2','Example 4']);
 await ordered.last().getByRole('button',{name:dir==='rtl'?'הזזה למעלה':'Move up'}).tap();
 const wanted=['Example 1','Example 3','Example 4','Example 2'];
 assert.deepEqual(await orderNames(),wanted);
 assert.deepEqual(await stored(),initial,'Editor changed device storage before Save');
 assert(await page.evaluate(()=>[...document.querySelectorAll('.listPosition')].every(r=>r.scrollWidth<=r.clientWidth)));
 await page.evaluate(()=>deviceBack());
 assert.equal(await arrange.innerText(),dir==='rtl'?'הסדר שלי':'My order');
 await arrange.tap();assert.deepEqual(await orderNames(),wanted);
 await save.tap();
 assert.deepEqual(await names(),wanted);assert.equal((await stored()).ordered,true);
 assert(!JSON.stringify(await stored()).includes('Example'),'Stored names instead of stable keys');
 await page.reload();await page.evaluate(()=>deviceInsets(390,900,32,24,0));
 await page.waitForFunction(()=>operations.includes('list')&&waChat.rows.length===14);
 await list.tap();assert.deepEqual(await names(),wanted);
 await list.tap();await arrange.tap();
 await page.locator('.listOrderEdit button').last().tap();
 await page.locator('.listHeader button').first().tap();
 assert.deepEqual(await names(),wanted);
 assert.equal((await stored()).ordered,true,'Cancel must leave the order in place');
 await list.tap();await arrange.tap();await page.locator('.listOrderEdit button').last().tap();
 await save.tap();
 assert.deepEqual(await names(),['Example 1','Example 2','Example 3','Example 4']);
 assert.equal((await stored()).ordered,false);
 assert.deepEqual(await page.evaluate(()=>operations.filter(k=>['pin','archive','seen','send'].includes(k))),[]);
}
async function checkLongOrder(page,dir){
 const l=(he,en)=>dir==='rtl'?he:en;
 const list=page.locator('.customFilter'),rows=page.locator('.listPosition');
 const names=()=>page.locator('#chatRows .meta strong').allTextContents();
 const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('genie.inbox.lists'))[0]);
 const reload=async()=>{
  await page.reload();
  await page.evaluate(dir=>{deviceInsets(390,900,32,24,0);document.querySelector('#stage').dir=dir},dir);
  await page.waitForFunction(()=>window.waChat?.rows.length===58)
 };
 // Exercise an old saved list, an unavailable member and the 40-row boundary.
 await page.evaluate(()=>{
  const members=Array.from({length:58},(_,i)=>'wa-test'+i+'@s.whatsapp.net');
  members.splice(8,0,'offline');
  localStorage.setItem('genie.inbox.lists',JSON.stringify([{id:'custom-long',name:'Long',members}]));
  sessionStorage.setItem('many','true')
 });
 await reload();
 const normal=await names(),arrange=page.locator('.listBody>.listArrange');
 await list.tap();assert.deepEqual(await names(),normal);
 await list.tap();await arrange.tap();
 assert.equal(await rows.count(),40);
 await rows.nth(39).getByRole('button').last().evaluate(b=>b.click());
 assert.equal(await rows.count(),58);
 const name=await rows.last().locator('bdi').innerText();
 await rows.last().getByRole('button',{name:l('לראש הרשימה','Move to top')}).tap();
 assert.equal(await rows.first().locator('bdi').innerText(),name);
 await page.locator('.listSave').tap();
 const wanted=[...normal];[wanted[39],wanted[40]]=[wanted[40],wanted[39]];
 wanted.unshift(wanted.pop());assert.deepEqual(await names(),wanted);
 const saved=await stored();assert.equal(saved.members[8],'offline');
 await list.tap();await arrange.tap();
 const search=page.getByRole('searchbox',{name:l('חיפוש ברשימה','Search this list')});
 const field=page.locator('.listMove input'),rank=page.locator('.listPickRank:focus');
 await search.fill('Missing');assert.equal(await rows.count(),0);
 await search.fill(wanted.at(-1));assert.equal(await rows.count(),1);
 assert.equal(await rows.first().locator('small').innerText(),'58');
 await search.press('Enter');assert((await rank.getAttribute('aria-label')).includes('58 / 58'));
 await page.keyboard.press('Enter');assert.equal(await field.inputValue(),'58');
 for(const bad of ['0','59','1.5','1e1','']){
  await field.fill(bad);await field.press('Enter');
  assert.equal(await field.getAttribute('aria-invalid'),'true');
  assert((await page.locator('.listMove [role=alert]').innerText()).includes('58'))
 }
 await field.fill('3');await field.press('Escape');
 assert.equal(await rank.locator('small').innerText(),'58');
 await rank.tap();await field.fill('3');await page.evaluate(()=>deviceBack());
 assert.equal(await rank.locator('small').innerText(),'58');
 await rank.tap();await field.fill('3');await field.press('Enter');
 assert.equal(await search.inputValue(),wanted.at(-1));
 assert.equal(await rank.locator('small').innerText(),'3');
 assert((await page.locator('.listAnnouncement').textContent()).includes('3 / 58'));
 wanted.splice(2,0,wanted.pop());
 await page.evaluate(()=>deviceBack());assert.equal(await search.inputValue(),'');
 assert.equal(await rank.locator('bdi').innerText(),wanted[2]);
 assert.equal(await rows.nth(2).locator('bdi').innerText(),wanted[2]);
 await rows.nth(1).locator('.listPickRank').tap();await field.fill('55');
 await page.getByRole('button',{name:l('העברה','Move'),exact:true}).tap();
 wanted.splice(54,0,...wanted.splice(1,1));
 assert.equal(await rank.locator('bdi').innerText(),wanted[54]);
 assert.equal(await rank.locator('small').innerText(),'55');
 assert.equal(await rows.count(),40,'A long jump mounted rows outside the target page');
 assert(await rank.evaluate(b=>{const r=b.getBoundingClientRect(),o=b.closest('.listOrder').getBoundingClientRect();return r.top>=o.top&&r.bottom<=o.bottom}));
 await page.evaluate(()=>deviceBack());await arrange.tap();
 assert.equal(await rank.locator('bdi').innerText(),wanted[54],'resume the moved chat within this draft');
 assert.equal(await rows.count(),40);
 await page.locator('.listOrder').evaluate(el=>el.scrollTop=0);
 await rows.nth(57).waitFor({state:'attached'});
 assert.deepEqual(await rows.locator('bdi').allTextContents(),wanted);
 assert.deepEqual(await stored(),saved);
 await search.fill('example');await page.locator('.listSave').tap();
 assert.deepEqual(await names(),wanted);
 assert.equal((await stored()).members[8],'offline');
 await page.locator('[data-filter=all]').tap();assert.deepEqual(await names(),normal);
 assert.deepEqual(await page.evaluate(()=>operations.filter(k=>['pin','archive','seen','send'].includes(k))),[]);
 await reload();await list.tap();assert.deepEqual(await names(),wanted)
 // Keyboard navigation moves focus only, including across unloaded pages.
 await page.setViewportSize({width:320,height:700});await page.evaluate(()=>deviceInsets(320,700,30,20,0));
 await list.tap();await arrange.tap();assert.equal(await rank.count(),0);
 const unchanged=await stored(),focused=()=>rank.locator('bdi').innerText();
 await search.fill('Example 1');await search.press('Enter');
 const subset=wanted.filter(n=>n.includes('Example 1'));
 await rank.press('End');assert.equal(await focused(),subset.at(-1));
 await rank.press('ArrowUp');assert.equal(await focused(),subset.at(-2));
 await rank.press('Home');assert.equal(await focused(),subset[0]);
 await rank.press('ArrowDown');assert.equal(await focused(),subset[1]);
 await page.evaluate(()=>deviceBack());assert.equal(await focused(),subset[1]);
 await rank.press('End');assert.equal(await focused(),wanted.at(-1));assert.equal(await rows.count(),40);
 assert(await rank.evaluate(b=>b.closest('.listPosition').scrollWidth<=b.closest('.listPosition').clientWidth));
 const remove=async name=>{
  await page.locator('.listOrderEdit button').first().tap();
  await page.locator('.listBody>input[type=search]').fill(name);
  await page.locator('.listMember').getByText(name,{exact:true}).tap();
  await arrange.tap()
 };
 await remove(wanted[0]);
 assert.equal(await focused(),wanted.at(-1),'track identity when a preceding chat is removed');
 assert.equal(await rank.locator('small').innerText(),'57');
 await remove(wanted.at(-1));assert.equal(await focused(),wanted.at(-2),'fall back to the nearest available position');
 await page.locator('.listHeader button').first().tap();
 assert.deepEqual(await stored(),unchanged,'navigation and cancelled edits never persist an anchor or an order');
 assert.deepEqual(await page.evaluate(()=>operations.filter(k=>['pin','archive','thread','seen','send'].includes(k))),[]);
}
// Drive the same surface with and without native tap proxies. A preview
// gesture must leave the actual filter and its persisted value alone.
async function checkGlass(page,dir,touch){
 const picker=page.locator('#chatKinds'),forward=dir==='rtl'?-1:1;
 const view=()=>picker.getAttribute('data-kind');
 const setting=(group,n)=>page.locator('.kindGroup').nth(group).locator('button').nth(n);
 const options=async()=>{
  await page.locator('#inboxMore').tap();
  await page.getByText(dir==='rtl'?'בורר שיחות':'Chat selector',{exact:true}).tap()
 };
 const settle=()=>page.waitForFunction(()=>{
  const b=document.getElementById('chatKinds');
  return b.style.getPropertyValue('--track')===(b.getAttribute('aria-expanded')==='true'?'1':'0')&&
   b.querySelector('.kindLens').style.getPropertyValue('--shine')==='0'
 });
 async function swipe(sign,cancel=false){
  await settle();
  const {x,y,width,height}=await picker.boundingBox(),start=x+width/2;
  const point=d=>({x:start+sign*d,y:y+height/2});
  await touch('touchStart',point(0));
  for(const dx of [8,16,24,32,45])await touch('touchMove',point(dx));
  await touch(cancel?'touchCancel':'touchEnd');
  await page.waitForTimeout(290)
 }
 const autoGap=()=>picker.evaluate(b=>{
  const left=parseFloat(b.style.left);
  return document.getElementById('stage').dir==='rtl'?b.parentElement.offsetWidth-b.offsetWidth-left:left
 });
 const centred=()=>picker.evaluate(b=>{
  const r=b.getBoundingClientRect(),h=b.closest('.titlebar').getBoundingClientRect();
  return Math.abs(r.left+r.width/2-h.left-h.width/2)<1
 });
 assert(Math.abs(await autoGap()-18)<1);
 await options();await setting(2,1).tap();await page.evaluate(()=>deviceBack());await page.waitForTimeout(360);
 assert(await centred(),'aligned to centre of header');
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('genie.inbox.selector')).edge),'center');
 await picker.tap();await page.waitForTimeout(380);
 assert(await centred(),'expanded glass centred');
 await page.evaluate(()=>deviceBack());await page.waitForTimeout(380);
 await options();await setting(2,3).tap();await page.evaluate(()=>deviceBack());await page.waitForTimeout(360);
 assert.equal(await view(),'people');
 await swipe(forward,true);assert.equal(await view(),'people');
 await swipe(forward);assert.equal(await view(),'agents');
 assert.equal(await picker.getAttribute('aria-expanded'),'false');
 assert.equal(await page.locator('.kindHint>span').nth(1).evaluate(e=>e.style.opacity),'1');
 await swipe(-forward);assert.equal(await view(),'people');
 await picker.tap();await page.waitForTimeout(380);
 await swipe(forward);assert.equal(await view(),'agents');
 assert.equal(await picker.getAttribute('aria-expanded'),'true');
 await swipe(-forward);assert.equal(await view(),'people');
 await page.evaluate(()=>deviceBack());await page.waitForTimeout(380);
 await options();await setting(0,1).tap();await setting(1,1).tap();await setting(2,0).tap();
 await page.evaluate(()=>deviceBack());await page.waitForTimeout(400);
 assert(await picker.locator('[data-kind=people] b').isVisible());
 const left=async()=>picker.evaluate(b=>b.getBoundingClientRect().left);
 const x=await left();await picker.tap();await page.waitForTimeout(290);
 assert.equal(await view(),'agents');assert.equal(await picker.getAttribute('aria-expanded'),'false');
 await options();await setting(2,2).tap();await page.evaluate(()=>deviceBack());await page.waitForTimeout(400);
 assert(await left()>x+30);
 await options();await setting(1,2).tap();await page.evaluate(()=>deviceBack());await page.waitForTimeout(380);
 await picker.locator('[data-kind=people]').tap();await page.waitForTimeout(380);
 assert.equal(await view(),'people');assert.equal(await picker.getAttribute('aria-expanded'),'true');
 await options();await setting(0,0).tap();await setting(1,0).tap();await setting(2,3).tap();
 await page.evaluate(()=>deviceBack());await page.waitForTimeout(400);
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('genie.inbox.selector'))),{layout:'auto',labels:false,edge:'auto'});
 assert.equal(await picker.getAttribute('aria-expanded'),'false')
}
async function checkPicker(page,native,dir,touch){
 const picker=page.locator('#chatKinds'),menu=page.locator('#menu');
 const option=k=>picker.locator('[data-kind='+k+']');
 async function open(){
  if(native){
   await page.waitForFunction(()=>!!hit('header','#inboxMore')||!!hit('header','#exitChat'));
   assert(await page.evaluate(()=>![...document.querySelectorAll('#chatKinds button')].some(b=>hit('header','#chatKinds [data-kind='+b.dataset.kind+']'))))
  }
  await picker.tap();
  assert.equal(await picker.getAttribute('aria-expanded'),'true');
  assert.equal(await picker.getByRole('radio').count(),3);
  assert.equal(await picker.locator('[aria-checked=true]').getAttribute('data-kind'),await picker.getAttribute('data-kind'));
  assert(await option('both').locator('b').isHidden());
  assert.equal(await option('both').locator('svg.people,svg.agents').count(),2)
 }
 async function choose(kind){
  await open();await option(kind).tap();await menu.waitFor({state:'hidden'});
  assert.equal(await picker.getAttribute('aria-expanded'),'false');
  assert.equal(await picker.getAttribute('data-kind'),kind)
 }
 assert.equal(await option('people').getAttribute('aria-label'),dir==='rtl'?'אנשים':'People');
 await page.locator('[data-filter=unread]').tap();
 await choose('both');assert.equal(await picker.locator('b:visible').count(),0);
 assert.equal(await option('both').locator('svg.people,svg.agents').count(),2);
 await page.locator('#inbox .listAdd').tap();
 await page.locator('.listBody label input').fill('Family');
 await page.locator('.listBody input[type=search]').fill('Example 1');
 await page.locator('.listMember').first().tap();
 await page.locator('.listSave').tap();
 assert.equal(await page.locator('#chatRows .contact').count(),1);
 await page.locator('[data-filter=all]').tap();
 await choose('agents');assert.equal(await option('agents').getAttribute('aria-label'),dir==='rtl'?'סוכנים':'Agents');
 assert.equal(await page.locator('#chatRows .contact:not(.agentRow)').count(),0);
 assert(await page.locator('[data-filter=groups]').isHidden());
 await choose('people');
 assert.equal(await page.locator('[data-filter=unread]').getAttribute('aria-pressed'),'true');
 await page.locator('[data-filter=all]').tap();
 await open();await page.evaluate(()=>deviceBack());
 assert.equal(await picker.getAttribute('aria-expanded'),'false');assert.equal(await picker.getAttribute('data-kind'),'people');
 await open();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 assert.equal(await picker.getAttribute('data-kind'),'agents');
 // A cold page with a newly restored linked inbox must keep the explicit choice.
 await page.evaluate(dir=>{localStorage.setItem('genie.ui.direction',JSON.stringify(dir));sessionStorage.clear()},dir);
 await page.reload();await page.evaluate(()=>deviceInsets(390,900,32,24,0));
 await page.waitForFunction(()=>operations.includes('list')&&!document.querySelector('#stage').hasAttribute('data-wa-screen'));
 await page.locator('#chatRows .agentRow').first().waitFor();
 const agentName=await page.locator('#chatRows .agentRow .meta strong').first().innerText();
 assert.equal(await picker.getAttribute('data-kind'),'agents');
 await page.locator('#compose').tap();await page.locator('#exitChat').waitFor();
 assert.equal(await picker.getAttribute('data-kind'),'agents');
 await choose('agents');await page.locator('#exitChat').tap();
 assert.equal(await picker.getAttribute('data-kind'),'agents');
 await choose('people');
 await page.locator('#chatRows .contact .count').first().waitFor();
 const list=page.locator('.customFilter');
 assert.equal(await list.textContent(),'Family');
 // Long lists still pan independently in both directions, including when
 // Android normally owns the vertical list.
 const rail=page.locator('#inbox .filters');
 if(native)await page.waitForFunction(()=>!layer('contacts'));
 const bounds=await rail.boundingBox(),y=bounds.y+bounds.height/2;
 await rail.evaluate(el=>el.scrollLeft=0);
 await touch('touchStart',{x:180,y});
 for(const x of [35,75,135])await touch('touchMove',{x:180+(dir==='rtl'?x:-x),y});
 await touch('touchEnd');
 await page.waitForFunction(()=>Math.abs(document.querySelector('#inbox .filters').scrollLeft)>0);
 assert.equal(await page.locator('#contacts').evaluate(el=>el.scrollTop),0);
 await list.tap();assert.equal(await page.locator('#chatRows .contact').count(),1);
 const inboxSearch=page.locator('#searchBox'),memberSearch=page.locator('.listBody input[type=search]');
 const searchStyle=()=>inboxSearch.evaluate(input=>{
  const field=input.closest('.lookup'),style=getComputedStyle(field);
  return {edge:[style.boxShadow,style.borderWidth,style.outlineStyle],icon:getComputedStyle(field.querySelector('label')).color}
 });
 const idle=await searchStyle();
 assert.deepEqual(idle.edge,['none','0px','none'],'No rim around inbox search');
 await inboxSearch.fill('Example 0');
 const focused=await searchStyle();
 assert.deepEqual(focused.edge,idle.edge);
 assert.notEqual(focused.icon,idle.icon,'The search icon indicates keyboard focus');
 await page.waitForFunction(()=>window.waChat.query==='Example 0'&&waChat.rows.length===1);
 await list.tap();await memberSearch.fill('Example 1');
 const member=page.locator('.listMember[aria-pressed=true]');
 assert.match(await member.innerText(),/Example 1$/,'An inbox query must not hide a selected member');
 await page.evaluate(()=>deviceBack());assert.equal(await inboxSearch.inputValue(),'Example 0');
 await list.tap();await page.locator('.listSave').tap();
 assert.equal(await inboxSearch.inputValue(),'');
 await page.waitForFunction(()=>window.waChat.query==='');
 assert.match(await page.locator('#chatRows .contact').innerText(),/Example 1/);
 await checkOrder(page,list,dir);
 await list.tap();await page.locator('.listHeader button').last().tap();
 assert.equal(await list.count(),0);
 const label=(he,en)=>dir==='ltr'?en:he;
 await page.locator('#inbox .listAdd').tap();
 await page.locator('.listBody label input').fill('Helpers');
 await memberSearch.fill(agentName);
 await page.locator('.listMember').first().tap();
 assert((await page.locator('.listSave').innerText()).includes(label('הצגה בסוכנים','Open in Agents')));
 await page.locator('.listSave').tap();
 assert.equal(await picker.getAttribute('data-kind'),'agents');
 assert.equal(await page.locator('#chatRows .agentRow').count(),1);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('genie.inbox'))),'people');
 await list.tap();await page.locator('.listHeader button').last().tap();
 await choose('people');
 const search=page.locator('#searchBox'),compose=page.locator('#compose'),title=page.locator('#boxTitle');
 assert.equal(await search.getAttribute('placeholder'),label('חיפוש בשיחות עם אנשים','Search chats with people'));
 assert.equal(await compose.getAttribute('aria-label'),label('שיחה חדשה','New chat'));
 const yesterday=page.locator('#chatRows .contact').filter({hasText:'Example 13'}).locator('time');
 assert.equal(await yesterday.textContent(),label('אתמול','Yesterday'));
 await page.locator('#inboxMore').tap();
 await menu.getByText(label('חיפוש בכל ההודעות','Search all messages'),{exact:true}).waitFor();
 await menu.getByText(label('ארכיון','Archive'),{exact:true}).tap();
 assert.equal(await title.textContent(),label('ארכיון','Archive'));
 await page.locator('#chatRows .empty').getByText(label('הארכיון ריק','Archive is empty')).waitFor();
 await page.locator('#exitChat').tap();await compose.tap();
 assert.equal(await title.textContent(),label('שיחה חדשה','New chat'));
 await page.locator('.waStart').getByText(label('הודעות לעצמי','Message yourself'),{exact:true}).waitFor();
 await page.locator('.waStart').getByText(label('קבוצה חדשה','New group'),{exact:true}).waitFor();
 await page.locator('#exitChat').tap();
 assert.equal(await title.textContent(),label('ג׳יני','Genie'))
}
async function checkSearchAppearance(page,dir){
 const search=page.locator('#searchBox'),picker=page.locator('.searchLookPicker');
 const entry=page.locator('.searchLookEntry');
 const active=()=>search.evaluate(el=>el.closest('.lookup').dataset.searchLook||'auto');
 async function open(){
  await page.locator('#inboxMore').tap();await entry.tap();await picker.waitFor();
  const [field,panel]=await Promise.all([search.boundingBox(),picker.boundingBox()]);
  assert(panel.y>=field.y+field.height,'Keep the actual search field visible');
  assert.equal(await picker.locator('[aria-pressed=true]').getAttribute('data-look'),await active())
 }
 const select=look=>picker.locator('[data-look='+look+']').tap();
 const style=()=>search.evaluate(el=>{
  const field=el.closest('.lookup');
  return [getComputedStyle(field).backgroundColor,getComputedStyle(field.querySelector('label')).color,getComputedStyle(el).fontWeight]
 });
 assert.equal(await active(),'auto');await open();
 let previous;
 for(const look of ['soft','deep']){
  await select(look);assert.equal(await active(),look);
  await page.waitForFunction(()=>!document.querySelector('#inbox .lookup').getAnimations().length);
  const selected=await style();
  if(previous)selected.forEach((v,i)=>assert.notEqual(v,previous[i]));
  previous=selected;
  await picker.locator('.searchLookHead button').tap();
  await search.focus();assert.deepEqual(await style(),selected);
  await search.blur();
  await page.reload();await page.evaluate(dir=>{deviceInsets(390,900,32,24,0);document.querySelector('#stage').dir=dir},dir);
  await page.locator('#chatRows .contact').first().waitFor();
  assert.equal(await active(),look);await open()
 }
 await select('auto');assert.equal(await active(),'auto');
 await page.evaluate(()=>deviceBack());await picker.waitFor({state:'hidden'});
 assert.deepEqual(await page.evaluate(()=>changes),[])
}
async function checkInboxScroll(page,native){
 // Scroll through the former 50px collapse threshold and back. Neither
 // header should jump, resize or drift under the stationary search box.
 const at=async y=>page.evaluate(async([y,native])=>{
  const box=document.querySelector('#contacts');
  if(native){
   // Archive and banner changes can retire the scroll layer even between
   // two Playwright calls. Resolve and dispatch in the same browser turn.
   const deadline=performance.now()+5000;
   let contacts=layer('contacts');
   while(contacts?.id==null){
    if(performance.now()>=deadline)throw Error('Missing contacts layer for scroll to '+y);
    await new Promise(requestAnimationFrame);
    contacts=layer('contacts')
   }
   panelClient.action(contacts.id,'scroll',y)
  }else box.scrollTop=y;
  return new Promise(done=>requestAnimationFrame(()=>{
   const rect=selector=>document.querySelector(selector).getBoundingClientRect();
   const rail=rect('#inbox .filters'),list=box.getBoundingClientRect();
   done({top:list.top,height:list.height,y:box.scrollTop,rail:rail.top,railBottom:rail.bottom,
     row:rect('#chatRows .contact').top,search:rect('.lookup').bottom})
  }))
 },[y,native]);
 for(const archived of [false,true]){
  for(const banner of [true,false]){
   await page.evaluate(banner=>genieReleases.update({installed:125,current:127,available:banner?129:0,phase:'available'}),banner);
   assert.equal(await page.locator('#releaseBanner').isVisible(),banner);
   const [sources,search,update]=await page.evaluate(()=>['#sourceStrip','#inbox .lookup','#releaseBanner'].map(selector=>{
    const {left,right}=document.querySelector(selector).getBoundingClientRect();
    return [left,right]
   }));
   assert(sources[1]>sources[0]);
   assert.deepEqual(search,sources,'Search should align to both edges of Main');
   if(banner)assert.deepEqual(update,sources,'The update banner should align to both edges of Main');
   assert.equal(await page.locator('#archiveEntry').isVisible(),archived);
   if(native)await page.waitForFunction(()=>!!hit('contacts','[data-filter=all]')&&!!hit('contacts','#chatRows .contact'));
   const start=await at(0);
   assert(start.top>=start.search);
   for(const y of [13,42,48,51,59,150,53,48,28,0]){
    const frame=await at(y);
    assert.equal(frame.y,y);
    assert.equal(frame.top,start.top);assert.equal(frame.height,start.height);
    assert.equal(frame.rail+y,start.top);assert.equal(frame.row+y,start.row);
    if(y===150)assert(frame.railBottom<=frame.top)
   }
  }
  // An archive change arriving from another client must not move the chat
  // being read, even if the first shortcut appears or the last disappears.
  const before=await at(160);
  await page.evaluate(flag=>syncArchive(flag),!archived);
  await page.locator('#archiveEntry').waitFor({state:archived?'hidden':'visible'});
  assert.equal((await page.locator('#chatRows .contact').first().boundingBox()).y,before.row);
  await at(0)
 }
}
async function check(browser,html,native,dir){
 const page=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5500);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(native=>{
  window.scene={layers:[]};window.operations=[];window.probes=[];
  window.GenieHost={
   pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
  };
  if(native)Object.assign(GenieHost,{
   panelArt(){},clearPanels(){throw Error('Unexpected native fallback')},
   panelGlyphs(raw){
    const glyphs=JSON.parse(raw);
    probes.push(...glyphs);
    return glyphs.map(c=>c==='🫨'?'0':'1').join('')
   },
   panels(json){
    const next=JSON.parse(json);
    next.layers=next.layers.map(layer=>typeof layer==='number'?scene.layers.find(x=>x.id===layer):layer);
    window.scene=next;return true
   }
  });
  const now=Date.now();window.changes=[];window.fail=false;
  const bulk=sessionStorage.getItem('many')==='true';
  const people=Array.from({length:bulk?58:14},(_,i)=>({jid:'test'+i+'@s.whatsapp.net',name:'Example '+i,text:'Fixture',at:now-i*1000,unread:i?0:6}));
  if(bulk){people[2].pinned=true;people[2].pinRank=4;people[56].name='שיחה לדוגמה'}
  people.at(-1).at=new Date(now).setHours(-12,0,0,0);
  let revision=1;
  window.syncArchive=flag=>{
   people.at(-1).archived=flag;revision++;
   document.dispatchEvent(new Event('visibilitychange'))
  };
  window.GenieWhatsApp={request(id,raw){
   const req=JSON.parse(raw);operations.push(req.op);
   let result={};
   switch(req.op){
    case 'state':result={phase:'online',linked:true,rev:revision};break;
    case 'list':result.chats=people.filter(p=>p.name.includes(req.text||''));break;
    case 'addressBook':result={self:'self@s.whatsapp.net',contacts:[]};break;
    case 'archive':case 'seen':{
     changes.push(req);
     if(fail){result.error='offline';break}
     const t=people.find(x=>x.jid===req.jid);
     if(req.op==='archive')t.archived=req.flag;
     else if(req.swipe.at!==t.at||req.swipe.was!==t.unread)result.error='changed';
     else t.unread=req.swipe.to;
     break
    }
    case 'thread':result.messages=[
     {id:'msg',text:'Example text 🧑🏽‍🚀 🧑🏽‍🚀',kind:'text',at:now},
     {id:'clip',kind:'video',text:'Video',caption:'',at:now-1000,width:640,height:360,seconds:8}
    ];break;
    case 'preview':case 'avatar':break;
   }
   setTimeout(()=>waReply(id,JSON.stringify(result)),8)
  }};
  window.layer=name=>scene.layers.find(l=>l.kind===name);
  window.hit=(name,selector)=>{
   const layer=window.layer(name),el=document.querySelector(selector);
   if(!layer||!el)return null;
   const {left,top,width,height}=el.getBoundingClientRect();
   // A native scroll updates the surface offset without republishing its paint.
   const offset=document.getElementById(name)?.scrollTop??layer.top;
   return layer.taps.find(({b})=>Math.abs(b[0]+layer.b[0]-left)<1&&Math.abs(b[1]+layer.b[1]-offset-top)<1&&
    Math.abs(b[2]-width)<1&&Math.abs(b[3]-height)<1)
  }
 },native);
 const chat='#chatRows .contact',first=page.locator(chat).first();
 const action=page.locator('#quickChatAction'),undo=page.locator('#quickChatUndo button').first();
 const archive=dir==='rtl'?1:-1;
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const center=async()=>{
  const b=await first.boundingBox();
  return {x:b.x+b.width/2,y:b.y+b.height/2}
 };
 async function move(x,y=0,cancel=false){
  const p=await center();
  await touch('touchStart',p);
  for(const f of [.3,.7,1])await touch('touchMove',{x:p.x+x*f,y:p.y+y*f});
  await touch(cancel?'touchCancel':'touchEnd')
 }
 async function reveal(sign){
  if(native){
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await page.waitForFunction(el=>!!hit('contacts',el),chat);
   await page.evaluate(([el,sign])=>panelClient.action(hit('contacts',el).id,'chatSwipe',sign),[chat,sign]);
   await page.waitForFunction(()=>!layer('contacts')&&!!layer('header'))
  }else await move(101*sign);
  await action.waitFor();
  assert((await action.boundingBox()).x*(sign>0?1:-1)<(sign>0?50:-210));
 }
 const writes=()=>page.evaluate(()=>changes.length);
 async function shot(name){
  if(process.env.SHOTS&&!native){
   await page.waitForTimeout(260);
   await page.screenshot({path:path.join(process.env.SHOTS,name+'-'+dir+'.png')})
  }
 }
 try{
  await page.goto('https://appassets.androidplatform.net/index.html');
  await page.evaluate(dir=>{deviceInsets(390,900,32,24,0);document.querySelector('#stage').dir=dir},dir);
  await first.waitFor();await first.locator('.count').waitFor();
  await checkSearchAppearance(page,dir);
  if(!native)await checkGlass(page,dir,touch);
  await checkPicker(page,native,dir,touch);
  await checkInboxScroll(page,native);
  if(!native){
   await move(32);
   await move(95,0,true);
   assert(await action.isHidden());
   await move(-12,-91);
   assert(await action.isHidden());assert(await page.locator('#pickBar').isHidden());
   await page.waitForTimeout(480);await page.locator('#contacts').evaluate(el=>el.scrollTop=0);
   await page.waitForTimeout(120);
   const p=await center();await touch('touchStart',p);await page.locator('#pickBar').waitFor();await touch('touchEnd');
   await move(108);assert(await action.isHidden());
   // An Android browser may omit a compatibility click after a gesture.
   await page.locator('#pickBar [data-act=cancel]').evaluate(el=>{
    el.addEventListener('click',e=>e.stopImmediatePropagation(),true)
   });
   await page.evaluate(()=>{
    window.cancelTrace=[];
    for(const type of ['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','click'])
     document.addEventListener(type,e=>cancelTrace.push([type,e.target.tagName,e.target.closest('button')?.dataset.act]),true);
   });
   await page.locator('#pickBar [data-act=cancel]').tap();
   // A touchend can be acknowledged before the browser dispatches its
   // synthesized click. Swipes must remain disabled until selection exits.
   await page.locator('#pickBar').waitFor({state:'hidden'}).catch(async err=>{
    console.error('Cancel input sequence',await page.evaluate(()=>cancelTrace));throw err
   });
   assert.equal(await page.locator('#glass').getAttribute('data-picking'),null);
   assert.equal(await first.getAttribute('aria-pressed'),null);
  }
  assert.equal(await writes(),0);
  await reveal(archive);assert(await action.evaluate(b=>b.classList.contains('quickArchive')));
  assert.equal(await writes(),0);
  await shot('archive');
  await page.keyboard.press('Escape');assert(await action.isHidden());
  await reveal(-archive);assert(await action.evaluate(b=>b.classList.contains('quickRead')));
  await action.evaluate(el=>el.addEventListener('click',e=>e.stopImmediatePropagation(),{capture:true,once:true}));
  assert.equal(await writes(),0);await action.tap();await undo.waitFor();
  assert.equal(await first.locator('.count').count(),0);
  await shot('undo');
  await undo.tap();await undo.waitFor({state:'hidden'});
  await first.locator('.count').waitFor();assert.equal(await first.locator('.count').textContent(),'6');
  assert.equal(await writes(),2);
  await reveal(archive);await action.tap();await undo.waitFor();
  assert.equal(await first.locator('strong').textContent(),'Example 1');
  await undo.tap();await first.locator('.count').waitFor();
  assert.equal(await first.locator('strong').textContent(),'Example 0');
  assert.deepEqual(await page.evaluate(()=>changes.map(x=>[x.op,x.flag])),[['seen',false],['seen',true],['archive',true],['archive',false]]);
  await page.evaluate(()=>window.fail=true);await reveal(archive);await action.tap();
  await page.locator('#notice').waitFor();assert.equal(await first.locator('strong').textContent(),'Example 0');
  assert(await undo.isHidden());
  assert.deepEqual(await page.evaluate(()=>operations.filter(op=>!['avatar','state','list','archive','seen','addressBook'].includes(op))),[]);
  if(native)await checkLongOrder(page,dir);
  assert.deepEqual(errors,[]);
  console.log('Inbox picker persistence, swipe reveal, guarded read, archive, undo, cancellation and offline errors passed',native?'native':'touch',dir)
 }finally{await page.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-swipe-'));let browser;
 try{
  const file=path.join(dir,'app.html');
  execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  for(const direction of ['rtl','ltr'])for(const native of [false,true])await check(browser,html,native,direction)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
