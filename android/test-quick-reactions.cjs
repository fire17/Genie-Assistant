// Local fixture only, no WhatsApp session or live bridge.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright-core');
const html=require('../src/chat/build.cjs')();
const defaults=['👍','❤️','😂','😮','😢','🙏'];
async function check(browser,dir,width,height){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 const errors=[];
 page.setDefaultTimeout(5200);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:html}):route.abort());
 const q=s=>page.locator(s),slot=i=>q('#pickBar [data-slot="'+i+'"]');
 const act=id=>q('#pickBar [data-act="'+id+'"]'),picked=q('#history .post.picked');
 const row=()=>q('#pickBar [data-slot]').allTextContents();
 const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('genie.emoji.v1.local')));
 async function select(){
  await q('#draft').waitFor();
  await page.evaluate(d=>document.querySelector('#stage').dir=d,dir);
  await q('#history .post .bubble').last().dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await act('quick').click();await slot(0).waitFor()
 }
 const fit=async()=>{
  assert(await q('#pickBar').evaluate(bar=>{
   const b=bar.getBoundingClientRect(),all=[...bar.querySelectorAll('button')].map(e=>e.getBoundingClientRect());
   // The simulated phone scales its whole frame to the host viewport.
   const unit=b.width/bar.clientWidth;
   return all.every(x=>x.left>=b.left-1&&x.right<=b.right+1&&x.width>=Math.max(24,28*unit)&&x.height>=40*unit)&&
    bar.scrollWidth<=bar.clientWidth+1&&all.every((x,i)=>!i||Math.abs(x.left-all[i-1].left)>25)
  }));
  const [a,b]=await Promise.all([slot(0).boundingBox(),slot(1).boundingBox()]);
  assert.equal(a.x>b.x,dir==='rtl')
 };
 async function replace(g){
  await q('#emojiSearch').fill(g);await q('#emojiGrid [data-glyph="'+g+'"]').tap();
  await q('#emojis').waitFor({state:'hidden'});await act('editQuick').waitFor()
 }
 try{
  await page.goto('https://fixture.invalid/?messages=maya');
  await q('#draft').fill('Intact');await select();await fit();
  assert.deepEqual(await row(),defaults);
  const b=await slot(2).boundingBox();
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});
  await act('resetQuick').waitFor();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await q('#emojis').waitFor();assert.equal(await slot(2).getAttribute('aria-pressed'),'true');await fit();
  if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'quick-'+dir+'.png')});
  await replace('🫱🏻‍🫲🏾');
  const custom=defaults.slice();custom[2]='🫱🏻‍🫲🏾';
  assert.deepEqual(await row(),custom);
  assert.deepEqual(await saved(),{recent:[],favorites:[],tones:{},presets:custom});
  assert.equal(await q('#draft').inputValue(),'Intact');
  assert.equal(await picked.locator('.waReactions').count(),0);
  await act('editQuick').click();await slot(4).tap();await replace('❤️');
  [custom[1],custom[4]]=[custom[4],custom[1]];
  assert.deepEqual(await row(),custom);
  await act('editQuick').click();await page.keyboard.press('Escape');
  await act('editQuick').waitFor();assert.deepEqual(await row(),custom);
  await act('editQuick').click();await q('#happy').tap();
  await act('editQuick').waitFor();assert(await q('#emojis').isHidden());
  await act('editQuick').click();await act('stopQuick').click();
  assert(await q('#emojis').isHidden());assert.deepEqual(await row(),custom);
  await act('editQuick').click();
  await q('#history .post:not(.picked) .bubble').last().click();
  assert.equal(await picked.count(),2);assert(await q('#emojis').isHidden());
  assert.equal(await q('#pickBar [data-slot]').count(),0);
  assert(await act('quick').isHidden());assert(await act('editQuick').isHidden());
  await page.reload();await select();assert.deepEqual(await row(),custom);
  await act('editQuick').click();await act('resetQuick').click();
  assert(await q('#emojis').isHidden());assert.deepEqual(await row(),defaults);
  assert.equal((await saved()).presets,null);
  await act('moreEmoji').click();await q('#emojis').waitFor();
  await q('#emojiSearch').fill('🔥');await q('#emojiGrid [data-glyph="🔥"]').tap();
  await q('#history .post .waReactions').last().waitFor();
  await select();assert.deepEqual(await row(),defaults);await fit();
  assert.equal(await q('#pickBar .quickOwn').textContent(),'🔥');
  await q('#pickBar .quickOwn').tap();await q('#history .post .waReactions').last().waitFor({state:'hidden'});
  await page.evaluate(()=>{
   localStorage.setItem('genie.emoji.v1.local',JSON.stringify({presets:['text','😅','😅','😂','😮','😢']}));
  });
  await page.reload();await select();assert.deepEqual(await row(),defaults);
  await act('cancel').tap();
  await q('#draft').fill('Keep this draft');
  const last=q('#history .post .bubble').last();
  // Both All emoji buttons disappear with the selection. Escape must let
  // the keyboard open actions again on the same message without a pointer.
  await q('#draft').evaluate(el=>el.setSelectionRange(5,9));
  await last.focus();
  for(const drawer of [true,false]){
   await page.keyboard.press('Shift+F10');
   if(!drawer){await act('quick').focus();await page.keyboard.press('Enter')}
   await (drawer?q('.reactionPlus'):act('moreEmoji')).focus();
   await page.keyboard.press('Enter');await q('#emojis').waitFor();
   await page.keyboard.press('Escape');
   assert(await q('#emojis').isHidden());assert.equal(await picked.count(),0);
   assert(await last.evaluate(el=>el===document.activeElement),'Escape should return to the selected message');
   assert.deepEqual(await q('#draft').evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['Keep this draft',5,9])
  }
  await page.keyboard.press('Shift+F10');await q('.reactionPlus').click();
  await q('#draft').focus();
  assert(await q('#emojis').isHidden());assert.equal(await picked.count(),0);
  assert(await q('#draft').evaluate(el=>el===document.activeElement),'An explicit return to the draft keeps focus there');
  await last.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  const rail=q('.reactionRail'),plus=q('.reactionPlus');
  assert.equal(await rail.locator('button').count(),14);
  const x=(await plus.boundingBox()).x;
  assert(await rail.evaluate(e=>{e.scrollTo({left:getComputedStyle(e).direction==='rtl'?-900:900,behavior:'instant'});return Math.abs(e.scrollLeft)>30}));
  assert.equal((await plus.boundingBox()).x,x);
  const pop=q('.reactionFloat'),scroll=async end=>q('#history').evaluate(async(el,end)=>{
   el.scrollTop=end?el.scrollHeight:0;
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  },end);
  const left=await rail.evaluate(e=>e.scrollLeft);
  await scroll(false);assert(await pop.isHidden());assert.equal(await picked.count(),1);
  await scroll(true);assert(await pop.isVisible(),'the held message returned to the viewport');
  assert.equal((await plus.boundingBox()).x,x);
  assert.equal(await rail.evaluate(e=>e.scrollLeft),left,'retain the extra reactions');
  assert(await pop.evaluate(e=>{
   const clip=document.querySelector('#history').getBoundingClientRect();
   const rect=e.getBoundingClientRect(),bubble=document.querySelector('#history .picked .bubble').getBoundingClientRect();
   return rect.top>=clip.top-1&&rect.bottom<=clip.bottom+1&&rect.bottom<=bubble.top
  }));
  await plus.tap();await q('#emojis[data-reaction-drawer]').waitFor();
  await scroll(false);await scroll(true);assert(await pop.isHidden(),'do not reopen above the picker');
  const panel=q('#emojis'),edit=q('.reactionHeading .reactionEdit'),goBack=q('.reactionHeading .reactionBack');
  const openHeight=(await panel.boundingBox()).height;
  const initialDefaults=await saved();
  const drawerRestored=async()=>assert(Math.abs((await panel.boundingBox()).height-openHeight)<1);
  // The keyboard can resize the viewport before the first search character.
  // Check hit targets after it opens, while typing and after clearing.
  const keyboard=inset=>page.evaluate(inset=>{
   // Return the studio preview to the top after focus scrolls the outer page.
   window.scrollTo({top:0,behavior:'instant'});
   const stage=document.querySelector('#stage').getBoundingClientRect();
   const height=stage.bottom-inset*stage.width/390;
   if(inset)Object.defineProperty(visualViewport,'height',{value:height,configurable:true});
   else delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'))
  },inset);
  const checkSearch=async()=>assert(await panel.evaluate(el=>{
   const box=el.getBoundingClientRect(),grid=el.querySelector('#emojiGrid').getBoundingClientRect();
   const hit=button=>{
    const r=button.getBoundingClientRect();
    return r.height>0&&r.top>=box.top&&r.bottom<=Math.min(box.bottom,visualViewport.height)+1&&
     button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
   };
   const first=el.querySelector('#emojiGrid [data-glyph]');
   return hit(el.querySelector('#emojiSearch'))&&[...el.querySelectorAll('#emojiTabs button')].every(hit)&&
    hit(first)&&first.getBoundingClientRect().bottom<=grid.bottom+1
  }),'The keyboard must leave room for the search field, category tabs and a complete reaction row');
  const search=q('#emojiSearch');
  await search.tap();await keyboard(375);await checkSearch();
  await search.fill('😀');await keyboard(440);await checkSearch();
  await search.fill('');await checkSearch();
  await keyboard(0);await drawerRestored();
  assert.equal(await picked.count(),1);assert.equal(await q('#draft').inputValue(),'Keep this draft');
  await q('.reactionHeading button').tap();
  assert(await panel.evaluate(el=>{
   const box=node=>node.getBoundingClientRect(),room=box(document.getElementById('room')),sheet=box(el);
   const header=box(el.querySelector('.reactionHeading')),slots=box(el.querySelector('.reactionSlots'));
   const field=box(el.querySelector('#emojiSearch')),tabs=box(el.querySelector('#emojiTabs'));
   return Math.abs(room.top-sheet.top)<1&&Math.abs(room.bottom-sheet.bottom)<1&&
    header.bottom<=slots.top+1&&slots.bottom<=field.top+1&&field.bottom<tabs.top&&tabs.bottom<=sheet.bottom
  }),'Edit should fill the room with a heading, presets, search and bottom tabs');
  assert.equal(await q('.reactionSlots [aria-pressed=true]').textContent(),'👍');
  await goBack.tap();
  await drawerRestored();
  assert.deepEqual(await saved(),initialDefaults);
  await edit.tap();await q('.reactionSlots button').nth(3).tap();
  await q('#emojiSearch').fill('✨');await q('#emojiGrid [data-glyph="✨"]').tap();
  assert.equal((await saved()).presets[3],'✨');
  await page.keyboard.press('Escape');assert.equal(await q('#emojiSearch').inputValue(),'');
  await page.keyboard.press('Escape');await drawerRestored();
  assert.equal(await q('#draft').inputValue(),'Keep this draft');assert.equal(await picked.count(),1);
  await edit.tap();await edit.tap();await q('.reactionSlots button').nth(3).tap();
  await q('#history .post .waReactions').last().waitFor();
  // A preset edit is not a use, and a removal must not increment the count.
  const react=async i=>{
   await last.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
   await q('.reactionRail button').nth(i).tap();
   await q('.reactionFloat').waitFor({state:'hidden'})
  };
  await react(0);await react(3);await react(1);await react(1);
  assert.deepEqual(await page.evaluate(()=>genieEmoji.frequent().slice(0,3)),['✨','❤️','👍']);
  await page.reload();await q('#draft').waitFor();
  assert.deepEqual(await page.evaluate(()=>genieEmoji.frequent().slice(0,3)),['✨','❤️','👍']);
  assert.deepEqual(errors,[]);
  console.log('Quick reactions',dir,width,'hold, edit, multi-select exit, swap, persistence, reset and own reaction passed')
 }finally{await page.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  await check(browser,'rtl',390,900);
  await check(browser,'ltr',320,690)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
