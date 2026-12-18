// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-receipts-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),out={id:'1',kind:'audio',mine:true,text:'',seconds:5,at};
   const first={jid:'test@example',name:'אור',...out};
   window.statusCode=2;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw),receipt={status:statusCode};
    if(statusCode>2)receipt.deliveredAt=at+1500;
    if(statusCode>3)receipt.readAt=at+2500;
    if(statusCode>4)receipt.playedAt=at+3100;
    const v=r.op==='state'?{phase:'online',linked:true,rev:statusCode}:
     r.op==='list'?{chats:[{...first,receipt}]}:
     r.op==='thread'?{messages:[{...out,receipt},
      {...out,id:'2',mine:false,incomingPlayed:statusCode===5,at:at-1500},
      {...out,id:'3',mine:false,fileAudio:true,at:at-2500},
      ...['group','reacted','both','long','break'].map((key,i)=>({
       id:key,kind:'text',text:i===3?'A longer message that cannot fit inside a single chat line.':i===4?'Line 1\nLine 2':'עוד פעם',mine:false,
       sender:i===0||i===2?'Sample group member':'',at:at-3500-i*1000,
       reactions:i===1||i===2?[{emoji:'❤️',count:1}]:[]
      }))]}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const check=status=>p.locator('#history .waReceipt[data-status="'+status+'"]').waitFor();
  await p.locator('#chatRows .waReceipt[data-status="2"]').click();
  await check(2);
  assert.equal(await p.locator('#history .waReceipt').count(),1);
  // A sender heading and a reaction badge belong on separate lines.
  // Neither forces the time below a short text.
  for(const dir of ['ltr','rtl']){
   const result=await p.evaluate(dir=>{
    document.querySelector('#stage').dir=dir;
    return ['group','reacted','both','long','break'].map(id=>{
     const bubble=document.querySelector('[data-wa-id="'+id+'"] .bubble');
     const box=q=>bubble.querySelector(q)?.getBoundingClientRect();
     const text=box('.caption'),time=box('.stamp'),sender=box('.waSender'),reaction=box('.waReactions');
     const inline=time.top<text.bottom&&(dir==='rtl'?time.right<=text.left:time.left>=text.right);
     return (!sender||sender.bottom<=text.top+1)&&(!reaction||reaction.top>=Math.max(text.bottom,time.bottom)-1)&&
      (id==='long'||id==='break'?time.top>=text.bottom-1:inline)&&bubble.scrollWidth<=bubble.clientWidth+1
    })
   },dir);
   assert.deepEqual(result,[true,true,true,true,true],dir+' stamp layout for groups, reactions and long messages')
  }
  const mic=p.locator('#history .waPlayedMic'),tick=p.locator('#history .waReceipt');
  const color=el=>el.evaluate(n=>getComputedStyle(n).color);
  assert.equal(await mic.count(),2);
  const initial=await color(tick),single=await tick.innerHTML();
  for(const status of [3,4,5]){
   await p.evaluate(n=>{window.statusCode=n;document.dispatchEvent(new Event('visibilitychange'))},status);
   await check(status);
   assert.notEqual(await tick.innerHTML(),single);
   assert.equal((await color(tick))===initial,status===3);
   assert.equal(await p.locator('#history .waPlayedMic[data-played=true]').count(),status===5?2:0)
  }
  const own=p.locator('[data-wa-id="1"] .waPlayedMic');
  assert.equal(await color(own),await color(tick));
  const [red,,blue]=(await color(own)).match(/\d+/g).map(Number);
  assert(blue>red);
  // A render update or replay reuses the badge and leaves the player intact.
  await own.evaluate(m=>window.waReceipts.voice({wa:true,kind:'audio',mine:true,receipt:{status:5}},m.parentElement));
  assert.equal(await mic.count(),2);
  assert.equal(await p.locator('[data-wa-id="3"] .waPlayedMic').count(),0);
  await p.locator('[data-wa-id="1"] .bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await p.locator('#pickBar [data-act=more]').click();
  await p.locator('[data-act="info"]').click();
  const text=await p.locator('.waTimeline').innerText();
  assert(text.includes('נמסרה')&&text.includes('נקראה')&&text.includes('הושמעה')&&!text.includes('אין אישור'));
  assert.deepEqual(errors,[]);
  console.log('Linked receipt updates in the list, visible thread and message details passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
