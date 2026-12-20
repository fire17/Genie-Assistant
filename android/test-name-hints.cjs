// Synthetic chat identities only. Hint selection always requires another tap to open.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
async function run(browser,file,dir){
 const p=await browser.newPage({viewport:{width:dir==='rtl'?320:390,height:730},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3800);
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({path:file,contentType:'text/html'}):r.abort());
 await p.addInitScript(dir=>{
  localStorage.setItem('genie.ui.direction',JSON.stringify(dir));
  localStorage.setItem('genie.inbox',JSON.stringify('people'));
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
  const names=['Martin North','Martina East','Márquez','שלום','נוֹעָה כהן','Hidden','Person 7777','Rosefield',
   'תמר לוי','רותם סמית','רות כהן','רוּת שקמה','רוּת נחום',
   'רַשׁ״י ברק','יעל בן־דָּוִד','Jo O‘Brien','Alice Van-Dyke'];
  const chats=names.map((name,i)=>({name,jid:(100+i)+'@s.whatsapp.net',at:Date.now()-i,text:'Preview',unread:1,archived:name==='Hidden'}));
  window.requests=[];window.GenieWhatsApp={request(id,raw){
   const r=JSON.parse(raw);requests.push(r);let v={};
   if(r.op==='state')v={phase:'online',linked:true,rev:1};
   if(r.op==='list')v={chats:chats.filter(t=>!r.text||t.name.toLowerCase().includes(r.text.toLowerCase()))};
   if(r.op==='addressBook')v={contacts:[{jid:'123@lid',name:'Barbara'}]};
   setTimeout(()=>waReply(id,JSON.stringify(v)),5)
  }}
 },dir);
 await p.goto('https://appassets.androidplatform.net/index.html');
 await p.evaluate(()=>deviceInsets(innerWidth,730,32,24,0));
 const search=p.locator('#searchBox'),rows=p.locator('#chatRows'),hints=rows.locator('.nameHints'),names=hints.locator('button');
 await rows.getByText('Martin North',{exact:true}).waitFor();
 const query=async q=>{
  await search.fill(q);
  await p.waitForFunction(q=>waChat.query===q,q);
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
 };
 await query('Martni');
 const labels=names.locator('bdi'),reason=names.first().locator('small');
 assert.deepEqual(await labels.allTextContents(),['Martin North']);
 assert.equal(await reason.textContent(),dir==='rtl'?'כתיב דומה':'Similar spelling');
 assert.equal(await hints.getAttribute('aria-label'),dir==='rtl'?'אולי התכוונת ל…':'Did you mean…');
 assert((await names.first().boundingBox()).height>=44);
 if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'search-'+dir+'.png')});
 await search.press('Enter');
 assert.equal(await p.locator('#glass.thread').count(),0);
 await names.first().tap();
 assert.equal(await search.inputValue(),'Martin North');
 await rows.getByText('Martin North',{exact:true}).waitFor();
 assert.equal(await names.count(),0);
 for(const [q,expected] of [['Marin','Martin North'],['Marttin','Martin North'],['Marqin','Martin North'],
  ['Mártín','Martin North'],['Ma\u0301rti\u0301n','Martin North'],['marquez','Márquez'],['marq','Márquez'],
  ['akuo','שלום'],['aku','שלום'],['נועה','נוֹעָה כהן'],[',nr','תמר לוי'],['צשראןמ','Martin North']]){
  await query(q);assert.equal(await labels.first().textContent(),expected,q)
 }
 for(const [q,expected] of [['רש"י','רַשׁ״י ברק'],['רש״י','רַשׁ״י ברק'],['רשי','רַשׁ״י ברק'],
  ['בן דוד','יעל בן־דָּוִד'],['בן־דוד','יעל בן־דָּוִד'],['בן-דוד','יעל בן־דָּוִד'],
  ["O'Brien",'Jo O‘Brien'],['“O’Brien”','Jo O‘Brien'],['Van‑Dyke','Alice Van-Dyke']]){
  await query(q);assert.deepEqual(await labels.allTextContents(),[expected],q);
  assert.equal(await reason.textContent(),dir==='rtl'?'אותן אותיות':'Matching letters')
 }
 await query('van dy');assert.deepEqual(await labels.allTextContents(),['Alice Van-Dyke']);
 assert.equal(await reason.textContent(),dir==='rtl'?'תחילת שם':'Name prefix');
 await names.first().tap();assert.equal(await search.inputValue(),'Alice Van-Dyke');
 await rows.getByText('Alice Van-Dyke',{exact:true}).waitFor();
 // The earlier prefix רותם must yield to three complete alternate-layout matches.
 await query('ru,');
 assert.deepEqual(await labels.allTextContents(),['רות כהן','רוּת שקמה','רוּת נחום']);
 assert.equal(await reason.textContent(),dir==='rtl'?'שפת מקלדת אחרת':'Other keyboard');
 assert(await names.evaluateAll(items=>items.every(el=>{
  const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.height>=44
 })));
 assert.equal(await rows.locator('.contact').count(),0);
 await p.locator('#inboxMore').tap();
 await p.locator('#menu').getByText(dir==='rtl'?'סימון השיחות המוצגות כנקראו':'Mark listed chats as read',{exact:true}).tap();
 assert.equal(await search.inputValue(),'ru,');
 for(const q of ['M','1111','Hiddden','Persno 7777','Rose','zzzzz','Preveiw','...','https://marq','ר״ש','an dy','“1111”']){
  await query(q);assert.equal(await hints.count(),0,q)
 }
 await query('');await p.locator('[data-filter=unread]').tap();
 await query('Martni');assert.equal(await hints.count(),0);
 await query('');await p.locator('[data-filter=all]').tap();
 await p.locator('#compose').tap();
 await query('Barbra');assert.equal(await labels.first().textContent(),'Barbara');
 await names.first().tap();await rows.getByText('Barbara',{exact:true}).waitFor();
 await search.fill('Marqq');await search.fill('Rosefield');
 await rows.getByText('Rosefield',{exact:true}).waitFor();
 assert.equal(await hints.count(),0);
 const sent=await p.evaluate(()=>requests.map(r=>r.op).filter(op=>['thread','send','seen','sendReadReceipt','startContact','readThrough'].includes(op)));
 assert.deepEqual(sent,[]);assert.deepEqual(errors,[]);
 console.log(dir,'local hints, exact matches, contact choice, hidden names and read boundaries passed');await p.close()
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-search-'));let browser;
 try{
  const file=path.join(tmp,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file]);
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl'])await run(browser,file,dir)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
