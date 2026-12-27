// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-alerts-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   let enabled=false;
   const at=Date.now(),chat={jid:'test@example',name:'אור',at,text:'צילום'},second={jid:'other@example',name:'בר',at,text:'קפה'};
   window.operations=[];window.receipts=[];window.rev=1;window.taps=0;
   // Only an explicit fixture tap issues a one-use destination, just like
   // the native foreground bridge. Revisions alone carry no navigation.
   function takeAlert(){
    if(!window.alertTap)return;
    const row=window.alertTap==='same'?chat:second;
    window.alertTap=null;window.taps++;return row
   }
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
    const ctx=new AudioContext(),out=ctx.createMediaStreamDestination();
    const tone=ctx.createOscillator();tone.connect(out);tone.start();await ctx.resume();
    window.track=out.stream.getAudioTracks()[0];return out.stream
   }});
   window.GenieWhatsApp={notificationOptions:en=>window.openedAlertOptions=en,alertsEnabled:()=>enabled,alertFocus:jid=>window.focused=jid,request(id,raw){
    const r=JSON.parse(raw);operations.push(r.op);
    if(r.op==='alertSettings')enabled=!enabled;
    if(r.op==='readThrough')receipts.push([r.jid,r.id]);
    const v=r.op==='state'?{phase:'online',linked:true,rev,alertChat:takeAlert()}:
     r.op==='list'?{chats:[{...chat,unread:rev-1}]}:
     r.op==='thread'?{messages:r.jid===second.jid?[{id:'other',kind:'text',text:second.text,at}]:
      Array.from({length:64+rev},(_,i)=>({id:String(i+1),kind:'text',text:'Note '+i,at:at+i*1000})).reverse()}:
     r.op==='readThrough'?{ok:true,unread:0}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().waitFor();
  const key=p.locator('#inboxMore');
  const change=p.locator('#menu button').filter({hasText:'התראות ברקע'});
  await key.click();
  assert.equal(await change.innerText(),'הפעלת התראות ברקע');
  await p.locator('#menu button').filter({hasText:'סגנון וצלילי התראות'}).click();
  assert.equal(await p.evaluate(()=>window.openedAlertOptions),false);
  await p.evaluate(()=>delete window.openedAlertOptions);
  await key.click();assert.equal(await change.innerText(),'הפעלת התראות ברקע');
  await change.click();await p.waitForTimeout(80);
  await key.click();assert.equal(await change.innerText(),'כיבוי התראות ברקע');
  await p.locator('#menu button').filter({hasText:'סגנון וצלילי התראות'}).click();
  assert.equal(await p.evaluate(()=>window.openedAlertOptions),false);
  await key.click();assert.equal(await change.innerText(),'כיבוי התראות ברקע');
  // Dismiss beside the menu even when actions are added or wrap in Hebrew.
  const panel=await p.locator('#menu').boundingBox(),veil=await p.locator('#veil').boundingBox();
  const x=panel.x-veil.x>veil.width/2?12:veil.width-12;
  await p.locator('#veil').click({position:{x,y:veil.height/2}});
  await p.locator('#menu').waitFor({state:'hidden'});
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#history [data-wa-id="1"]').waitFor();
  const history=p.locator('#history'),draft=p.locator('#draft'),anchor=p.locator('[data-wa-id="37"] .bubble');
  const receipt=id=>p.waitForFunction(id=>receipts.some(([,key])=>key===id),id);
  const tap=async destination=>{
   const n=await p.evaluate(destination=>{
    window.alertTap=destination;
    document.dispatchEvent(new Event('visibilitychange'));return taps
   },destination);
   await p.waitForFunction(n=>taps>n,n);
   await p.waitForTimeout(220)
  };
  await receipt('65');
  // This is an oscillator. Alert taps during capture must not end a recording.
  await p.locator('#record').press('Enter');await p.waitForSelector('#sendNote:enabled');
  await tap('other');
  assert(await p.evaluate(()=>track.readyState==='live'));
  await p.tap('#trashNote');await p.waitForFunction(()=>track.readyState==='ended'&&document.querySelector('#voiceNote').hidden);
  await draft.fill('טיוטה');
  await anchor.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await p.locator('#jumpLatest').waitFor();
  const y=(await anchor.boundingBox()).y;
  const unchanged=async()=>{
   assert(Math.abs((await anchor.boundingBox()).y-y)<2);
   assert.equal(await draft.inputValue(),'טיוטה');
   assert(!await p.evaluate(()=>receipts.some(([,key])=>key==='66')))
  };
  // Ordinary arrival while reading history must neither jump nor acknowledge.
  await p.evaluate(()=>{rev++;document.dispatchEvent(new Event('visibilitychange'))});
  await p.locator('[data-wa-id="66"]').waitFor();await p.waitForTimeout(220);await unchanged();
  await anchor.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await p.locator('#pickBar').waitFor();await tap('same');await unchanged();
  assert(await p.locator('#pickBar').isVisible());
  await p.evaluate(()=>deviceBack());await p.locator('#pickBar').waitFor({state:'hidden'});
  await tap('same');await receipt('66');
  assert(await history.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<2));
  assert.equal(await draft.inputValue(),'טיוטה');
  // The transient notice covers the last row, not the whole room. Recheck
  // its visibility on dismissal without issuing a read behind the notice.
  const received=()=>p.evaluate(()=>receipts.length);
  const previous=await received();
  await p.evaluate(()=>{
   const n=document.querySelector('#notice');n.textContent='Finish the current action before opening the notification.';n.hidden=false;
   rev++;document.dispatchEvent(new Event('visibilitychange'))
  });
  const last=p.locator('[data-wa-id="67"]');await last.waitFor();await p.waitForTimeout(220);
  assert(await last.evaluate(row=>{
   const box=row.getBoundingClientRect();
   return document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)?.id==='notice'
  }));
  assert.equal(await received(),previous);
  await p.evaluate(()=>{document.querySelector('#notice').hidden=true});
  await receipt('67');
  await p.evaluate(()=>{
   const n=document.querySelector('#notice');n.hidden=false;n.hidden=true
  });
  await p.waitForTimeout(240);
  assert.equal(await received(),previous+1);
  assert.equal((await p.evaluate(()=>operations)).filter(op=>op==='alertSettings').length,1);
  await p.evaluate(()=>deviceBack());
  await p.locator('#inbox:not([inert])').waitFor();
  await p.locator('#chatRows .contact').first().tap();
  await p.waitForFunction(()=>document.querySelector('#draft').value==='טיוטה');
  await tap('other');
  await p.waitForFunction(()=>window.focused==='other@example');
  assert((await p.locator('#history').innerText()).includes('קפה'));
  assert.equal(await p.locator('#draft').inputValue(),'');
  assert(!await p.evaluate(()=>operations.some(op=>op==='send'||op.startsWith('upload'))));
  assert.deepEqual(errors,[]);
  await require("./test-source-alerts.cjs")(browser,file);
  console.log('Opt-in, deliberate same-room and new-room taps, ambient arrivals, recording, selection, Back and draft safety passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
