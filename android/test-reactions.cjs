// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-reactions-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),out={id:'1',kind:'text',mine:true,text:'בדיקה',at,ownReaction:'❤',reactions:[{emoji:'❤️',count:1},{emoji:'❤',count:1},{emoji:'🫶🏽',count:1}]};
   const first={jid:'test@g.us',name:'צוות',group:true,...out};
   window.ops=[];window.choice='cancelled';
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const v=r.op==='state'?{phase:'online',linked:true,rev:1}:
     r.op==='list'?{chats:[first]}:
     r.op==='thread'?{messages:[out]}:
     r.op==='reactionPeople'?{people:window.crowd||[{mine:true,emoji:'❤',at},{label:'מאיה',emoji:'❤️',at},{label:'יואל',emoji:'🫶🏽',at}]}:
     r.op==='react'&&choice?{error:choice}:{};
    if(!choice&&r.op==='react'){out.ownReaction='';out.reactions.splice(1,1)}
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const q=s=>p.locator(s);
  await q('#chatRows').getByText('צוות').first().click();
  await q('#history .waReactions').waitFor();
  assert.equal(await q('.waReactions .myReaction').textContent(),'❤️2');
  await q('.waReactions').tap();
  await q('.reactionFilter [data-choice="❤️"]').waitFor();
  assert(await q('.reactionFilter').evaluate(el=>el.scrollWidth===el.clientWidth));
  if(process.env.SHOTS)await p.waitForTimeout(300);
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'reactions.png')});
  assert.equal(await q('.reactionPerson').count(),3);
  assert.equal(await q('.reactionSearch').count(),0);
  await q('.reactionFilter [data-choice="❤️"]').click();
  assert.equal(await q('.reactionPerson').count(),2);
  assert.equal(await p.evaluate(()=>ops.some(r=>r.op==='react')),false);
  await q('[data-act=removeReaction]').tap();
  await p.waitForFunction(()=>ops.some(r=>r.op==='react'&&r.text===''));
  await q('.myReaction').waitFor();await q('.waReactions').tap();
  await p.evaluate(()=>{window.choice=''});await q('[data-act=removeReaction]').tap();
  await q('.myReaction').waitFor({state:'detached'});
  assert.equal(await q('.waReactions > span').count(),2);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='react').length),2);
  await p.evaluate(()=>{
   window.crowd=Array.from({length:510},(_,i)=>({label:'Member '+i,emoji:i%2?'❤':'❤️',at:Date.now()}));
   crowd.push({label:'יָעֵל',emoji:'❤'},{label:'Álex',emoji:'🫶🏽'});
   document.querySelector('#stage').dir='rtl'
  });
  const search=q('.reactionSearch input'),roster=q('.reactionRoster'),count=q('.reactionSearch [role=status]');
  await q('.waReactions').tap();await search.waitFor();
  assert.equal(await search.getAttribute('aria-label'),'חיפוש לפי שם');
  assert.equal(await count.textContent(),'512 / 512');
  assert.equal(await q('.reactionPerson').count(),24);
  await roster.evaluate(el=>el.scrollTop=el.scrollHeight);
  await p.waitForFunction(()=>document.querySelectorAll('.reactionPerson').length===48);
  await search.fill('יעל');
  assert.equal(await count.textContent(),'1 / 512');
  assert.equal(await q('.reactionPerson div bdi').textContent(),'יָעֵל');
  assert.equal(await roster.evaluate(el=>el.scrollTop),0);
  await q('.reactionFilter [data-choice="❤️"]').click();
  await search.fill(' ALEX ');
  assert.equal(await count.textContent(),'0 / 512');
  assert.equal(await roster.textContent(),'לא נמצאו תוצאות');
  await q('.reactionFilter [data-choice="🫶🏽"]').click();
  assert.equal(await q('.reactionPerson div bdi').textContent(),'Álex');
  assert.equal(await q('[data-act=removeReaction]').count(),0);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='reactionPeople').length),3);
  await p.keyboard.press('Escape');await search.waitFor({state:'detached'});
  await q('#stage').evaluate(el=>el.dir='ltr');
  await q('.waReactions').tap();await search.waitFor();
  assert.equal(await search.getAttribute('aria-label'),'Search by name');
  assert.equal(await search.inputValue(),'');
  assert.equal(await count.textContent(),'512 / 512');
  await p.evaluate(()=>deviceInsets(390,900,32,24,380));
  await search.fill('member 509');
  assert.equal(await q('.reactionPerson div bdi').textContent(),'Member 509');
  assert(await q('.reactionList').evaluate(el=>el.clientWidth===el.scrollWidth&&el.clientHeight===el.scrollHeight));
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='reactionPeople').length),4);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='react').length),2);
  assert.deepEqual(errors,[]);
  console.log('Reaction details, local name and emoji filters, incremental rendering, cancellation and removal passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
