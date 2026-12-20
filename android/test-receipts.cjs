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
   const at=new Date().setHours(12,0,0,0),out={id:'1',kind:'audio',mine:true,text:'',seconds:5,at};
   const quote={reply:'A quick question',replyId:'group',replyAuthor:'Sample member',sender:'Dana'};
   const first={jid:'100-200@g.us',group:true,name:'אור',...out};
   window.portraits=[];
   const sample=document.createElement('canvas');sample.width=sample.height=32;
   const photo=sample.toDataURL('image/jpeg').split(',')[1];
   window.statusCode=2;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw),receipt={status:statusCode};
    if(statusCode>2)receipt.deliveredAt=at+1500;
    if(statusCode>3)receipt.readAt=at+2500;
    if(statusCode>4)receipt.playedAt=at+3100;
    if(r.op==='avatar')portraits.push(r.jid);
    const v=r.op==='avatar'?{mime:'image/jpeg',bytes:photo,ttl:120}:
     r.op==='state'?{phase:'online',linked:true,rev:statusCode}:
     r.op==='list'?{chats:[{...first,receipt}]}:
     r.op==='thread'?{messages:[{...out,receipt,reactions:[{emoji:'👂',count:1}]},
      {...out,...quote,id:'2',mine:false,incomingPlayed:statusCode===5,at:at-1500},
      {...out,id:'3',mine:false,fileAudio:true,at:at-2500},
      ...['All good?','A second question\nwith a short end','שאלה אחת\nעוד משהו','Second line\nעוד משהו','שורה שניה\nLast line'].map((text,i)=>({
       id:'sent'+i,kind:'text',text,mine:true,receipt,at:at-3000-i*100,reactions:[{emoji:'📩',count:1}]
      })),
      ...['group','reacted','both','long','break'].map((key,i)=>({
       id:key,kind:'text',text:i===3?'A longer message that cannot fit inside a single chat line.':i===4?'Line 1\nLine 2':'עוד פעם',mine:false,
       sender:i===0||i===2?'Sample group member':'',at:at-3500-i*1000,
       reactions:i===1||i===2?[{emoji:'❤️',count:1}]:[]
      })),
      {...quote,id:'reply',kind:'text',text:'Yes',mine:false,at:at-9000},
      {...quote,id:'hebrew',kind:'text',text:'כן',mine:false,at:at-10000},
      {id:'busy',kind:'text',text:'ok',mine:false,edited:true,at:at-86400000,
       reactions:[{emoji:'☀️',count:124},{emoji:'🎂',count:114},{emoji:'💖',count:126}]}]}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const check=status=>p.locator('#history .waPlayer .waReceipt[data-status="'+status+'"]').waitFor();
  await p.locator('#chatRows .waReceipt[data-status="2"]').click();
  await check(2);
  assert.equal(await p.locator('#history .waReceipt').count(),6);
  await p.locator('[data-wa-id="1"] .waPlayer .face img').waitFor();
  await p.locator('[data-wa-id="2"] .waPlayer .face img').waitFor();
  assert(await p.evaluate(()=>portraits.includes('self')&&portraits.includes('voice:100-200@g.us:2')));
  // A sender heading and a reaction badge belong on separate lines.
  // Neither forces the time below a short text.
  for(const dir of ['ltr','rtl']){
   const result=await p.evaluate(dir=>{
    document.querySelector('#stage').dir=dir;
    return ['group','reacted','both','long','break','sent0','sent1','sent2','sent3','sent4','1'].map(id=>{
     const bubble=document.querySelector('[data-wa-id="'+id+'"] .bubble');
     const box=q=>bubble.querySelector(q)?.getBoundingClientRect();
     const outer=bubble.getBoundingClientRect(),time=box('.stamp'),sender=box('.waSender'),reaction=box('.waReactions');
     const mine=bubble.parentElement.classList.contains('mine');
     if(reaction){
      const end=mine===(dir==='ltr')?outer.right-reaction.right:reaction.left-outer.left;
      if(end<5||end>11||reaction.top<time.bottom-1||reaction.bottom<outer.bottom+18||
         reaction.bottom>bubble.parentElement.getBoundingClientRect().bottom+1)return id+' badge'
     }
     if(id==='1'){
      const portrait=box('.face'),mic=box('.waPlayedMic'),play=box('.waDownload'),wave=box('.waTrack'),elapsed=box('.waListenTime');
      const order=[portrait.x,play.x,wave.x];if(dir==='rtl')order.reverse();
      if(outer.height>70||portrait.width<48||mic.bottom<portrait.bottom||mic.top>=portrait.bottom||
        !(order[0]<order[1]&&order[1]<order[2])||wave.width<150||Math.abs(elapsed.top-time.top)>3||
        bubble.querySelector('.waListenTime').textContent!=='0:05')return id+' voice';
      return true
     }
     const range=new Range();range.selectNodeContents(bubble.querySelector('.caption'));
     const lines=[...range.getClientRects()].filter(r=>r.width>0),last=lines.at(-1);
     const sameLine=time.top<last.bottom;
     const mustFit=!['long','break','sent1','sent2','sent3','sent4'].includes(id)||id==='sent1'&&dir==='ltr'||id==='sent2'&&dir==='rtl';
     if(mustFit&&!sameLine||sender&&sender.bottom>lines[0].top+4||bubble.scrollWidth>bubble.clientWidth+1)return id+' format';
     if(lines.some(r=>r.bottom>time.top+3&&r.right>time.left&&r.left<time.right))return id+' overlap';
     return true
    })
   },dir);
   assert.deepEqual(result,Array(11).fill(true),dir+' stamp layout for groups, reactions, voice and long messages')
  }
  // Switch direction after rendering. Keep the same audio controls and
  // labels on a small screen, including quoted replies and busy reactions.
  await p.setViewportSize({width:320,height:740});
  await p.evaluate(()=>{deviceInsets(320,740,32,24,0);window.player=document.querySelector('[data-wa-id="2"] .waPlayer')});
  for(const dir of ['ltr','rtl']){
   await p.evaluate(d=>document.querySelector('#stage').dir=d,dir);
   const result=await p.evaluate(()=>{
    const row=id=>document.querySelector('[data-wa-id="'+id+'"]');
    const box=e=>e.getBoundingClientRect();
    const bubble=row('2').querySelector('.bubble'),badge=row('busy').querySelector('.waReactions');
    const quote=box(bubble.querySelector('.waQuote')),sender=box(bubble.querySelector('.waSender'));
    return {
     days:[...document.querySelectorAll('#history > .day:not(.waUnread)')].map(e=>e.textContent),
     dates:[row('busy').dataset.date,row('2').dataset.date],
     edited:row('busy').querySelector('.stamp small').textContent,
     order:player.isConnected&&sender.bottom<=quote.top&&quote.bottom<=box(player).top,
     inline:['reply','hebrew'].every(id=>{
      const r=row(id),time=box(r.querySelector('.stamp')),range=new Range();
      range.selectNodeContents(r.querySelector('.caption'));
      const text=box(range);
      return time.top<text.bottom&&(time.left>=text.right||time.right<=text.left)&&box(r.querySelector('.waQuote')).bottom<=text.top
     }),
     reaction:badge.querySelector('.waReactionCount')?.textContent,
     inside:[...badge.children].every(el=>box(el).left>=box(badge).left&&box(el).right<=box(badge).right)
    }
   });
   const days=dir==='ltr'?['Yesterday','Today']:['אתמול','היום'];
   assert.deepEqual(result,{days,dates:days,edited:dir==='ltr'?'Edited':'נערכה',order:true,inline:true,reaction:'364',inside:true},dir)
  }
  await p.setViewportSize({width:390,height:900});
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const mic=p.locator('#history .waPlayedMic'),tick=p.locator('#history .waPlayer .waReceipt');
  const color=el=>el.evaluate(n=>getComputedStyle(n).color);
  assert.equal(await mic.count(),2);
  const initial=await color(tick),single=await tick.innerHTML();
  // An acknowledgement must not replace a message that's being read,
  // an active voice player or its portrait, playback controls or reaction.
  await p.evaluate(()=>{
   window.stable=[...document.querySelectorAll('#history :is(.post,.waPlayer,.waTrack,.face img,.waReactions)')];
   window.lastMic=document.querySelector('[data-wa-id="1"] .waPlayedMic')
  });
  for(const status of [3,4,5]){
   await p.evaluate(n=>{window.statusCode=n;document.dispatchEvent(new Event('visibilitychange'))},status);
   await check(status);
   const replaced=await p.evaluate(()=>stable.filter(el=>!el.isConnected).length);
   assert.equal(replaced,0,'receipt replaced message contents');
   assert(await p.evaluate(()=>lastMic.isConnected));
   assert.equal(await p.evaluate(()=>document.querySelector('[data-wa-id="1"]').chatPost.receipt.status),status);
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
