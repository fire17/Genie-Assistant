// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-find-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.originalDraft='  saved\nשורה שנייה  '+'Z'.repeat(110);
   window.requests=[];const at=Date.now(),first={jid:'test@example',name:'מאיה לוי',unread:152,text:'קבענו לשבע?',at},other={jid:'other@example',name:'יונתן',text:'היי',at:at-60000};
   const rows=[{id:'a',text:'קבענו לשבע?',kind:'text',at},{id:'b',text:'מה לגבי הערב?',kind:'text',at:at-60000,mine:true},{id:'c',kind:'video',caption:'ים',text:'ים',at:at-70000,width:600,height:310,seconds:14},{id:'d',text:'Message unavailable',kind:'unavailable',reason:'missing_history',at:at-90000}];
   const hits=[
    {id:'first',kind:'text',at,text:'*A.B* axb a.b שלום https://a.b/path'},
    {id:'second',kind:'text',mine:true,at:at-60000,text:'long '.repeat(420)+'A.b כאן'},
    {id:'third',kind:'text',at:at-120000,text:'a.b שלישי'}
   ];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[first,other];break;
     case 'findPosts':{
      const query=r.text==='a.b';
      if(query&&r.offset&&window.declineMore){window.declineMore=false;v.error='timeout';break}
      const results=query?hits.slice(r.offset,r.offset+2):r.category==='media'?[rows[2]]:rows.slice(0,2);
      if(query&&r.offset&&window.overlap)results.unshift(hits[1]);
      v.matches=results.map(m=>({...m,jid:first.jid,name:first.name}));
      v.more=query&&!r.offset;break
     }
     case 'around':
      if(window.busyHit===r.id){window.busyHit=null;v.error='busy';break}
      if(window.nextPage){
       const more=Array.from({length:15},(_,i)=>({id:'n'+i,text:'Follow-up '+i,kind:'text',at})).reverse();
       v.historical=window.nextPage!=='end';
       v.messages=window.nextPage==='broken'?[{id:'spoof',text:'Not related',kind:'text',at}]:
        window.nextPage==='first'?[...more,more.at(-1),...rows]:
        [{id:'n15',kind:'text',at:at+86400000,text:'Tomorrow'},...more,...rows];
       break
      }
      v.messages=hits.some(m=>m.id===r.id)?hits.map(m=>m.id===window.blocked?{...m,kind:'masked',text:''}:m):rows;
      v.historical=!window.latestResult;v.draft=originalDraft;break;
     case 'thread':v.messages=rows;break;
     case 'preview':
      v.status='expired';
      if(window.holdPreview){
       window.releasePreview=()=>{window.holdPreview=false;waReply(id,JSON.stringify(v));delete window.releasePreview};
       return
      }
      break;
     case 'recover':v.requested=true;break;
     case 'send':v={cached:true,id:'new',at:Date.now()};break;
     case 'pin':first.pinned=r.flag;break;
     case 'revise':rows[1].text=r.text;rows[1].edited=true;break;
     case 'star':rows[0].star=r.flag;break;
    }
    if(r.op==='findPosts'&&r.text==='stale'||r.op==='around'&&window.hold===r.id||r.op==='thread'&&window.holdTail&&r.phase==='recent'){
     const release=window.release=()=>{waReply(id,JSON.stringify(v));if(window.release===release)delete window.release};return
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  await p.locator('#chatRows .contact').first().waitFor();
  const menu=async (id,label)=>{await p.locator('#'+id).click();await p.locator('#menu').getByText(label,{exact:true}).click()};
  const inboxSearch=p.locator('#searchBox');
  for(const input of ['', '   ', 'מאיה']){
   await inboxSearch.fill(input);
   if(input.trim())await inboxSearch.fill('');
   await inboxSearch.press('Enter');
   assert(await inboxSearch.isVisible());
  }
  await p.waitForTimeout(260);
  assert.deepEqual(await calls('thread'),[],'Empty search Enter cannot open the first chat');
  assert.deepEqual(await calls('readThrough'),[],'Empty search Enter cannot acknowledge a message');
  await menu('inboxMore','חיפוש בכל ההודעות');
  const found=p.locator('.waFound').first();
  await found.waitFor();
  assert.equal((await calls('thread')).length,0);
  await p.locator('.waFindTop input').fill('לשבע');
  await p.locator('.waAdvanced').click();
  await p.locator('.waFindFields input[type=date]').fill('2026-01-15');
  await p.locator('.waFindFields .waChip').click();
  await found.locator('mark').waitFor();
  const q=(await calls('findPosts')).at(-1);
  assert.equal(q.text,'לשבע');assert.equal(q.author,'@me');assert.equal(q.untilMS-q.fromMS,86400000);
  await shot('lookup');await found.click();
  await p.locator('#history [data-jump]').waitFor();
  await p.waitForTimeout(280);
  assert.deepEqual(await calls('readThrough'),[],'historical search results must not consume unread messages');
  const original=await p.evaluate(()=>originalDraft);
  assert.equal(await p.locator('#draft').inputValue(),original);
  await p.evaluate(()=>deviceBack());await found.locator('mark').waitFor();
  assert.equal(await p.locator('.waFindTop input').inputValue(),'לשבע');
  assert.equal(await p.locator('.waFindFields input[type=date]').inputValue(),'2026-01-15');
  assert.equal(await p.locator('.waFindFields .waChip').getAttribute('aria-pressed'),'true');
  assert.equal((await calls('findPosts')).at(-1).author,'@me');
  assert.deepEqual(await calls('readThrough'),[]);
  // The previous thread stays mounted during its exit transition. Hold the
  // second lookup and prove we measure a newly opened, interactive thread.
  await p.evaluate(()=>{window.hold='a';window.holdPreview=true});
  await found.click();await p.waitForFunction(()=>!!window.release);
  assert(await p.locator('#room').evaluate(el=>el.inert));
  await p.evaluate(()=>{window.hold='';window.release()});
  await p.locator('#glass.thread #room:not([inert]) #history [data-jump][data-wa-id="a"]').waitFor();
  // Continue into the gap between a search hit and the live tail. This is
  // still a read-only historical view, even when its final page is reached.
  const newer=p.locator('#history button.waNextPage');
  await newer.waitFor();
  assert.equal(await newer.textContent(),'הודעות חדשות יותר');
  const anchor=p.locator('#history [data-wa-id="a"]');
  const heightBefore=await p.locator('#history .day').count();
  // Delay the expired preview above the search result until it is fully
  // positioned. Its recovery button must never displace the reader.
  await p.waitForFunction(()=>!!window.releasePreview);
  await p.evaluate(async()=>{
   await document.fonts.ready;
   await Promise.allSettled(document.querySelector('#room').getAnimations()
    .filter(a=>a.transitionProperty==='transform').map(a=>a.finished));
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  });
  const originalTop=(await anchor.boundingBox()).y;
  const stillAnchored=async phase=>{
   const top=(await anchor.boundingBox()).y;
   assert(Math.abs(top-originalTop)<1.5,phase+' moved the search hit from '+originalTop+' to '+top)
  };
  await p.evaluate(()=>window.releasePreview());
  await p.locator('#history [data-wa-id="c"] .waRecover').waitFor();
  await stillAnchored('An expired preview');
  await p.evaluate(()=>{window.nextPage='broken'});
  await newer.tap();
  await p.waitForFunction(()=>document.querySelector('button.waNextPage')?.textContent.includes('חוזרת'));
  await stillAnchored('Offering a retry');
  const retryHeight=await newer.evaluate(b=>b.offsetHeight);
  assert.equal(await p.locator('#history [data-wa-id="spoof"]').count(),0);
  await p.evaluate(()=>{window.nextPage='first';window.hold='a'});
  const prevAround=(await calls('around')).length;
  await newer.tap();await p.waitForFunction(()=>!!window.release);
  await newer.evaluate(b=>b.click());
  assert.equal((await calls('around')).length,prevAround+1);
  assert(await newer.evaluate(b=>b.offsetHeight)>=retryHeight,'The pending retry shrank the history');
  await stillAnchored('Waiting for the retried page');
  await p.evaluate(()=>{window.release();window.hold=''});
  await p.locator('[data-wa-id="n14"]').waitFor();
  assert.equal(await p.locator('#history .day').count(),heightBefore);
  assert.equal(await p.locator('#history [data-wa-id="n0"]').count(),1);
  await stillAnchored('Appending newer rows');
  assert.equal(await p.locator('#history [data-jump]').count(),1);
  await p.evaluate(()=>{window.nextPage='end'});
  await newer.scrollIntoViewIfNeeded();
  await newer.focus();await newer.press('Enter');
  await p.locator('#history .waNextPage[role=status]').waitFor();
  assert.equal(await p.locator('#history .day').count(),heightBefore+1);
  assert.equal(await p.locator('#history [data-wa-id="n14"]').count(),1);
  assert.equal(await p.locator('#history .post').last().getAttribute('data-wa-id'),'n15');
  assert.equal((await calls('around')).at(-1).id,'n14');
  await p.waitForTimeout(210);
  assert.deepEqual(await calls('readThrough'),[]);
  assert.deepEqual(await calls('earlier'),[]);
  assert.equal(await p.locator('#draft').inputValue(),original);
  await p.evaluate(()=>{window.nextPage=''});
  await p.evaluate(()=>deviceBack());await found.locator('mark').waitFor();
  await found.click();await p.locator('#glass.thread #room:not([inert]) #history [data-jump][data-wa-id="a"]').waitFor();
  await p.evaluate(()=>{window.nextPage='first';window.hold='a'});
  await newer.tap();await p.waitForFunction(()=>!!window.release);
  await p.evaluate(()=>{window.late=window.release;delete window.release;window.hold='';window.nextPage=''});
  // Rejoining the tail is a history change, not a new editing session.
  assert.equal(await p.locator('#draft').inputValue(),original);
  await p.waitForFunction(()=>!document.getElementById('room').inert);
  const beforeTail=(await calls('thread')).length;
  await p.evaluate(()=>{
   window.holdTail=true;
   chatSelection.swipe(document.querySelector('[data-wa-id="a"] .bubble'))
  });
  await p.locator('#quoteBox').waitFor();
  const quote=await p.locator('#quoteBox').textContent();
  await p.locator('.waLatest').click();
  await p.waitForFunction(()=>!!window.release);
  await p.locator('.waLatest').evaluate(b=>b.click());
  await p.locator('#draft').fill('still typing');
  await p.evaluate(()=>{
   const field=document.getElementById('draft');field.focus();field.setSelectionRange(3,7);
   window.holdTail=false;window.release()
  });
  await p.locator('.waLatest').waitFor({state:'hidden'});
  await p.evaluate(()=>window.late());await p.waitForTimeout(90);
  assert.equal(await p.locator('#history [data-wa-id="n0"]').count(),0,'A stale page reached the live tail');
  assert.equal(await p.locator('#draft').inputValue(),'still typing');
  assert(await p.locator('#quoteBox').isVisible(),'Latest lost the pending reply');
  assert.equal(await p.locator('#quoteBox').textContent(),quote);
  assert.deepEqual(await p.locator('#draft').evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),[true,3,7]);
  assert.equal((await calls('thread')).length,beforeTail+1,'duplicate reads on a double tap');
  await p.locator('#cancelReply').click();
  await p.locator('#draft').fill('להמשיך כאן');
  await p.locator('#who').click();
  await p.locator('#chatInfo').getByText('מדיה, קבצים וקישורים',{exact:true}).click();
  await p.locator('.waTile').waitFor();
  assert.equal((await calls('findPosts')).at(-1).jid,'test@example');
  await shot('gallery');await p.locator('.infoBack').click();
  await p.locator('#chatInfo .infoHero').waitFor();await p.locator('.infoBack').click();
  await menu('roomMore','חיפוש בשיחה');await found.click();
  await p.locator('.waLatest').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'להמשיך כאן');
  const query=p.locator('.waFindTop input'),rail=p.locator('.waFindSteps'),count=rail.locator('[role=status]');
  const up=rail.locator('.waFindOlder'),down=rail.locator('.waFindNewer'),close=rail.locator('.waFindExit');
  const hit=id=>p.locator('#history [data-jump][data-wa-id="'+id+'"] .waHit').first();
  await menu('roomMore','חיפוש בשיחה');
  await query.fill('stale');await p.waitForFunction(()=>!!window.release);
  await query.fill('a.b');await found.locator('mark').first().waitFor();
  await p.evaluate(()=>window.release());
  assert.deepEqual(await found.locator('mark').allTextContents(),['A.B','a.b','a.b']);
  // Switching results while the first lookup is pending must honor the
  // latest tap. A double tap on the same result still shares one lookup.
  const second=p.locator('.waFound').nth(1),initialReads=(await calls('around')).length;
  await p.evaluate(()=>window.hold='second');
  await second.tap();await p.waitForFunction(()=>!!window.release);
  await second.tap();
  assert.equal((await calls('around')).length,initialReads+1);
  await p.evaluate(()=>{window.late=window.release;delete window.release;window.hold='first'});
  await found.tap();
  assert.deepEqual((await calls('around')).slice(initialReads).map(r=>r.id),['second','first']);
  await p.evaluate(()=>window.late());
  assert(await query.isVisible(),'An older reply closed search during a newer lookup');
  assert.equal(await found.getAttribute('aria-busy'),'true');
  assert.notEqual(await found.evaluate(el=>getComputedStyle(el).boxShadow),'none');
  assert.equal(await second.getAttribute('aria-busy'),null);
  await p.evaluate(()=>{window.hold='';window.release()});await hit('first').waitFor();
  assert.equal(await count.textContent(),'1 / 2+');assert(await down.isDisabled());
  assert.equal(await p.locator('#history strong .waHit').textContent(),'A.B');
  assert.equal(await p.locator('#history .waTextLink').textContent(),'https://a.b/path');
  await p.evaluate(()=>window.busyHit='second');
  await up.click();
  await p.waitForFunction(()=>document.querySelector('.waFindSteps')?.getAttribute('aria-busy')==='false');
  assert.equal(await count.textContent(),'1 / 2+','A transient failure removed the next match');
  assert(await hit('first').isVisible());assert(await up.isEnabled());
  await up.click();await hit('second').waitFor();
  await p.waitForFunction(()=>{
   const mark=document.querySelector('#history .waHit')?.getBoundingClientRect(),box=document.querySelector('#history').getBoundingClientRect();
   return mark&&mark.top>=box.top&&mark.bottom<=box.bottom
  });
  await up.click();await hit('third').waitFor();
  assert.equal(await count.textContent(),'3 / 3');assert(await up.isDisabled());
  const page=(await calls('findPosts')).at(-1);
  assert.equal(page.offset,2);assert.equal(page.jid,'test@example');assert.equal(page.text,'a.b');
  await down.click();await hit('second').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'להמשיך כאן');
  // A newly restricted target is never rendered or counted after a denied jump.
  await p.evaluate(()=>window.blocked='third');await up.click();
  await rail.getByText('2 / 2',{exact:true}).waitFor();
  assert(await hit('second').isVisible());assert(await up.isDisabled());
  await p.evaluate(()=>window.hold='first');await down.click();
  await p.waitForFunction(()=>!!window.release);await close.click();await p.evaluate(()=>window.release());
  assert.equal(await rail.count(),0);assert.equal(await p.locator('#history .waHit').count(),0);
  assert.equal(await p.locator('#history [data-jump]').count(),0);
  assert.equal(await p.locator('#draft').inputValue(),'להמשיך כאן');
  assert.equal(await p.evaluate(()=>requests.some(r=>['send','sendReadReceipt','seen','earlier','recover'].includes(r.op))),false);
  // No result state survives a room change. Use a narrow LTR viewport too.
  await p.evaluate(()=>{window.hold=null;window.blocked=null;document.querySelector('#stage').dir='ltr';deviceInsets(320,740,32,20,0)});
  await menu('roomMore','Search in chat');
  assert.equal(await query.getAttribute('aria-label'),'Search messages');
  await query.fill('a.b');await found.locator('mark').first().waitFor();
  // Returning to the same row still requires the newest authorization
  // check. The intervening result arrives only after leaving the room.
  await p.evaluate(()=>window.hold='first');await found.tap();
  await p.evaluate(()=>{window.oldFirst=window.release;window.hold='second'});await second.tap();
  await p.evaluate(()=>{window.late=window.release;window.hold='first'});await found.tap();
  await p.evaluate(()=>window.oldFirst());
  assert(await query.isVisible());
  await p.evaluate(()=>{window.hold='';window.release()});await hit('first').waitFor();
  assert.equal(await up.getAttribute('aria-label'),'Older match');
  assert(await rail.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await p.locator('#leaveRoom').click();await rail.waitFor({state:'detached'});
  await p.evaluate(()=>window.late());
  assert.equal(await p.locator('#glass.thread').count(),0,'A late lookup reopened the room');
  assert.equal(await p.locator('#history .waHit').count(),0);
  // Cold start, jump directly to the newest window without opening the thread first.
  await p.reload();await p.evaluate(()=>{window.latestResult=true;deviceInsets(390,900,32,24,0)});
  await p.locator('#chatRows .contact').first().waitFor();
  await menu('inboxMore','חיפוש בכל ההודעות');await found.click();
  await p.locator('#history [data-jump]').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),original);
  assert.equal((await calls('saveDraft')).length,0);
  await p.tap('#leaveRoom');await found.waitFor();
  await query.fill('a.b');
  const more=p.locator('.waResults .waLoad');
  await more.waitFor();
  const firstPage=await found.elementHandle();
  await p.evaluate(()=>{window.declineMore=true;window.overlap=true});
  await more.evaluate(b=>{b.click();b.click()});
  await p.waitForFunction(()=>document.querySelector('.waResults .waLoad')?.textContent==='טעינה מחדש');
  await more.tap();
  await p.locator('.waFound').nth(2).waitFor();
  assert.deepEqual((await calls('findPosts')).slice(-3).map(r=>r.offset),[0,2,2]);
  assert(await firstPage.evaluate(el=>el.isConnected),'Retry discarded the earlier page');
  await firstPage.dispose();
  assert.equal(await p.locator('.waFound').count(),3,'Page overlap duplicated a result');
  await p.evaluate(()=>{window.overlap=false;window.declineMore=true});
  await p.locator('.waFound').nth(2).click();await p.locator('#history [data-jump]').waitFor();
  await p.tap('#leaveRoom');await more.waitFor();await more.tap();await found.waitFor();
  assert.equal(await query.inputValue(),'a.b');
  assert.match(await found.innerText(),/שלישי/);
  assert.equal((await calls('findPosts')).at(-1).offset,2,'Back should reload only the current result page');
  await p.locator('.waResults .waLoad').tap();await found.waitFor();
  assert.equal((await calls('findPosts')).at(-1).offset,0);
  await p.evaluate(()=>deviceBack());await p.locator('#chatRows .contact').nth(1).click();
  await p.tap('#leaveRoom');assert(await query.isHidden(),'Old search state cannot spill into a new room');
  assert.deepEqual(errors,[]);
  console.log('Local history, filters, profile gallery, RTL/LTR match navigation, paging, restrictions, stale replies and drafts passed');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
