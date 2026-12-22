// Exercise the actual APK adapter with an in-memory host. All calls are local
// fixtures and the same page supplies reference bounds and layout direction.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'panel-test-'));
// Long conversations should survive unrelated inbox work without losing
// keyboard outlines or overlooking real receipt, overlay and resume changes.
async function checkListCache(p){
 const rich='#history .post:last-child';
 await p.evaluate(()=>{
  const row=document.querySelector('#history .post:last-child');
  const quote=document.createElement('button');
  quote.className='waQuote';quote.textContent='Earlier message';
  row.querySelector('.bubble').prepend(quote);
  row.querySelector('.stamp').append(waReceipts.mark({receipt:{status:3}}))
 });
 await p.waitForFunction(()=>ui('history')?.taps.some(t=>t.label==='Earlier message'));
 await p.keyboard.press('Tab');
 const cost=await p.evaluate(async()=>{
  const h=document.getElementById('history'),other=document.createElement('span');
  const paint=ui('history').paint,rects=Range.prototype.getClientRects,stringify=JSON.stringify;
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  let ranges=0,writes=0,visible=true;
  Range.prototype.getClientRects=function(){
   if(h.contains(this.startContainer))ranges++;
   return rects.call(this)
  };
  JSON.stringify=function(...args){
   if(args[0]?.kind==='history'&&args[0].paint)writes++;
   return stringify(...args)
  };
  try{
   document.getElementById('contacts').append(other);
   for(let i=0;i<4;i++){
    other.textContent='Inbox '+i;
    other.dispatchEvent(new Event('load'));
    other.dispatchEvent(new Event('animationend'));
    await frame()
   }
   const reused=ui('history')?.paint===paint;
   for(const target of [...h.querySelectorAll('.post .bubble')].slice(-4).concat(h.querySelector('.post:last-child .waQuote'))){
    target.focus({preventScroll:true});await frame();
    visible&&=target.matches(':focus-visible')&&getComputedStyle(target).outlineStyle!=='none'&&
     getComputedStyle(h).opacity==='1'&&!ui('history')
   }
   return {ranges,writes,reused,visible}
  }finally{
   other.remove();Range.prototype.getClientRects=rects;JSON.stringify=stringify;
   document.activeElement.blur()
  }
 });
 assert.deepEqual(cost,{ranges:0,writes:0,reused:true,visible:true});
 const before=await p.waitForFunction(()=>ui('history')?.paint.filter(t=>t.k==='image').at(-1)?.src);
 await p.locator(rich+' .waReceipt').last().evaluate(el=>el.replaceWith(waReceipts.mark({receipt:{status:4}})));
 await p.waitForFunction(old=>{
  const image=ui('history')?.paint.filter(t=>t.k==='image').at(-1);
  return image&&image.src!==old
 },await before.jsonValue());
 await p.locator(rich).evaluate(row=>row.dataset.quoteFocus='');
 await p.waitForFunction(()=>!ui('history')&&getComputedStyle(document.getElementById('history')).opacity==='1');
 await p.locator(rich).evaluate(row=>row.removeAttribute('data-quote-focus'));
 await p.waitForFunction(()=>!!ui('history'));
 const editorId=await p.evaluate(()=>ui('draft').edit[0].id);
 await p.evaluate(()=>{
  const notice=document.getElementById('notice');
  notice.textContent='Delivery pending';notice.hidden=false
 });
 await p.waitForFunction(()=>!ui('history'));
 assert.equal(await p.evaluate(()=>ui('draft')?.edit[0].id),editorId,'A delivery notice must not detach the active editor');
 await p.locator(rich+' .caption').evaluate(el=>el.textContent='Updated behind overlay');
 await p.evaluate(()=>document.getElementById('notice').hidden=true);
 await p.waitForFunction(()=>ui('history')?.paint.some(t=>t.value==='Updated behind overlay'));
 await p.evaluate(async()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));
  document.querySelector('#history .post:last-child .caption').textContent='Updated while hidden';
  await new Promise(resolve=>requestAnimationFrame(resolve));
  delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'))
 });
 await p.waitForFunction(()=>ui('history')?.paint.some(t=>t.value==='Updated while hidden'));
 await p.locator(rich).evaluate(row=>{
  row.querySelector('.waQuote').remove();
  [...row.querySelectorAll('.waReceipt')].at(-1).remove();
  row.querySelector('.caption').textContent='שלום · message 114'
 });
 await p.waitForFunction(()=>ui('history')?.paint.some(t=>t.value?.includes('message 114')))
}
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2.625,reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  window.GenieHost={
   overlay:()=>true,selected:()=>true,dismissOverlay(){},overlayBounds(){},paired:()=>false,lineMode:()=>'home',
   overlayAllowed:()=>true,homeAccess:()=>true,linkState:()=>'online',shareHealth(){},linkHealth(){},sharingHealth:()=>false,
   listen(){},directTap:()=>false,send(t){if(t==='E')window.ends=(window.ends||0)+1},
   drafts:()=>window.savedDrafts||'[]',keepDrafts:s=>window.savedDrafts=s,panelArt(){},clearPanels(){window.failed=true},
   panelBounds:()=>true,panelTray:()=>true,
   panels(s){
    const m=JSON.parse(s),before=window.last;
    if(m.base&&m.base!==before?.rev)throw Error('Stale delta');
    window.sceneCount=(window.sceneCount||0)+1;
    window.wire=m;
    const layers=m.layers.map(layer=>{
     if(layer.boundsOf){
      const prev=before?.layers.find(l=>l.id===layer.boundsOf);
      if(!m.base||!prev||prev.content<=0||prev.b[2]!==layer.b[2])throw Error('Invalid viewport reuse');
      return {...prev,b:layer.b,top:layer.top}
     }
     if(typeof layer!=='number')return layer;
     const cached=before?.layers.find(l=>l.id===layer);
     if(!cached||!m.base)throw Error('Unknown layer');
     return cached
    });
    window.last={rev:m.rev,layers};
    return true
   }
  };
  window.ui=kind=>window.last?.layers.find(l=>l.kind===kind);
 });
 try{
  await p.goto('https://appassets.androidplatform.net/index.html');
  const signal=(type,data='')=>p.evaluate(a=>deviceEvent(...a),[type,data]);
  const app=m=>signal('J',JSON.stringify(m));
  const wait=kind=>p.waitForFunction(k=>!!ui(k),kind);
  const tap=(kind,label)=>p.evaluate(([k,t])=>{
   const b=ui(k).taps.find(a=>!t||a.label.includes(t));if(!b)throw Error('Missing '+k+' action '+t);
   panelClient.action(b.id,'tap',0)
  },[kind,label]);
  const match=async(kind,selector)=>{
   await wait(kind);
   const d=await p.evaluate(([k,s])=>{
    const b=document.querySelector(s).getBoundingClientRect();
    const before=ui(k).b;
    return Math.max(...[b.x,b.y,b.width,b.height].map((v,i)=>Math.abs(v-before[i]*innerWidth/390)))
   },[kind,selector]);
   assert(d<.55,kind+' differs by '+d+' CSS pixels')
  };
  await p.evaluate(({width,height})=>deviceInsets(width,height,32,24,0,0,0,Math.round(height*.82)),{width,height});
  await signal('L');await signal('assist','0.83');await app({type:'ready'});
  await p.evaluate(d=>document.getElementById('stage').dir=d,dir);
  await app({type:'phone_action',id:'timer',args:{kind:'timer',text:'Start a three minute timer',seconds:180}});
  await match('card','#opalFace');
  assert(await p.evaluate(()=>ui('card').paint.some(t=>t.value?.includes(':'))));
  await p.click('.upGrip',{force:true});
  await match('widget','#utilityHost');
  await p.mouse.click(width*.45,60);await p.waitForTimeout(500);
  assert(await p.locator('#floatLayer').isHidden());
  assert(await p.evaluate(()=>!ui('widget')&&!ui('card')));
  // Freeze an actual compositor slide beyond its nominal duration. Publishing
  // controls on a wall clock here used to put the digit hit box above the time.
  const stall=width===390;
  if(stall){
   await p.emulateMedia({reducedMotion:'no-preference'});
   await p.waitForFunction(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches);
   await p.evaluate(()=>{
    const face=document.querySelector('#opalFace');
    face.animate=(...args)=>{
     const a=Element.prototype.animate.apply(face,args);
     a.pause();a.currentTime=110;window.arrival=a;return a
    }
   })
  }
  if(stall){
   await app({type:'phone_action',id:'quick',args:{kind:'timer',text:'Start a second timer for ten minutes',seconds:600}});
   await p.waitForFunction(()=>!!window.arrival);
   await p.mouse.click(width*.45,60);
   await p.waitForFunction(()=>document.querySelector('#floatLayer').hidden);
   assert(await p.evaluate(()=>!ui('widget')&&!ui('card')),'Labels remained on a reversed slide');
   await p.evaluate(()=>{delete window.arrival})
  }
  await app({type:'phone_action',id:'alarm',args:{kind:'alarm',time:'07:30',text:'Set an alarm for 7:30'}});
  if(stall){
   await p.waitForFunction(()=>!!window.arrival);
   await p.waitForTimeout(600);
   assert(await p.evaluate(()=>!ui('card')),'Controls bound before slide completion');
   await p.evaluate(()=>{delete document.querySelector('#opalFace').animate;window.arrival.finish()});
  }
  await match('card','#opalFace');
  const aligned=await p.evaluate(()=>{
   const card=ui('card'),digit=card.taps.find(t=>t.label.startsWith('עריכת השעון '));
   const b=document.querySelector('#opalFace .opValue').getBoundingClientRect();
   const y=(b.y+b.height/2)*390/innerWidth-card.b[1];
   return y>digit.b[1]&&y<digit.b[1]+digit.b[3]&&digit.b[1]>=22
  });
  if(stall)await p.emulateMedia({reducedMotion:'reduce'});
  assert(aligned,'Native digit target must contain the visual midpoint and clear the grip');
  if(dir==='rtl')await tap('card','עריכת השעון');
  else await p.click('.upGrip',{force:true});
  await match('widget','#utilityHost');
  if(dir==='ltr')await p.locator('#utilities .awPlus').first().click();
  else assert(await p.locator('#utilities .awWheel').first().isVisible(),'Clock tap must go straight to editing');
  await p.waitForFunction(()=>last.layers.some(l=>l.dials.length>=2));
  await p.evaluate(()=>{
   const wheel=last.layers.flatMap(l=>l.dials)[0];
   panelClient.action(wheel.id,'dial',8,2);
   panelClient.action(wheel.id,'dial',3,1)
  });
  await p.waitForFunction(()=>last.layers.flatMap(l=>l.dials)[0]?.value===8);
  const wheel=await p.evaluate(()=>last.layers.flatMap(l=>l.dials)[0]);
  assert.equal(wheel.v,2);
  assert(wheel.spacing<0);
  await p.mouse.click(width*.45,60);await p.waitForTimeout(580);
  await app({type:'open_messages'});
  await match('contacts','#contacts');await match('search','#searchBox');await match('compose','#compose');
  // Compare the actual shared hint across native attachment and release.
  // Mixed-language hints must never switch edges, baselines or painters.
  async function stableHint(kind,selector){
   const data=await p.evaluate(([k,s])=>{
    const el=document.querySelector(s),field=ui(k).edit[0];
    const sample=()=>{
     const hint=getComputedStyle(el,'::placeholder'),css=getComputedStyle(el);
     return [css.textAlign,css.direction,hint.color,hint.webkitTextFillColor,hint.opacity,hint.lineHeight,
      css.paddingLeft,css.paddingRight,...Object.values(el.getBoundingClientRect().toJSON())]
    };
    const native=sample();
    panelClient.reference(true);const shared=sample();
    panelClient.reference(false);const again=sample();
    return {native,shared,again,empty:el.matches(':placeholder-shown'),hint:field.hint,color:field.hintColor}
   },[kind,selector]);
   assert(data.empty&&data.hint&&data.color===0,kind+' must leave the hint to the shared layer');
   assert.deepEqual(data.native,data.shared);assert.deepEqual(data.again,data.shared);
   assert.equal(data.native[0],dir==='rtl'?'right':'left');assert.equal(data.native[1],dir);
   assert.equal(data.native[2],data.native[3]);assert.equal(data.native[4],'1')
  }
  await stableHint('search','#searchBox');
  // UI direction controls the hint and icon padding. The query keeps its
  // own direction, including during a live direction change and after clear.
  const checkSearch=async(direction,value,textDir)=>{
   await p.waitForFunction(([d,q])=>{
    const f=ui('search')?.edit[0];
    return f?.value===q&&f.uiRtl===(d==='rtl')
   },[direction,value]);
   const f=await p.evaluate(()=>ui('search').edit[0]);
   assert.equal(f.rtl,textDir==='rtl');
   assert.equal(f.name,f.hint);
   if(direction==='ltr')assert.match(f.hint,/^Search chats( with (people|agents))?$/);
   else assert.match(f.hint,/^חיפוש/);
   assert.deepEqual([f.pad[0],f.pad[2]],direction==='rtl'?[13,41]:[41,13])
  };
  const other=dir==='rtl'?'ltr':'rtl';
  await checkSearch(dir,'',dir);
  await p.evaluate(()=>panelClient.input(ui('search').edit[0].id,'Hello שלום',1,2,4));
  await checkSearch(dir,'Hello שלום','ltr');
  await p.evaluate(d=>document.querySelector('#stage').dir=d,other);
  await checkSearch(other,'Hello שלום','ltr');
  assert.deepEqual(await p.evaluate(()=>[ui('search').edit[0].start,ui('search').edit[0].end]),[2,4]);
  await p.evaluate(()=>panelClient.input(ui('search').edit[0].id,'שלום Hello',2,2,2));
  await checkSearch(other,'שלום Hello','rtl');
  await p.evaluate(()=>panelClient.input(ui('search').edit[0].id,'',3,0,0));
  await checkSearch(other,'',other);
  await p.evaluate(d=>document.querySelector('#stage').dir=d,dir);
  await checkSearch(dir,'',dir);
  assert(await p.evaluate(()=>ui('contacts').paint.some(t=>t.k==='image')));
  assert(await p.evaluate(()=>{
   const field=ui('search').edit[0],bar=document.querySelector('#searchBox').parentElement;
   const compose=ui('compose'),key=document.getElementById('compose');
   return field.search&&ui('header').paint.length===0&&ui('dock').paint.length===0&&
    !compose.paint.length&&compose.taps.length===1&&compose.radius===parseFloat(getComputedStyle(key).borderTopLeftRadius)&&
    key.dataset.platformPaint==='controls'&&getComputedStyle(key).opacity==='1'&&
    ui('dock').taps.length===4&&Math.abs(bar.getBoundingClientRect().height*390/innerWidth-field.b[3])<1
  }),'Search must use the full bar and chrome labels must never switch painters');
  await match('dock','.dockTabs');
  assert(await p.evaluate(()=>{
   const dock=ui('dock'),line=document.querySelector('#stripe').getBoundingClientRect();
   return dock.b[1]*innerWidth/390>=line.bottom&&dock.taps.every(({b})=>
    b[1]>=0&&b[1]+b[3]<=dock.b[3]+.1&&b[3]>=47.9&&(dock.b[1]+b[1]+b[3])*innerWidth/390<=innerHeight-24)
  }),'All native dock targets must clear the line and navigation inset');
  // Native edits keep focus outside the DOM. Insets alone must remove
  // dock hit targets and keep the painted list above the full waveform.
  const searchId=await p.evaluate(()=>ui('search').edit[0].id);
  for(const inset of [150,305,75,0]){
   // A busy WebView may not get another rAF until after the system keyboard
   // finishes. The first visible/hidden edge must already update dock controls.
   assert(await p.evaluate(([w,h,k])=>{
    deviceInsets(w,h,32,24,k);
    return k?!ui('dock'):ui('dock')?.taps.length===4
   },[width,height,inset]),'Dock hit targets disagreed with the keyboard before the next frame');
   await p.waitForFunction(k=>{
    const b=ui('contacts')?.b;
    return b&&(!k?ui('dock')?.taps.length===4:
     !ui('dock')&&Math.abs((b[1]+b[3]+53)*innerWidth/390-(innerHeight-k))<1)
   },inset);
   await match('contacts','#contacts');await match('compose','#compose');
   assert.equal(await p.evaluate(()=>ui('search').edit[0].id),searchId)
  }
  await tap('compose');await p.waitForFunction(()=>!ui('compose')&&document.getElementById('compose').hidden);
  await stableHint('search','#searchBox');
  if(dir==='ltr')assert.match(await p.locator('#searchBox').getAttribute('placeholder'),/^[A-Z]/);
  await tap('header',dir==='ltr'?'Back to chats':'חזרה לשיחות');await match('compose','#compose');
  await p.evaluate(()=>{
   const key=ui('search').edit[0].id;panelClient.input(key,'מאיה',4,4,4,false)
  });
  await p.waitForFunction(()=>ui('search')?.edit[0]?.v===4&&ui('contacts')?.taps.some(t=>t.label.includes('מאיה'))&&document.querySelectorAll('.contact').length===1);
  await tap('contacts','מאיה');await match('history','#history');await match('draft','#draft');
  await stableHint('draft','#draft');
  const seen=await p.evaluate(async()=>{
   const seen={};
   const h=document.querySelector('#history');
   const wait=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   for(const enabled of [true,false]){
    const ok=panelClient.reference(enabled);await wait();
    seen[String(enabled)]=[ok,getComputedStyle(h).opacity];
   }
   const n=window.sceneCount;
   for(let i=0;i<8;i++){h.dispatchEvent(new Event('transitionend',{bubbles:true}));await wait()}
   seen.duplicate=window.sceneCount-n;
   return seen
  });
  assert.deepEqual(seen.true,[true,'1']);assert.deepEqual(seen.false,[true,'0']);
  assert.equal(seen.duplicate,0,'unchanged redraws must not cross the bridge');
  // A keypress must not remeasure, reserialize or rebind the full room.
  const costs=await p.evaluate(async()=>{
   const key=ui('draft').edit[0].id,history=ui('history'),lines=document.querySelector('#history');
   const measure=Range.prototype.getClientRects;
   let reads=0;
   Range.prototype.getClientRects=function(){
    if(lines.contains(this.startContainer))reads++;
    return measure.call(this)
   };
   const next=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   try{
    panelClient.input(key,'h',1,1,1);await next();
    panelClient.input(key,'he',2,2,2);await next();
    const cost={reads,retained:history===ui('history'),wire:JSON.stringify(wire).length,full:JSON.stringify(last).length};
    const caption=lines.querySelector('.caption'),original=caption.textContent;
    caption.textContent='Changed · בדיקה';await next();
    cost.updated=ui('history')?.paint.some(t=>t.value==='Changed · בדיקה');
    caption.textContent=original;await next();
    panelClient.refresh();await next();
    cost.reset=wire.base===0&&wire.layers.every(l=>typeof l==='object');
    return cost
   }finally{Range.prototype.getClientRects=measure}
  });
  console.log('Draft scene',width,costs);
  assert(costs.retained&&costs.updated&&costs.reset&&costs.wire<costs.full*.15);
  assert.equal(costs.reads,0);
  // A keyboard can open on focus with an empty draft and no text
  // mutation to trigger a second scene. Exercise the final inset alone.
  await p.evaluate(({width,height})=>deviceInsets(width,height,32,24,305,0,0,Math.round(height*.82)),{width,height});
  await p.waitForTimeout(380);await match('history','#history');await match('draft','#draft');
  await p.evaluate(({width,height})=>deviceInsets(width,height,32,24,0,0,0,Math.round(height*.82)),{width,height});
  await p.waitForTimeout(380);await match('history','#history');await match('draft','#draft');
  // The first gesture-bar inset may lie well below the usual composer
  // padding. Its crest must never move down before going up (or vice versa).
  const reversal=await p.evaluate(async({width,height})=>{
   const top=()=>document.getElementById('draft').getBoundingClientRect().top;
   let wrong=0;
   for(const bottom of [0,8,16,24]){
    const send=(ime,moving)=>deviceInsets(width,height,32,bottom,ime,0,0,-1,moving);
    send(0,false);
    const origin=top();let prev=origin;
    for(const n of [1,2,4,8,12,18,24,92,196]){
     send(bottom+n,true);
     const y=top();wrong=Math.max(wrong,y-prev);prev=y
    }
    for(const n of [92,24,18,12,8,4,2,1,0]){
     send(bottom+n,true);
     const y=top();wrong=Math.max(wrong,prev-y);prev=y
    }
    send(0,false);wrong=Math.max(wrong,Math.abs(top()-origin))
   }
   return wrong
  },{width,height});
  console.log('IME wrong direction',width,reversal);assert(reversal<.2);
  const sample='ניפגש ב-7? Yes ☕';
  await p.evaluate(text=>{
   const key=ui('draft').edit[0].id;
   panelClient.input(key,text,3,text.length,text.length,false);
   panelClient.input(key,'obsolete',1,1,1,false)
  },sample);
  await wait('send');
  assert.equal(await p.inputValue('#draft'),sample);
  await p.evaluate(({width,height})=>deviceInsets(width,height,32,24,305,0,0,Math.round(height*.82)),{width,height});
  await p.waitForTimeout(380);await match('draft','#draft');await match('history','#history');
  await tap('send');await p.waitForFunction(()=>ui('draft')?.edit[0]?.value==='');
  assert.equal(await p.locator('#history .caption').last().textContent(),sample);
  // The final native selection callback can arrive after Send clears
  // this exact text revision. It must not bring back the previous draft.
  assert.deepEqual(await p.evaluate(text=>{
   const field=document.getElementById('draft'),edit=ui('draft').edit[0];
   panelClient.input(edit.id,text,3,1,3,false);
   return [field.value,field.selectionStart,field.selectionEnd]
  },sample),['',0,0]);
  assert(await p.evaluate(()=>{
   const edit=ui('draft').edit[0],css=getComputedStyle(document.getElementById('draft'));
   return edit.composer&&edit.uiRtl===(document.getElementById('stage').dir==='rtl')&&
    edit.lineHeight===parseFloat(css.lineHeight)&&edit.size===parseFloat(css.fontSize)
  }),'The native draft needs the same metrics as the chat input');
  await stableHint('draft','#draft');
  await wait('tray');
  assert(await p.evaluate(()=>{
   const tray=ui('tray'),input=document.getElementById('draft');
   const text=tray.paint.find(x=>x.k==='text'&&x.value===input.placeholder);
   const record=document.getElementById('record'),r=record.getBoundingClientRect();
   return !tray.taps.length&&!tray.edit.length&&tray.paint.filter(x=>x.k==='image').length>=4&&
    tray.paint.some(x=>x.k==='box'&&x.gradient)&&text?.composer&&text.rtl===(document.querySelector('#stage').dir==='rtl')&&
    getComputedStyle(document.querySelector('#sendForm')).opacity==='0'&&
    record.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }),'Stationary tray needs accurate hints, icons, gradient and raw record gestures');
  await p.waitForTimeout(280);
  // Include the layout change when a long draft wraps. A resize may
  // legitimately need a fresh history, an ordinary edit must stay small.
  await p.evaluate(()=>{
   const h=document.querySelector('#history'),sample=h.querySelector('.post:has(.caption)');
   for(let i=0;i<115;i++){
    const row=sample.cloneNode(true);
    row.querySelector('.caption').textContent='שלום · message '+i;
    h.append(row)
   }
   h.scrollTop=h.scrollHeight
  });
  await p.waitForFunction(()=>ui('history')?.paint.some(t=>t.value?.includes('message 114')));
  await checkListCache(p);
  // An HTML-only jump can be painted under native history and its tap is
  // swallowed by the last row. Exercise the actual native tap above the IME.
  await p.evaluate(()=>panelClient.action(ui('history').id,'scroll',125));
  await p.waitForFunction(()=>ui('returnJump')?.paint.some(x=>x.k==='image'));
  assert(await p.evaluate(()=>{
   const history=ui('history'),jump=ui('returnJump'),j=jump.b;
   return last.layers.indexOf(jump)>last.layers.indexOf(history)&&
    jump.taps.length===1&&jump.taps[0].label&&j[2]>=47&&j[3]>=47&&
    j[1]+j[3]<=history.b[1]+history.b[3]+1&&jump.paint.some(x=>x.k==='box')
  }),'Native jump needs an icon, a full touch target and a layer above the messages');
  await tap('returnJump');
  await p.waitForFunction(()=>{
   const h=document.getElementById('history');
   return !ui('returnJump')&&h.scrollHeight-h.scrollTop-h.clientHeight<2&&Math.abs(ui('history').top-h.scrollTop)<2
  });
  const budget=await p.evaluate(async()=>{
   const encoder=new TextEncoder(),key=ui('draft').edit[0].id;
   const cost={bytes:0,full:0,redraws:0};
   for(let i=1;i<=30;i++){
    const v=i+10;
    panelClient.input(key,'h'.repeat(i),v,i,i,false);
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    if(ui('draft').edit[0].v!==v||!ui('history'))throw Error('Lost edit during long conversation');
    if(!wire.layers.includes(ui('history').id))cost.redraws++;
    cost.bytes+=encoder.encode(JSON.stringify(wire)).length;
    cost.full+=encoder.encode(JSON.stringify(last)).length
   }
   return cost
  });
  assert(await p.evaluate(()=>!!ui('tray')&&!ui('tray').paint.some(p=>p.k==='text')&&ui('send')?.taps.length===1));
  console.log('30 edits with 115 additional messages',width,budget);
  assert(budget.redraws<=3&&budget.bytes<budget.full*.15,'Excessive chat updates');
  // Move the keyboard over a full conversation. No row relayout or
  // rebinding, even while the editor and the visible height change.
  const movement=await p.evaluate(async ({width,height})=>{
   const h=document.getElementById('history');
   const base=ui('history'),paint=base.paint;
   const rects=Range.prototype.getClientRects;
   let reads=0,moves=0,peak=0,drift=0,bottom=0;
   Range.prototype.getClientRects=function(){
    if(this.startContainer.parentElement?.closest('#history'))reads++;
    return rects.call(this)
   };
   try{
    for(const v of [280,235,164,112,60,0,60,112,164,235,305]){
     deviceInsets(width,height,32,24,v,0,0,Math.round(height*.82));
     await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
     const current=ui('history');
     if(current?.paint!==paint)throw Error('Keyboard recreated the history artwork');
     if(wire.layers.some(l=>l.boundsOf===base.id))moves++;
     bottom=Math.max(bottom,Math.abs(current.top-h.scrollTop),Math.abs(h.scrollHeight-h.scrollTop-h.clientHeight));
     drift=Math.max(drift,Math.abs(current.b[3]-h.getBoundingClientRect().height*390/innerWidth));
     peak=Math.max(peak,JSON.stringify(wire).length)
    }
   }finally{Range.prototype.getClientRects=rects}
   return {reads,moves,peak,drift,bottom}
  },{width,height});
  console.log('11 IME frames',width,movement);
  assert(movement.reads===0&&movement.moves>=9&&movement.peak<6500&&movement.drift<.6&&movement.bottom<2);
  // The Android window follows the moving keyboard locally. The tray and
  // line track it without republishing a single scene until the final inset.
  const live=await p.evaluate(async({width,height})=>{
   const by=id=>document.getElementById(id),frame=()=>new Promise(r=>requestAnimationFrame(r));
   const top=id=>by(id).getBoundingClientRect().top;
   const h=by('history'),original=h.getBoundingClientRect().height;
   const y=top('draft'),line=top('voiceStrip'),initial=window.sceneCount;
   let drift=0;
   for(const ime of [272,241,178,119,87,46,0,55,113,175,235]){
    deviceInsets(width,height,32,24,ime,0,0,Math.round(height*.82),true);
    await frame();
    const expected=305-Math.max(ime,24,width*24/390);
    drift=Math.max(drift,Math.abs(top('draft')-y-expected),Math.abs(top('voiceStrip')-line-expected),
     Math.abs(h.getBoundingClientRect().height-original))
   }
   const frames=window.sceneCount-initial;
   deviceInsets(width,height,32,24,262,0,0,Math.round(height*.82),false);
   panelClient.travel();await frame();await frame();
   drift=Math.max(drift,Math.abs(top('draft')-y-43),Math.abs(top('voiceStrip')-line-43));
   const anchored=Math.abs(h.scrollHeight-h.scrollTop-h.clientHeight);
   const delta=Math.abs(ui('history').b[3]-h.getBoundingClientRect().height*390/innerWidth);
   return {frames,drift,anchored,delta}
  },{width,height});
  console.log('Native IME tracking',width,live);
  assert(live.frames===0&&live.drift<1.2&&live.anchored<2&&live.delta<1);
  // A long conversation which cannot use the Android paint surface must
  // not repeatedly probe the same rows, either. Verify re-entry on shrink.
  if(width===390){
   const reads=await p.evaluate(async({width,height})=>{
    const h=document.getElementById('history'),pad=document.createElement('div');
    const frame=()=>new Promise(done=>requestAnimationFrame(done));
    for(let i=0;i<1450;i++)pad.append(document.createElement('span'));
    h.append(pad);await frame();await frame();
    if(ui('history'))throw Error('Expected a shared-renderer long list');
    const orig=Range.prototype.getClientRects;
    let reads=0;
    Range.prototype.getClientRects=function(){
     if(this.startContainer.parentElement?.closest('#history'))reads++;
     return orig.call(this)
    };
    try{
     for(const ime of [250,125,0,100,200,305]){
      deviceInsets(width,height,32,24,ime);await frame()
     }
     await frame()
    }finally{Range.prototype.getClientRects=orig;pad.remove()}
    return reads
   },{width,height});
   assert.equal(reads,0,'IME remeasured an oversized conversation');
   await wait('history')
  }
  const unsent='draft only · טיוטה';
  await p.evaluate(text=>panelClient.input(ui('draft').edit[0].id,text,41,text.length,text.length,false),unsent);
  await wait('send');
  const total=await p.locator('#history .post').count();
  await p.evaluate(()=>{prepareOverlayHome();prepareOverlayHome()});
  const result=await p.evaluate(()=>[window.ends,JSON.parse(window.savedDrafts),document.querySelector('#stage').dataset.open]);
  assert.deepEqual(result,[1,[['maya',unsent]],'false']);
  assert.equal(await p.locator('#history .post').count(),total);
  await signal('pause');
  await p.waitForFunction(()=>!document.querySelector('#stage').classList.contains('in-chat'));

  assert.equal(await p.evaluate(()=>!!window.failed),false);assert.deepEqual(errors,[]);
  console.log('Passed native control bindings, editing and bounds',width,height,dir);
 }catch(err){
  console.log(width,await p.evaluate(()=>({declined:!!window.failed,panels:window.last?.layers.map(l=>l.kind),dials:window.last?.layers.map(l=>l.dials.length)})),errors.slice(0,2));throw err
 }finally{await p.close()}
}
(async()=>{
 let browser;
 try{
  const file=tmp+'/app.html';
  require('node:child_process').execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
  for(const spec of [[390,903,'rtl'],[360,760,'ltr'],[412,915,'rtl']])await check(browser,html,...spec)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
