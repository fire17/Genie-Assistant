// Test browser identification, isolation, layout and manual copy fallback
// without visiting a live site or granting permissions to any origin.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright-core');
const read = p => fs.readFileSync(path.join(__dirname, '..', p));
let fonts = read('src/chat/phone.css').toString().split('\n').slice(0, 2).join('\n');
for(const k of ['hebrew', 'latin']) fonts = fonts.replace('HEEBO_'+k, read('src/heebo/files/heebo-'+k+'-wght-normal.woff2').toString('base64'));
const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>${fonts}body{overflow:hidden;display:grid}button,h1{display:flex}
${read('src/iphone/install.css')}</style>
<body><main><button>App</button></main><script>${read('src/iphone/install.js')}</script></body></html>`;
const origin = 'https://fixture.invalid/iphone/';
const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const icon = fs.existsSync(path.join(__dirname, '../docs/iphone/icon-192.png')) ? read('docs/iphone/icon-192.png') : read('docs/composer/192.png');
async function test(browser, config) {
  const {locale='en-US',width=390,height=680,ua=safari,embedded=false,expected=true,standalone=false,mode=false,ipad=false,copyError=false,storageError=false} = config;
  const p = await browser.newPage({locale,userAgent:ua,viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const errors = [], requests = [];
  p.setDefaultTimeout(3000);
  p.on('pageerror', e => errors.push(e.message));
  await p.route('**/*', r => {
    if (r.request().url()===origin+'icon-192.png') return r.fulfill({contentType:'image/png',body:icon});
    if (r.request().resourceType()==='document') return r.fulfill({contentType:'text/html',body:html});
    requests.push(r.request().url());
    return r.abort();
  });
  await p.addInitScript(({standalone,mode,ipad,copyError,storageError})=>{
    if(storageError) Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}});
    Object.defineProperty(navigator,'standalone',{value:standalone});
    if(mode) window.matchMedia = q => ({matches:q==='(display-mode: standalone)'});
    if(ipad) {
      Object.defineProperty(navigator,'platform',{value:'MacIntel'});
      Object.defineProperty(navigator,'maxTouchPoints',{value:5});
    }
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{
      if(copyError)throw Error('denied');
      window.copied = value;
    }}});
  },{standalone,mode,ipad,copyError,storageError});
  await p.goto(origin+'?sensitive=omit#strip');
  assert.equal(await p.locator('#genie-install').count(),0);
  assert.equal(await p.evaluate(()=>genieInstall.shouldShow()),expected);
  await p.evaluate(()=>{genieInstall.show();genieInstall.show()});
  assert.equal(await p.locator('#genie-install').count(),Number(expected));
  assert.equal(await p.locator('main').isVisible(),!expected);
  assert.equal(await p.locator('main').evaluate(n=>n.inert),expected);
  if(expected) {
    await p.evaluate(()=>document.fonts.ready);
    const root = p.locator('#genie-install');
    async function fits() {
      const [scroll,visible] = await root.evaluate(n=>[n.scrollWidth,n.clientWidth]);
      assert(scroll<=visible+1,`${config.name} overflow ${scroll} > ${visible}`);
    }
    const rtl = locale==='he-IL';
    assert.equal(await root.getAttribute('dir'),rtl?'rtl':'ltr');
    assert.equal(await p.locator('li').count(),3);
    for(const phrase of rtl?['שיתוף','גללו','הוספה למסך הבית','פתיחה ביישום רשת','הוסף','ממסך הבית']:['Share','Scroll down','Add to Home Screen','Open as Web App','Tap Add','from your Home Screen'])
      assert((await root.innerText()).includes(phrase),phrase);
    await fits();
    const copy = p.locator('.gi-copy');
    assert.equal(await copy.isVisible(),embedded);
    const hero=await root.locator('.gi-hero').innerText();
    if(config.direct) {
      assert(hero.includes(config.direct));
      assert(!hero.includes('Safari'));
      assert.match(await root.locator('li').first().innerText(),/address bar|שורת הכתובת/);
    }
    if(embedded)assert.match(hero,/Safari/);
    if(config.name==='compact') {
      const launch=await root.locator('.gi-launch').boundingBox();
      assert(launch.y+launch.height<=height,'Compact phones should show where to launch after installing');
    }
    assert.equal(await p.evaluate(()=>window.copied),undefined);
    if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,config.name+'.png')});
    await p.locator('summary').tap();
    await fits();
    assert(await root.locator('details[open]').isVisible());
    if(config.direct)assert.match(await root.locator('details').innerText(),/Safari/);
    await copy.tap();
    if(copyError){
      assert.equal(await root.locator('input').inputValue(),origin);
      assert(await root.locator('input').isVisible());
    } else assert.equal(await p.evaluate(()=>window.copied),origin);
    await root.evaluate(el=>el.style.fontSize='30px');
    await fits();
    await root.evaluate(el=>el.style.removeProperty('font-size'));
    await p.locator('.gi-language').tap();
    assert.equal(await root.getAttribute('dir'),rtl?'ltr':'rtl');
    await fits();
    await p.reload();
    await p.evaluate(()=>genieInstall.show());
    assert.equal(await root.getAttribute('dir'), (rtl === storageError) ? 'rtl' : 'ltr');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  await p.close();
}
(async()=>{
  const browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({channel:'chrome'});
  try {
    for (const c of [
      {name:'safari'},
      {name:'hebrew',locale:'he-IL',height:844},
      {name:'compact',width:320,height:480},
      {name:'compact-he',locale:'he-IL',width:320,height:480},
      {name:'compact-wide',width:568,height:320},
      {name:'landscape',width:810,height:375},
      {name:'landscape-he',locale:'he-IL',width:667,height:320},
      {name:'webview',ua:safari.split('Version')[0],embedded:true,copyError:true,storageError:true},
      {name:'embedded-he',ua:safari+' [FBAN/Messenger]',locale:'he-IL',embedded:true},
      {name:'chrome',ua:safari.replace('Version/18','CriOS/131'),direct:'Chrome'},
      {name:'firefox-he',ua:safari.replace('Version/18','FxiOS/130').replace('18_0','16_4'),direct:'Firefox',locale:'he-IL'},
      {name:'old-chrome',ua:safari.replace('Version/18','CriOS/131').replace('18_0','16_3'),embedded:true},
      {name:'in-app-chrome',ua:safari.replace('Version/18','CriOS/131')+' [WhatsApp]',embedded:true},
      {name:'ipad',ua:'Macintosh; Version/18.0 Safari/604',ipad:true,width:820,height:1024},
      {name:'installed',standalone:true,expected:false},
      {name:'display-mode',mode:true,expected:false},
      {name:'android',ua:'Android Chrome Mobile Safari',expected:false},
      {name:'desktop',ua:'Macintosh; Version/18.0 Safari/604',expected:false}
    ]) await test(browser,c);
    console.log('iPhone install gate, Safari and in-app guidance, language switch, copy fallback, rotation and standalone detection passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
