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
     r.op==='reactionPeople'?{people:[{mine:true,emoji:'❤',at},{label:'מאיה',emoji:'❤️',at},{label:'יואל',emoji:'🫶🏽',at}]}:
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
  assert.deepEqual(errors,[]);
  console.log('Reaction details, grouped variants, read-only filter, cancellation and removal passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
