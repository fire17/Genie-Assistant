// A real packaged picker on a local synthetic thread. No WhatsApp account,
// clipboard, OS keyboard automation or third-party asset server is needed.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright-core');
const catalogue=require('../src/chat/emoji-data.json');
const html=require('../src/chat/build.cjs')();
const names=catalogue.flatMap(row=>[row[1],...row[5]||[]]);
assert.equal(names.length,new Set(names).size);
assert(names.length>=3963&&catalogue.every(row=>row[2]&&row[3]));
assert(!html.includes('EMOJI_FONT')&&!html.includes('EMOJI_CATALOG'));
async function keyboard(page,dir){
 const q=s=>page.locator(s),press=k=>page.keyboard.press(k);
 const forward=dir==='rtl'?'ArrowLeft':'ArrowRight',backward=dir==='rtl'?'ArrowRight':'ArrowLeft';
 const tab=q('#emojiTabs :focus'),grid=q('#emojiGrid [data-glyph]'),focused=q('#emojiGrid :focus');
 await q('#happy').focus();await press('Enter');
 assert.equal(await tab.getAttribute('data-category'),'1');
 await press(forward);assert.equal(await tab.getAttribute('data-category'),'2');
 await press(backward);await press('Tab');
 assert.equal(await q('#emojiGrid [tabindex="0"]').count(),1);
 assert.equal(await focused.textContent(),await grid.first().textContent());
 await press(forward);await press('ArrowDown');
 assert.equal(await focused.textContent(),await grid.nth(9).textContent());
 await press('Tab');await press('Shift+Tab');
 assert.equal(await focused.textContent(),await grid.nth(9).textContent());
 await press('End');assert.equal(await focused.textContent(),await grid.last().textContent());
 await press('Home');assert.equal(await focused.textContent(),await grid.first().textContent());
 await press('Tab');assert(await q('#emojiFavorite').evaluate(el=>el===document.activeElement));
 await press('Tab');
 const search=q('#emojiSearch');
 assert(await search.evaluate(el=>el===document.activeElement));
 await search.fill('👍');
 await search.dispatchEvent('keydown',{key:'Enter',isComposing:true});
 assert(await search.evaluate(el=>el===document.activeElement));
 await press('Enter');assert.equal(await focused.textContent(),'👍');
 await press('Shift+F10');await press(forward);
 assert.equal(await q('#emojiVariants :focus').textContent(),'👍🏻');
 await press('Tab');assert(await q('.emojiStarAction').evaluate(el=>el===document.activeElement));
 await press('Tab');assert.equal(await q('#emojiVariants :focus').textContent(),'👍🏻');
 await press('Escape');assert.equal(await focused.textContent(),'👍');
 await press('Escape');assert.equal(await tab.getAttribute('data-category'),'1');
 await press('Escape');assert(await q('#happy').evaluate(el=>el===document.activeElement));
 assert(await q('#emojis').isHidden());assert.equal(await q('#draft').inputValue(),'')
}
async function check(browser,dir,width,height){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 const errors=[],external=[];
 page.setDefaultTimeout(4800);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  if(route.request().resourceType()==='document')return route.fulfill({contentType:'text/html',body:html});
  external.push(route.request().resourceType());return route.abort()
 });
 const q=s=>page.locator(s);
 const glyph=(g,root='#emojiGrid')=>q(root+' [data-glyph="'+g+'"]');
 const search=value=>q('#emojiSearch').fill(value);
 const shot=async name=>{
  if(!process.env.SHOTS)return;
  await page.screenshot({path:path.join(process.env.SHOTS,'emoji-'+dir+'-'+name+'.png')})
 };
 await page.goto('https://fixture.invalid/?messages=maya');
 await q('#draft').waitFor();
 await page.evaluate(d=>document.querySelector('#stage').dir=d,dir);
 await keyboard(page,dir);
 await q('#happy').tap();
 await q('#emojis').waitFor();await page.evaluate(()=>document.fonts.ready);
 assert.equal(await q('#emojiTabs button').count(),9);
 assert(await page.evaluate(()=>document.fonts.check('28px GenieEmoji','🫶🏽')&&
  [...document.fonts].some(f=>f.family==='GenieEmoji'&&f.status==='loaded')));
 assert(await q('#history .caption').first().evaluate(e=>getComputedStyle(e).fontFamily.includes('GenieEmoji')));
 assert(await q('#emojiGrid').evaluate(e=>e.clientHeight>100&&e.scrollWidth===e.clientWidth&&e.scrollHeight>e.clientHeight));
 assert.deepEqual(await page.evaluate(()=>['❤','1⃣🇮🇱','🫱🏻‍🫲🏾 👨‍👩‍👧‍👦 ❤️‍🔥','😮🙂🙂🙂','י🙂','❤︎'].map(x=>genieEmoji.emojiCount(x))),[1,2,3,0,0,0]);
 assert.deepEqual(await page.evaluate(glyphs=>glyphs.filter(g=>genieEmoji.emojiCount(g)!==1).slice(0,5),names),[]);
 await shot('picker');
 const groups=await page.evaluate(()=>[...document.querySelectorAll('#emojiTabs button')].slice(1).map(b=>{
  b.click();return document.querySelectorAll('#emojiGrid button').length
 }));
 assert.equal(groups.reduce((n,c)=>n+c,0),catalogue.length);
 await search('לב אדום');await glyph('❤️').tap();
 assert.equal(await q('#draft').inputValue(),'❤️');
 await search('family');await glyph('👨‍👩‍👧‍👦').tap();
 assert.equal(await q('#draft').inputValue(),'❤️👨‍👩‍👧‍👦');
 await q('#emojiErase').tap();assert.equal(await q('#draft').inputValue(),'❤️');
 await search('👍');
 const b=await glyph('👍').boundingBox();
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);
 await page.mouse.down();await q('#emojiOptions').waitFor();await page.mouse.up();
 assert.equal(await q('#emojiVariants button').count(),6);
 await shot('variants');await glyph('👍🏽','#emojiVariants').tap();
 assert.equal(await q('#draft').inputValue(),'❤️👍🏽');
 await glyph('👍').dispatchEvent('contextmenu');
 await q('.emojiStarAction').tap();await q('#emojiFavorite').tap();
 assert.equal(await q('#emojiGrid').textContent(),'👍');
 await search('🤝');await glyph('🤝').dispatchEvent('contextmenu');
 assert.equal(await q('#emojiVariants button').count(),26);
 await page.keyboard.press('ArrowDown');
 assert.equal(await q('#emojiVariants :focus').textContent(),await q('#emojiVariants button').nth(3).textContent());
 await page.keyboard.press('ArrowUp');assert.equal(await q('#emojiVariants :focus').textContent(),'🤝');
 await glyph('🫱🏻‍🫲🏾','#emojiVariants').tap();
 assert(await glyph('🤝').evaluate(el=>el===document.activeElement));
 await q('#emojiErase').tap();
 assert.equal(await q('#draft').inputValue(),'❤️👍🏽');
 await q('#happy').tap();await q('#happy').tap();
 assert.equal(await q('#emojiGrid button').first().textContent(),'🫱🏻‍🫲🏾');
 await search('thumbs up');assert(await glyph('👍🏽').isVisible());
 const stale=await glyph('👍🏽').elementHandle();
 await page.evaluate(()=>{window.picks=[];genieEmoji.open(value=>picks.push(value))});
 await stale.evaluate(b=>b.click());await stale.dispose();
 assert.deepEqual(await page.evaluate(()=>picks),[],'detached draft controls must not send a reaction');
 assert(!await q('#draft').evaluate(el=>el===document.activeElement));
 await search('ישראל');await glyph('🇮🇱').tap();
 assert.deepEqual(await page.evaluate(()=>picks),['🇮🇱']);
 assert(await q('#emojis').isHidden());
 await page.evaluate(()=>genieEmoji.open(value=>picks.push(value)));
 await q('#emojiErase').tap();
 assert.deepEqual(await page.evaluate(()=>picks),['🇮🇱',null]);
 assert.equal(await q('#draft').inputValue(),'❤️👍🏽');
 await q('#draft').fill('A old B');await q('#draft').evaluate(e=>e.setSelectionRange(2,5));
 await q('#happy').tap();await search('😀');await glyph('😀').tap();
 assert.equal(await q('#draft').inputValue(),'A 😀 B');
 await page.keyboard.press('Escape');await page.keyboard.press('Escape');
 assert(await q('#emojis').isHidden());
 // A short frequent row is followed by a heading, not eight more glyphs.
 await page.evaluate(()=>genieEmoji.open(value=>picks.push(value),false,true));
 await page.keyboard.press('Tab');await page.keyboard.press('ArrowDown');
 assert(await q('#emojiGrid :focus').evaluate(el=>el.previousElementSibling.classList.contains('reactionGroup')));
 await page.keyboard.press('ArrowUp');
 assert(await q('#emojiGrid :focus').evaluate(el=>el.previousElementSibling===el.parentElement.firstChild));
 await page.keyboard.press('Escape');assert.deepEqual(await page.evaluate(()=>picks),['🇮🇱',null,null]);
 assert.equal(await q('#draft').inputValue(),'A 😀 B');
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await page.close();
 console.log('Emoji',dir,width,height,names.length,'glyphs, search, variants, favorites, recents, reactions, cancel and draft selection passed')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  await check(browser,'rtl',390,900);
  await check(browser,'ltr',360,760)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

