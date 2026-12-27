// The linked inbox is a separate source. Demo snapshots, agents, lab tools
// and model actions never receive this source as their contacts database.
window.waChat=(()=>{
 const host=window.GenieWhatsApp,preview=new URLSearchParams(location.search).get('view')==='whatsapp';
 const pending=new Map();
 let serial=0,screen='',live=false,linked=false,visualOnce=false,rows=[],more=false,version=-1,query='',busy=null,opening=0;
 // A read started before a local write must never roll that write back.
 let mutation=0,draftScope=null,observedRevision;
 function changed(){mutation++;version=-1;schedule(200)}
 let pollTimer,refreshTimer,lastCall=null,attempt=0,sending=null,fetching=false,enabled=false;
 const gate=node('section','waGate');gate.id='waGate';gate.dir='ltr';gate.lang='en';gate.hidden=true;
 gate.setAttribute('aria-label','Genie Chat · WhatsApp');stage.append(gate);
 const shell=node('div','waShell'),brand=node('div','waBrand','Genie Chat'),page=node('div','waPage');
 brand.prepend(iconEl('bubble'));shell.append(brand,page);gate.append(shell);
 const moreLink=button('',linkOptions,'waMore');
 moreLink.setAttribute('aria-label','More linking options');moreLink.hidden=true;
 moreLink.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg>';
 shell.insertBefore(moreLink,page);
 let pairWatch='',phoneMode=false,autoOpen=false,pairQueue=Promise.resolve();
 let qrWithCode=false,phoneCode='',recoveredAttempt=-1;
 const cancelKey='genie.wa.cancelDestination';
 let cancelToNumber=localRead(cancelKey,'number')!=='welcome',attemptPhone='';
 // Serialize mutations only. Cancelling must never wait for the event listener.
 function pairingOp(op,params){
  pairQueue=pairQueue.then(()=>ask(op,params));return pairQueue
 }
 window.waReply=(id,json)=>{
  const job=pending.get(id);if(!job)return;
  clearTimeout(job.timer);pending.delete(id);
  try{job.resolve(JSON.parse(json))}catch{job.resolve({error:'connection'})}
 };
 function beginUpload(t,kind='upload'){
  if(!live||!t?.wa||t!==active||typeof host?.singleTapUploads!=='function'||!host.singleTapUploads())return null;
  const transfer=crypto.randomUUID();
  ask('beginUpload',{jid:t.jid,transfer,kind});
  return transfer
 }
 const afterReply=Symbol('read after confirmed reply');
 const replies=new Set(['send','sendMention','sendPlace','sendContact','quickReply','createPoll','upload','uploadVisualOnce','forwardMedia']);
 function ask(op,params={},permission,signal){
  if(signal?.aborted)return Promise.resolve({error:'cancelled'});
  if(!host)return Promise.resolve({error:'unavailable'});
  if(window.geniePrivacy?.protectedMode()&&['played','readThrough','sendReadReceipt','seen'].includes(op)&&
     !(op==='readThrough'&&permission===afterReply&&!window.geniePrivacy.incognito()))return Promise.resolve({error:'privacy'});
  if(op==='typing'&&window.geniePrivacy?.incognito())return Promise.resolve({error:'privacy'});
  if(replies.has(op)&&params.jid===active?.jid)chatActivity.stop();
  const release=replies.has(op)&&window.geniePrivacy?.protectedMode()?catchUp.onReply(params.jid):null;
  return new Promise(resolve=>{
   // A confirmed media upload can run for the entire linked session.
   const id=++serial,timer=op==='upload'||op==='uploadVisualOnce'||op==='sendMention'||op==='sendPlace'||op==='sendContact'||op==='forwardMedia'||op==='documentSave'||op==='createGroup'||op==='dialGroup'?null:setTimeout(()=>{pending.delete(id);resolve({error:'timeout'})},['hangup','reject','mute','speaker','typing'].includes(op)?4000:op==='answer'?12000:op==='state'&&lastCall?5500:op==='number'?120000:op==='watchPair'?20000:90000);
   // Forget only the outstanding read. A late native reply is ignored by id.
   if(signal&&op==='calls'){
    const cancel=()=>{if(pending.delete(id)){clearTimeout(timer);resolve({error:'cancelled'})}};
    signal.addEventListener('abort',cancel,{once:true});
    const finish=resolve;
    resolve=data=>{signal.removeEventListener('abort',cancel);finish(data)}
   }
   pending.set(id,{resolve:release?result=>{
    resolve(result);
    if(result?.id&&!result.error)release()
   }:resolve,timer});
   try{host.request(id,JSON.stringify({op,...params}))}catch{window.waReply(id,'{"error":"connection"}')}
  })
 }
 const art='<svg viewBox="0 0 300 205" fill="none" aria-hidden="true"><defs>'+
 '<linearGradient id="waOpal" x1="0" y1=".18" x2="1" y2=".72"><stop stop-color="#51ffec"/><stop offset=".38" stop-color="#82caff"/><stop offset=".72" stop-color="#c2acf9"/><stop offset=".94" stop-color="#ffdadd"/><stop offset="1" stop-color="#fff7d8"/></linearGradient>'+
 '<linearGradient id="waGlass" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#e2ffff" stop-opacity=".65"/><stop offset=".53" stop-color="#5ee0ff" stop-opacity=".12"/><stop offset="1" stop-color="#b08bff" stop-opacity=".48"/></linearGradient>'+
 '<radialGradient id="waLight"><stop stop-color="#f8e5ff" stop-opacity=".78"/><stop offset="1" stop-color="#b5b7ff" stop-opacity="0"/></radialGradient></defs>'+
 '<g opacity=".35" stroke="url(#waOpal)" stroke-width=".7"><ellipse cx="150" cy="103" rx="143" ry="59" transform="rotate(-18 150 103)"/><ellipse cx="150" cy="103" rx="129" ry="76" transform="rotate(20 150 103)" stroke-dasharray="1 6"/></g>'+
 '<g transform="rotate(8 190 90)"><path d="M135 37h68a39 39 0 0 1 39 39v17q0 21-15 33l6 21-31-12h-67a40 40 0 0 1-40-40V77a40 40 0 0 1 40-40Z" stroke="#e6faff" stroke-width="1.4" fill="url(#waGlass)"/><path d="M168 84l11 10 25-27" stroke="#ccfff5" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>'+
 '<g transform="rotate(-7 120 119)"><path d="M102 68h53a51 51 0 0 1 0 102h-44l-43 13 8-21a51 51 0 0 1 26-94Z" fill="url(#waOpal)" stroke="#fff" stroke-opacity=".85" stroke-width="1.65"/><ellipse cx="131" cy="92" rx="65" ry="21" fill="url(#waLight)"/>'+
 '<path d="M80 121c19 0 20-22 30-22s19 43 31 43 13-21 34-21" stroke="#273259" stroke-width="5" stroke-linecap="round"/><path d="M80 121c19 0 24 13 34 13s20-29 31-29 11 16 30 16" stroke="#414378" stroke-width="3" stroke-linecap="round"/></g>'+
 '<g fill="#eeffff"><path d="M74 18q1 17 17 18-16 1-17 18-1-17-17-18 16-1 17-18M249 138q1 14 14 15-13 1-14 15-1-14-14-15 13-1 14-15"/><circle cx="265" cy="45" r="2.6"/><circle cx="30" cy="142" r="2"/></g></svg>';
 function button(label,fn,type='waAction'){return btn(label,type,fn)}
 function title(h,sub){
  page.append(node('h1','',h),node('p','waCopy',sub))
 }
 // The Android host owns consent, validation and timing. These labels
 // describe screens and outcomes only. Never pass a host reply as an event.
 function story(kind,name){
  try{if(host&&!host.desktop)window.GenieHost?.story?.(kind,name)}catch{}
 }
 function event(name){story('event',name)}
 function failure(issue){
  event(issue==='finish'?'wa_finish':issue==='limited'?'wa_limited':issue==='rejected'?'wa_rejected':
   issue==='timeout'?'wa_timeout':issue==='expired'?'wa_expired':'wa_unavailable')
 }
 function handoff(result,opening,copying){
  if(copying){
   if(!result.error&&result.copied===true)event('wa_copy');
   else if(result.error==='clipboard'||!result.error)event('wa_copy_fail')
  }
  if(opening)event(result.error?'wa_open_fail':'wa_open')
 }
 function show(next,announce=true){
  creator?.close();conference?.retire();
  const label={welcome:'wa_welcome',loading:'wa_loading',options:'wa_options',number:'wa_number',
   pairing:'wa_request',code:'wa_code',qrRetry:'wa_error',calling:'wa_call'}[next];
  if(announce&&label)story('screen',label);
  moreLink.hidden=next!=='welcome'||!host||!!host.desktop;
  page.removeAttribute('aria-label');screen=next;gate.hidden=false;glass.inert=true;stage.setAttribute('data-wa-screen',next);
  page.replaceChildren();page.scrollTop=0;
 }
 function dismiss(){
  creator?.close();conference?.retire();
  screen='';gate.hidden=true;page.replaceChildren();stage.removeAttribute('data-wa-screen');
  glass.inert=!stage.classList.contains('in-chat')
 }
 function warn(message){
  page.querySelector('.waWarning')?.remove();
  const w=node('p','waWarning',message);w.setAttribute('role','alert');page.append(w)
 }
 function intro(){
  attemptPhone='';phoneMode=false;show('welcome');
  const hero=node('div','waHero');hero.innerHTML=art;page.append(hero);
  const meta=window.chatFeeds?.meta;
  title('Your chats, in Genie.',meta?'Choose a service to get started. For WhatsApp, you’ll approve a linking code on your phone.':host&&!host.desktop?
   'Genie uses your WhatsApp number to prepare a code. Once it’s copied, WhatsApp will open for approval.':'Link WhatsApp to bring your conversations, groups and voice calls into Genie Chat.');
  const start=button('Continue with WhatsApp',async()=>{
   if(!host){show('preview');title('Link on your device','Use Genie Chat on Android or run the local Genie Chat desktop host. This public preview never receives your number or chats.');
    page.append(button('Explore demo',demo),button('Back',intro,'waText'));return}
   if(host.desktop)beginQR();else beginPhone(true)
  });
  start.prepend(iconEl('waPhone'));
  page.append(start);
  meta?.welcome(page,()=>{
   if(linked)return false;
   ++attempt;sessionStorage.removeItem('genie.wa.preview');dismiss();openMessages();
   window.chatFeeds.start();defaultChatKind('people');setMode('inbox');return true
  });
  if(window.GenieProviders?.request&&window.agentPeer?.providers)page.append(button('AI providers',()=>{
   if(linked)return;
   ++attempt;sessionStorage.removeItem('genie.wa.preview');dismiss();openMessages();
   defaultChatKind('both');setMode('inbox');window.agentPeer.providers()
  },'waText'));
  if(window.chatFeeds?.available)page.append(button('Other message sources',()=>{
   if(linked)return;
   ++attempt;sessionStorage.removeItem('genie.wa.preview');dismiss();openMessages();
   window.chatFeeds.sources()
  },'waText'));
  page.append(button('Explore demo',demo,'waText'));
  if(window.geniePrivacy){
   const card=node('aside','labPrivacy');
   card.append(node('strong','','Privacy & Capability — No Compromises'),
    node('small','','See the checks others share. Use Incognito for a chat or the entire inbox to withhold Genie’s read and playback receipts, including WhatsApp groups. Read on reply waits for your message. Other apps and provider settings still apply.'));
   page.append(card)
  }
  page.append(node('small','waFoot',meta?'Unofficial connections · Sign in on this phone.':'Unofficial linked device · Approve in WhatsApp. Synced history stays on this device.'))
 }
 function phoneChoice(primary=false){
  const group=node('div','waAlternative');
  group.append(button('Link with phone number',()=>beginPhone(),primary?'waAction':'waText'));
  if(!host.desktop)group.append(node('small','','Genie will copy the code and open WhatsApp.'));
  return group
 }
 function cancelPreference(){
  if(host.desktop)return;
  const group=node('fieldset','waCancelMode'),switcher=node('div');
  group.append(node('legend','','After cancelling a link'),switcher);
  for(const [key,label] of [['number','Phone number'],['welcome','Welcome']]){
   const option=node('label'),radio=node('input');
   radio.type='radio';radio.name='waCancelDestination';radio.value=key;
   radio.checked=cancelToNumber===(key==='number');
   radio.onchange=()=>{
    cancelToNumber=key==='number';
    try{localStorage.setItem(cancelKey,JSON.stringify(key))}catch{}
   };
   option.append(radio,node('span','',label));switcher.append(option)
  }
  page.append(group)
 }
 function linkOptions(){
  show('options');
  page.append(iconEl('waPhone','waPhoneIcon'));
  title('Link by phone','Use your WhatsApp number to request a code. You’ll approve the link in WhatsApp.');
  page.append(phoneChoice(true),button('Use QR instead',()=>beginQR(),'waText'));
  cancelPreference();
  window.deviceStoryOptions?.(page);
  page.append(button('Back',back,'waText'))
 }
 function normalize(raw=''){
  const digits=String(raw).replace(/[\s().-]/g,'');
  return /^\+?[1-9]\d{6,14}$/.test(digits)?'+'+digits.replace(/^\+/,''):''
 }
 function numberScreen(cancelled=false,combined=false,recover=false){
  pairWatch='';phoneMode=true;qrWithCode=combined;show('number');
  title(cancelled?'Check your number':'WhatsApp number',recover?
   'Use the number in your WhatsApp profile, including the country code. It may differ from your SIM. You’ll get a fresh code without the QR step.':
   'Enter the number registered in WhatsApp, including the country code.');
  const field=node('input','waNumber');field.type='tel';field.autocomplete='tel';field.placeholder='+1 555 010 0123';field.maxLength=26;
  field.setAttribute('aria-label','WhatsApp number');
  field.value=attemptPhone;
  let edited=false;
  field.oninput=()=>{edited=true;page.querySelector('.waWarning')?.remove()};
  // Cancel never requests permission or starts a new pairing. Only prefill an
  // untouched field if the device already has permission to read its number.
  if(cancelled&&!field.value)ask('number',{silent:true}).then(result=>{
   if(field.isConnected&&!edited&&!field.value&&document.activeElement!==field)field.value=normalize(result.phone)
  });
  const next=button(recover?'Get a fresh code':'Continue',()=>{
   if(next.disabled||!field.isConnected)return;
   const phone=normalize(field.value);
   if(!phone){warn('Include your country code, starting with +.');field.focus();return}
   event('wa_manual');
   if(combined){beginQR(true,phone);return}
   waiting();requestPhone(++attempt,phone)
  });
  field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();next.click()}};
  page.append(field,next,button('Use QR instead',()=>beginQR(),'waText'));
  if(!recover)cancelPreference();
  page.append(button('Back',back,'waText'));
  return next
 }
 function recoverCode(){
  event('wa_retry');
  stopPair(true,true)
 }
 function codeOptions(copy){
  const options=node('div','waRetryActions');
  options.append(button('Copy code',copy,'waText'),button('Couldn’t link?',recoverCode,'waText'));
  return options
 }
 async function beginPhone(combined=false){
  event(combined?'wa_start':'wa_phone');
  const id=++attempt,started=!!pairWatch||screen==='qrRetry';
  clearTimeout(pollTimer);pairWatch='';phoneMode=!combined;qrWithCode=combined;phoneCode='';autoOpen=false;waiting();
  page.querySelector('.waCopy').textContent='Looking for your number…';
  if(started){
   const result=await pairingOp('cancel');
   if(id!==attempt)return;
   if(result.linked){pairWatch='pairing';schedule(0);return}
   if(result.error){linkFailure();return}
  }
  const result=await ask('number');
  if(id!==attempt)return;
  const phone=normalize(result.phone);
  if(!phone){numberScreen(false,combined);return}
  if(combined)beginQR(true,phone);else requestPhone(id,phone)
 }
 async function requestPhone(id,phone){
  attemptPhone=phone;qrWithCode=false;phoneMode=true;autoOpen=!host.desktop;pairWatch='starting';
  page.querySelector('.waCopy').textContent='Requesting a code for ••• '+phone.slice(-4)+'…';
  await startTransport(id)
 }
 const phoneGuide='Go to Linked devices → Link a device → Link with phone number instead → '+(host?.desktop?'Enter code.':'Paste.');
 const scannerGuide='Tap Continue on the Android prompt. At the scanner, choose Link with phone number instead.';
 async function codeAction(op){
  const id=attempt,actions=page.querySelectorAll('.waCodeActions button');
  if(pairWatch!=='code'||!actions.length||actions[0].disabled)return;
  actions.forEach(b=>b.disabled=true);
  const status=page.querySelector('.waCodeState');
  status.classList.remove('waCopied');status.textContent='Copying code…';
  // The host reads its current code. No clipboard contents or code are handed back to it.
  const result=await ask(op);
  if(id!==attempt||screen!=='code'||pairWatch!=='code')return;
  if(result.error==='expired'){linkFailure(true);return}
  handoff(result,op==='openCode',true);
  actions.forEach(b=>b.disabled=false);
  if(result.copied===true&&!result.error)status.classList.add('waCopied');
  status.textContent=result.error==='cancelled'?'Choose the app with your WhatsApp account to continue.':
   result.error==='clipboard'?'Couldn’t copy the code. Enter it in WhatsApp.':
   result.error==='unavailable'?'Open WhatsApp on your primary phone.':
   result.error?'Couldn’t complete the request. Try again.':
   result.copied===true?'Code copied. Long-press the code field in WhatsApp and choose Paste.':'Copy unconfirmed. Tap Copy code to retry.';
  page.querySelector('.waCodeActions .waAction').hidden=false
 }
 async function codeReady(code){
  phoneMode=true;pairWatch='code';
  if(screen==='code')return;
  event('wa_ready');show('code');
  title('Approve in WhatsApp',phoneGuide);
  const field=node('div','waCode',code.replace(/-/g,''));
  field.setAttribute('aria-label','Linking code');page.append(field);
  const status=node('div','waCodeState','Waiting for approval…');status.setAttribute('role','status');
  page.append(status,progress('Waiting for approval'));
  if(!host.desktop){
   const actions=node('div','waCodeActions');
   const open=button('Reopen WhatsApp',()=>codeAction('openCode'));open.hidden=autoOpen;
   actions.append(open,codeOptions(()=>codeAction('copyCode')));page.append(actions)
  }
  page.append(button('Cancel',cancelPair,'waText'));
  if(autoOpen){autoOpen=false;await codeAction('openCode')}
 }
 function progress(label){
  const bar=node('div','waProgress');bar.setAttribute('role','progressbar');bar.setAttribute('aria-label',label);
  return bar
 }
 function waiting(announce=true){
  show('pairing',announce);
  const spinner=node('div','waSpinner');spinner.append(iconEl('bubble'));spinner.setAttribute('aria-hidden','true');page.append(spinner);
  if(!host.desktop&&!phoneMode)spinner.classList.add('waPreparing');
  title('Link WhatsApp',phoneMode?'Looking for your number…':'Preparing a secure link…');
  page.append(progress('Connecting to WhatsApp'));
  if(!phoneMode){
   if(qrWithCode){
    const group=node('div','waAlternative waQRStatus');
    group.setAttribute('role','status');page.append(group)
   }else page.append(phoneChoice())
  }
  page.append(button('Cancel',cancelPair,'waText'))
 }
 async function beginQR(combined=false,phone=''){
  const id=++attempt;
  qrWithCode=combined;phoneCode='';
  attemptPhone=phone;phoneMode=false;autoOpen=!host.desktop;pairWatch='starting';
  if(!combined||!page.querySelector('.waQRStatus'))waiting();
  if(combined)page.querySelector('.waCopy').textContent='Requesting a code for ••• '+phone.slice(-4)+'…';
  await startTransport(id)
 }
 async function startTransport(id){
  const phone=attemptPhone;
  const params=phoneMode?{phone}:qrWithCode?{combined:true,phone}:{};
  event(phoneMode||qrWithCode?'wa_requested':'wa_qr_only');
  const result=await pairingOp(phoneMode?'pair':'pairQR',params);
  if(id!==attempt)return;
  if(result.error){linkFailure();return}
  pairWatch='pairing';schedule(0)
 }
 function codeIssue(issue){
  return ({
   limited:'WhatsApp has limited code requests. Wait before trying again.',
   rejected:'WhatsApp declined the code request. Check your number.',
   timeout:'The phone code request timed out. You can still use QR.',
   unavailable:'A phone code is unavailable. You can still use QR.'
  })[issue]||'WhatsApp didn’t issue a code. Check your number or use QR.'
 }
 function linkFailure(expired=false,issue){
  const hadCode=pairWatch==='code';
  failure(expired?'expired':issue);
  pairWatch='';autoOpen=false;show('qrRetry');
  if(!host.desktop&&(issue==='finish'||(qrWithCode&&phoneCode==='ready')||hadCode)){
   title(expired?'Link expired':'Couldn’t finish linking','Check that the number matches your WhatsApp account. Use a new code for your next attempt.');
   page.append(button('Check your number',recoverCode),button('Cancel',cancelPair,'waText'));
   return
  }
  if(expired)title('Link expired','Create a fresh link to continue.');
  else if(issue==='interrupted'||issue==='awaiting_code')
   title('Connection interrupted',issue==='interrupted'?'Couldn’t reach WhatsApp. Try again when your connection is stable.':'The connection dropped while waiting for a code. Try again to request a fresh one.');
  else if(phoneMode)title('Code unavailable',codeIssue(issue));
  else title('QR link unavailable','Try a new QR link or use a phone code.');
  if(phoneMode){
   page.append(button('Check your number',()=>numberScreen()),button('Use QR instead',()=>beginQR(),'waText'),button('Cancel',cancelPair,'waText'))
  }else page.append(button('Try again',()=>{event('wa_retry');beginQR(qrWithCode,attemptPhone)}),phoneChoice(),button('Back',back,'waText'))
 }
 const pasteGuide='Code copied. Long-press the code field in WhatsApp and choose Paste.';
 async function copyQRCode(){
  const id=attempt,group=page.querySelector('.waQRStatus'),copy=group.querySelector('button');
  const open=page.querySelector('.waAction');
  if(pairWatch!=='qr'||phoneCode!=='ready'||copy.disabled||open.disabled)return;
  copy.disabled=open.disabled=true;
  group.classList.remove('waCopied');
  const status=group.querySelector('small');status.textContent='Copying code…';
  const result=await ask('copyCode');
  if(id!==attempt||pairWatch!=='qr'||!copy.isConnected)return;
  copy.disabled=open.disabled=false;
  if(result.error==='expired'){linkFailure(true);return}
  handoff(result,false,true);
  const copied=result.copied===true&&!result.error;
  group.classList.toggle('waCopied',copied);
  status.textContent=copied?pasteGuide:'Couldn’t verify the copy. Try Copy code again.'
 }
 async function openQR(qrOnly=false){
  const id=attempt,open=page.querySelector('.waAction');
  if(!open||open.disabled||pairWatch!=='qr')return;
  const group=page.querySelector('.waQRStatus'),copy=group?.querySelector('button');
  open.disabled=true;
  if(copy)copy.disabled=true;
  // A failed code request can still use this session's active QR, but
  // only after the user has explicitly chosen that route.
  if(qrOnly&&qrWithCode)event('wa_qr_only');
  const result=await ask('openQR',qrOnly?{qrOnly:true}:{});
  if(id!==attempt||pairWatch!=='qr'||!open.isConnected)return;
  open.disabled=false;
  if(copy)copy.disabled=false;
  if(result.error==='expired'){linkFailure(true);return}
  handoff(result,true,!qrOnly);
  const guide=page.querySelector('.waCopy');
  if(group&&!qrOnly){
   const copied=result.copied===true&&!result.error;
   group.classList.toggle('waCopied',copied);
   group.querySelector('small').textContent=copied?pasteGuide:
    result.error==='cancelled'?'Choose the app with your WhatsApp account to continue.':
    result.error==='unavailable'?'Couldn’t open WhatsApp. Check that it’s installed.':'Couldn’t verify the copy. Try Copy code again.';
   open.textContent=copied?'Reopen WhatsApp':'Open WhatsApp';
   return
  }
  if(result.error==='cancelled')return;
  if(result.error){
   guide.dataset.retry=guide.dataset.retry||guide.textContent;
   guide.textContent='Couldn’t open Linked devices. Check that WhatsApp is installed and try again.'
  }else if(guide.dataset.retry){
   guide.textContent=guide.dataset.retry;delete guide.dataset.retry
  }
 }
 async function qrReady(id,state){
  phoneMode=false;pairWatch='qr';
  if(host.desktop){
   const result=await ask('qrImage');
   if(id!==attempt)return;
   if(!result.png){
    const current=await ask('state');
    if(id!==attempt)return;
    if(current.linked){pairWatch='pairing';return}
    linkFailure(current.phase==='expired');return
   }
   let image=page.querySelector('.waQR');
   if(!image){
    show('pairing');image=node('img','waQR');image.alt='WhatsApp device pairing QR';image.draggable=false;page.append(image);
    title('Scan in WhatsApp','On your phone, open Linked devices → Link a device and scan this QR.');
    page.append(phoneChoice(),button('Cancel',cancelPair,'waText'))
   }
   image.src='data:image/png;base64,'+result.png;return
  }
  if(state.phoneCode)qrWithCode=true;
  if(screen!=='pairing'||qrWithCode&&!page.querySelector('.waQRStatus'))waiting();
  // Rotation shares the same code. Keep the spinner and Cancel in place
  // while waiting and never launch again on a duplicate ready event.
  if(page.querySelector('.waAction'))return;
  const guide=page.querySelector('.waCopy'),heading=page.querySelector('h1');
  const group=page.querySelector('.waAlternative');
  if(qrWithCode){
   phoneCode=state.phoneCode||'unavailable';
   if(phoneCode==='pending'){
    guide.textContent='Waiting for your WhatsApp code…';return
   }
   if(phoneCode!=='ready'){
    autoOpen=false;failure(state.phoneIssue);story('screen','wa_error');
    page.querySelector('.waSpinner').classList.remove('waPreparing');
    heading.textContent='Code unavailable';
    guide.textContent=codeIssue(state.phoneIssue);
    group.before(button('Check your number',()=>stopPair(true)));
    group.append(button('Use QR instead',()=>openQR(true),'waText'),node('small','','Use the current QR link without a phone code.'));
    return
   }
   event('wa_ready');guide.textContent=scannerGuide;
   group.append(codeOptions(copyQRCode),node('small','',autoOpen?'Copying code…':'Code ready. Copy it before pasting in WhatsApp.'))
  }else guide.textContent='WhatsApp shows Android. If it asks to scan again on this phone, use the phone number option below.';
  page.querySelector('.waSpinner').classList.remove('waPreparing');
  story('screen','wa_qr');
  heading.textContent='Approve in WhatsApp';
  group.before(button('Reopen WhatsApp',()=>openQR(!qrWithCode)));
  if(autoOpen){autoOpen=false;await openQR(!qrWithCode)}
 }
 async function connected(){
  attemptPhone='';
  // The same ring finishes its stroke when approval arrives. Keep the old
  // layout underneath until the check is visible, including after a handoff.
  if(!page.querySelector('.waSpinner'))waiting(false);
  event('wa_linked');story('screen','wa_connected');
  screen='connected';stage.setAttribute('data-wa-screen',screen);
  const spinner=page.querySelector('.waSpinner');
  const check=node('div','waTick');
  check.innerHTML='<svg viewBox="0 0 52 52" fill="none" aria-hidden="true"><path d="M10 27l11 11 22-24" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg>';
  spinner.append(check);
  for(const element of page.children)if(element!==spinner){element.inert=true;element.setAttribute('aria-hidden','true')}
  const done=node('div','waLinked','Connected');done.setAttribute('role','status');spinner.after(done);
  done.style.top=(spinner.offsetTop+spinner.offsetHeight+30)+'px';
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  page.classList.add('waDone');
  await new Promise(resolve=>setTimeout(resolve,780));
  page.classList.remove('waDone');autoOpen=false
 }
 function cancelPair(){event('wa_cancel');stopPair(!host.desktop&&cancelToNumber)}
 function stopPair(toNumber,recover=false){
  // Invalidate pending callbacks before navigating. Only an explicit new
  // action may start a new attempt. Back always exits to welcome.
  const id=++attempt;
  clearTimeout(pollTimer);pairWatch='';autoOpen=false;
  const next=toNumber?numberScreen(true,recover?false:qrWithCode,recover):null;
  if(!toNumber)intro();
  if(recover)next.disabled=true;
  pairingOp('cancel').then(result=>{
   if(id!==attempt)return;
   if(result.linked){waiting();pairWatch='pairing';schedule(0)}
   else if(result.error)warn('Couldn’t confirm cancellation. Check Linked devices in WhatsApp.')
   else if(recover)next.disabled=false
  })
 }
 function demo(){
  if(linked)return;
  event('wa_demo');window.chatFeeds?.reset();
  ++attempt;sessionStorage.setItem('genie.wa.preview','1');dismiss();openMessages();defaultChatKind('both');setMode('inbox');schedule(0)
 }
 function start(){
  enabled=true;
  if(!host){intro();return}
  show('loading');
  page.setAttribute('aria-label','Opening Genie Chat');
  poll()
 }
 THREAD_ACTIVITY
 function schedule(ms){
  clearTimeout(pollTimer);
  if(host&&enabled&&!document.hidden&&(linked||screen==='loading'||pairWatch==='pairing'||pairWatch==='qr'||pairWatch==='code'))pollTimer=setTimeout(poll,ms)
 }
 INCOMING_SURFACE
 CONFERENCE_VIEW
 let dialing=false;
 async function dial(t){
  if(!t?.wa||call||dialing)return;
  if(lastCall)return callSurface.resume();
  if(t.group||t.jid?.endsWith('@g.us'))return selectGroupCall(t);
  const account=attempt;
  dialing=true;
  document.activeElement?.blur();
  try{
   const v=await ask('dial',{jid:t.jid,name:t.name});
   if(account!==attempt||!live)return;
   if(!v.error&&v.call)syncCall(v.call);
   else if(v.error!=='cancelled')notice(v.error==='microphone'?inboxLabel('נדרשת הרשאה למיקרופון','Allow microphone access to call.'):inboxLabel('לא ניתן להתחיל שיחת WhatsApp','Couldn’t start the WhatsApp call.'));
   schedule(200)
  }finally{dialing=false}
 }
 FRIEND_CHAT
 function disconnect(){
  inboxArchive.resetSession();inboxMain.reset();clearInboxLists();
  window.genieFriends?.stop();
  callFilter='all';scrollPlaces.calls=0;
  live=visualOnce=false;chatActivity.bind(null);
  clearLinkedNotes();workStatus.bind('');privacyRev=undefined;privacyPending=false;forgetContacts();
  window.chatSelection?.close();window.genieEmoji?.clearAccount();
  if(active?.wa||active?.feed)leaveRoom();
  window.chatFeeds?.reset();
  if(!by('chatInfo').hidden)closeChatInfo();
  if(glass.hasAttribute('data-wa'))who.replaceChildren();
  window.waPlayback.clearAccount();visibleImages.disconnect();resetLane('avatar');resetLane('preview');dismissMedia();avatarRev=undefined;hasAvatars=false;
  callSurface.clear();
  ++opening;++attempt;rows=[];query='';live=linked=more=false;lastCall=null;version=-1;
  glass.removeAttribute('data-wa');glass.setAttribute('aria-label','הודעות לדוגמה');
  switchDock('chat',true);by('dockPage').replaceChildren();stream.replaceChildren();draft.value='';search.value='';sessionStorage.removeItem('genie.wa.preview');makeList();intro()
 }
 async function logout(){
  const result=await ask('logout');
  if(!result.error){event('wa_unlink');disconnect()}else if(result.error!=='cancelled')notice('לא ניתן לנתק כרגע. אפשר לנתק גם ב־WhatsApp')
 }
 // Only the linked worker or native bridge resolves an alert tap to a chat.
 // A new revision, a background alert or an ordinary resume never jumps.
 async function openNotification(target,rev){
  const here=active?.wa&&active.jid===target.jid&&!active.historical&&
   glass.dataset.page==='chat'&&glass.classList.contains('thread')&&stage.classList.contains('in-chat');
  if(voiceNote||previewURL||dictate?.on||sending||(!here&&replyTarget)||glass.dataset.picking||
    ['waUpload','agentPanel','chatActions'].some(id=>by(id)?.hidden===false)||
    by('send').getAttribute('aria-busy')==='true'||!chatInfo.hidden&&chatInfo.querySelector('input,textarea,[contenteditable=true]')){
   if(by('agentPanel')?.hidden===false)window.agentPeer.blockedNotification();
   else notice(inboxLabel('יש לסיים את הפעולה הנוכחית לפני המעבר לשיחה','Finish the current action before opening the notification.'));
   return
  }
  if(here){
   // Keep the editor, draft, reply target and loaded history intact. Pin
   // once, before sync. A subsequent user scroll wins over a delayed reply.
   hideMenu();closeChatInfo();by('notice').hidden=viewer.hidden=true;
   quotes.reset();by('room').querySelector('.waFindExit')?.click();
   stream.scrollTop=stream.scrollHeight;
   // A changed revision already schedules a sync in the caller. Visible
   // reads still go through catchUp and its foreground / coverage checks.
   if(version===rev)await messages(active,'sync');
   return
  }
  const t=rows.find(row=>row.jid===target.jid)||{wa:true,id:'wa-'+target.jid,jid:target.jid,name:target.name,group:target.group?inboxLabel('WhatsApp · קבוצה','WhatsApp · Group'):'',posts:[]};
  if(target.name)t.name=target.name;
  window.chatSelection?.close();openMessages();switchDock('chat',true);setMode('inbox');
  await messages(t,'open')
 }
 async function poll(){
  const id=attempt;
  if(busy===id)return;
  busy=id;
  let retry=0;
  try{
   const watch={phase:pairWatch};
   if(pairWatch==='qr'&&qrWithCode&&phoneCode==='pending')watch.phoneCode=phoneCode;
   const activity=chatActivity.watch(),callRevision=callSurface.revision;
   const state=pairWatch?await ask('watchPair',watch):await ask('state',activity.params);
   if(id!==attempt)return;
   chatActivity.update(activity,state);
   if(pairWatch&&document.hidden)return;
   if(state.error){
    if(lastCall)retry=850;
    if(pairWatch){
     if(state.error==='cancelled'){retry=500;return}
     linkFailure();return
    }
    if(screen==='loading'&&state.error!=='cancelled'){intro();warn('Can’t open the local chat service. Reopen Genie Chat to retry.')}
    return
   }
   if(state.linked){
    const first=!linked,justPaired=first&&!!pairWatch;
    pairWatch='';
    if(justPaired){await connected();if(id!==attempt)return}
    linked=live=true;visualOnce=state.visualOnce===true;
    const previousAccount=workStatus.account;
    workStatus.bind(state.account);
    recoverDrafts(activity.at);
    if(previousAccount!==workStatus.account){resetSubmissions();inboxArchive.resetSession();inboxMain.clearTemporary();draftScope=workStatus.account?{}:null;clearLinkedNotes()}
    window.genieFriends?.bind(state);
    // Identical attributes still fire MutationObserver and previously
    // invalidated the entire native history on every idle heartbeat.
    if(glass.dataset.wa!==state.phase)glass.dataset.wa=state.phase;
    if(first)glass.setAttribute('aria-label','Genie Chat · WhatsApp');
    if(first)reconnectUntil=Date.now()+5000;
    portraitsChanged(state.avatarRev,state.avatarChanged);
    await reviewPrivacy(state.privacyRev);
    if(id!==attempt||!live)return;
    if(statusScreen&&state.statusRev!=null&&state.statusRev!==statusScreen.revision)statusScreen.refresh();
    if(state.phase==='online'){
     pump('avatar');
     for(const el of stream.querySelectorAll('[data-wait-online]')){
      delete el.dataset.waitOnline;
      const entry=jobs.get(el);if(entry)lazyImage(el,'preview',entry.params,entry.version,false,entry.meta)
     }
    }
    if(first){
     // Never paint the empty state or the prior source during restoration.
     // The private, local first page is independent of socket availability.
     search.value='';
     const before=mutation;
     const restored=await refresh(false,true);
     if(id!==attempt||!live)return;
     if(restored&&before===mutation)version=state.rev;
     sessionStorage.removeItem('genie.wa.preview');
     dismiss();openMessages();window.chatFeeds?.start();defaultChatKind('people');setMode('inbox');
     for(const seed of lanes.avatar.cache.values())delete seed.ready;
     if(!restored)notice(stage.dir==='ltr'?'Retrying local chat history…':'מנסים שוב לטעון את השיחות…')
    }
    if(callRevision===callSurface.revision)syncCall(state.call,true);
    if(!lastCall&&!state.call&&!document.hidden&&(host?.takeAlert||state.alertChat?.jid&&host?.alertsEnabled?.())){
     const target=host?.takeAlert?await host.takeAlert():state.alertChat;
     if(id!==attempt||!live)return;
     if(target?.jid&&!document.hidden)await openNotification(target,state.rev);
     if(id!==attempt||!live)return
    }
    observedRevision=state.rev;
    contactRev=state.contactRev??0;
    if(version===state.rev&&roomRetry?.ticket===opening&&
       active?.wa&&!active.historical&&!document.hidden&&performance.now()>=roomRetry.next){
     // A successful inbox query may have consumed the same revision.
     // Continue only the open thread, without replaying any mutation.
     await messages(active,'sync')
    }else if(version!==state.rev){
     // A list refresh can page through hundreds of unrelated chats. Issue
     // the visible read first, after the privacy check, and let each paint
     // as soon as its own result arrives. Keep one poll in flight.
     const before=mutation,t=active,ticket=opening;
     const foreground=t?.wa?(t.historical?messagePins.refresh(t):messages(t,'sync')):null;
     const [,updated]=await Promise.all([foreground,refresh()]);
     if(id!==attempt||!live)return;
     if(updated&&before===mutation){
      version=state.rev;
      // A filtered or paged inbox might not include the active thread.
      if(t?.wa&&ticket===opening&&rows.includes(t))catchUp.reconcile(t)
     }
     if(awaitingButtons&&active===t&&t?.wa)await recoverButtons(t)
    }
   }else if(linked)disconnect();
   else if(state.phase==='qr'){
    await qrReady(id,state)
   }else if(state.phase==='pairing'){
    pairWatch='pairing';if(screen!=='pairing')waiting()
   }else if(state.phase==='code'&&state.code){
    await codeReady(state.code)
   }else if(state.phase==='expired'&&['interrupted','awaiting_code'].includes(state.phoneIssue)){
    // The engine marks only a drop before dispatch as safe to restart.
    // Keep the same spinner and number. Never replay an approval or a code.
    if(state.phoneIssue==='interrupted'&&pairWatch==='pairing'&&screen==='pairing'&&id!==recoveredAttempt){
     await new Promise(resolve=>setTimeout(resolve,350));
     if(id!==attempt||document.hidden||pairWatch!=='pairing')return;
     recoveredAttempt=id;
     pairWatch='starting';
     await startTransport(id)
    }else linkFailure(false,state.phoneIssue)
   }else if(pairWatch||['expired','error'].includes(state.phase)){
    linkFailure(state.phase==='expired',state.phoneIssue)
   }else if(screen==='loading'){
    if(sessionStorage.getItem('genie.wa.preview'))demo();
    else if(localRead('genie.chat.hasPeers','')||window.genieProviders?.telegram?.paired?.()||await window.agentPeer?.hasSaved()||await window.geniePhoneGmail?.hasSaved()||await window.chatFeeds?.meta?.hasSaved()){
     dismiss();openMessages();window.chatFeeds.start();defaultChatKind('both');setMode('inbox')
    }else intro()
   }
  }finally{
   if(busy===id){busy=null;schedule(lastCall?450:!linked?retry:glass.dataset.wa!=='online'&&Date.now()<reconnectUntil?300:chatActivity.interval())}
  }
 }
 function resumePoll(){
  if(!enabled)return;
  // A resume can race a snapshot taken before the app went into the background.
  // Keep one urgent follow-up in that case, without polling under the lock screen.
  if(!document.hidden&&busy===attempt)chatActivity.wake();
  schedule(0)
 }
 document.addEventListener('visibilitychange',resumePoll);
 window.addEventListener('pageshow',e=>{if(e.persisted)resumePoll()});
 window.addEventListener('geniewaalert',()=>{if(enabled)schedule(0)});
 const inboxQuery=()=>inboxMain.searchesWhatsApp()?search.value.trim():'';
 async function refresh(append=false,restore=false){
  if(!live||fetching)return false;
  const id=attempt,revision=mutation;
  fetching=true;
  try{
   const q=inboxQuery();let offset=append?rows.length:0;
   const prev=new Map(rows.map(t=>[t.jid,t])),next=append?new Map(prev):new Map();
   const target=append?offset+1:q!==query?1:rows.length;
   let nextPage;
   do{
    const data=await(nextPage||ask('list',{offset,text:q,...(restore&&offset===0&&!q?{phase:'cached'}:{})}));
    if(!live||id!==attempt||revision!==mutation||q!==inboxQuery()||data.error||!Array.isArray(data.chats))return false;
    // Overlap the next local read with decoding the current page. Only
    // previously loaded pages qualify. Never speculate into unseen history.
    const end=offset+data.chats.length;
    if(data.more&&end===offset)return false;
    if(data.more&&end<target&&document.hidden)return false;
    nextPage=data.more&&end<target?ask('list',{offset:end,text:q}):null;
    if(restore&&!offset)hasAvatars=data.hasAvatars===true;
    const decoding=[];
    for(const c of data.chats){
     if(restore&&c.avatar?.mime==='image/jpeg'&&c.avatar.bytes?.length>0&&c.avatar.bytes.length<=174764&&c.avatar.ttl>0){
      const key=JSON.stringify([{jid:c.jid},0]);
      cacheImage(lanes.avatar,key,'data:image/jpeg;base64,'+c.avatar.bytes,Math.min(600,c.avatar.ttl));
      const seed=lanes.avatar.cache.get(key);
      seed.stale=!!c.avatar.stale;
      seed.upgrade=c.avatar.upgrade==='portrait';
      // Start only the first screen's decodes, while the restoration gate
      // is still up. Mount these very same nodes without a second decode.
      if(decoding.length<14){
       const img=seed.ready=new Image();
       img.alt='';img.className='waPortrait';img.decoding='sync';img.src=seed.src;
       decoding.push(img.decode().catch(()=>{
        if(lanes.avatar.cache.get(key)===seed)evict(lanes.avatar,key)
       }))
      }
     }
     const t=active?.jid===c.jid?active:prev.get(c.jid)||{id:'wa-'+c.jid,wa:true,jid:c.jid,draft:drafts.get(c.jid)};
     t.draftAt=drafts.has(c.jid)?draftTimes.get(c.jid)??(drafts.get(c.jid)?c.draftAt:0):c.draftAt;
     Object.assign(t,{archiveOwner:workStatus.account,identityPhone:c.identityPhone,draftPreview:drafts.has(c.jid)?drafts.get(c.jid):c.draftPreview,name:c.name,fav:c.fav,group:c.group?'WhatsApp · קבוצה':'',pinned:!!c.pinned,pinRank:Number(c.pinRank)||0,muted:!!c.muted,archived:c.archived,unread:c.unread});
     if(t===active&&t.wa&&glass.classList.contains('thread')){
      const label=who.querySelector('strong');
      if(label&&label.textContent!==t.name)label.textContent=t.name
     }
     t.inboxPreview=c.at?linkedInboxPreview(c):null;
     if(t!==active)t.posts=t.inboxPreview?[t.inboxPreview]:[];
     next.set(c.jid,t)
    }
    if(decoding.length){
     // Never hold the inbox indefinitely for a slow image decoder.
     let timer;
     await Promise.race([Promise.all(decoding),new Promise(done=>timer=setTimeout(done,45))]);
     clearTimeout(timer);
     if(!live||id!==attempt||revision!==mutation||q!==inboxQuery())return false
    }
    if(!offset&&nextPage&&!restore&&!active&&!glass.classList.contains('thread')){
     // Repaint the top page immediately. Keep the prior tail available to a
     // scrolled reader until its fresh pages replace it in server order.
     const partial=new Map(next);
     for(const [jid,t] of prev)if(!partial.has(jid))partial.set(jid,t);
     rows=[...partial.values()];
     makeList()
    }
    offset=end;more=!!data.more
   }while(nextPage);
   rows=[...next.values()];query=q;
   window.chatFeeds?.checkIdentity();
   window.genieFriends?.check(rows);
   // While reading a thread its inbox is inert. Leave rebuilds it once,
   // with current sort order and unread counts, before exposing it.
   if(!restore&&(!active||!glass.classList.contains('thread'))){
    makeList()
   }
   return true
  }finally{fetching=false;if(live&&inboxQuery()!==query)filterChanged()}
 }
 function filterChanged(){
  if(live&&inboxQuery()!==query){
   clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),220)
  }
 }
 function decorate(){
  if(!live)return;
  filterChanged();populateContacts();
  if(!inboxMain.allows('whatsapp'))return;
  if(!rows.length&&!query&&!search.value&&mode==='inbox'&&chatKind!=='agents'){
   const status=node('div','waSync',glass.dataset.wa==='online'?inboxLabel('WhatsApp · ממתינים לסנכרון השיחות','WhatsApp · Waiting for chats to sync'):inboxLabel('WhatsApp · מתחברים מחדש…','WhatsApp · Reconnecting…'));chatRows.prepend(status)
  }
  if(more&&chatKind!=='agents')chatRows.append(button(inboxLabel('שיחות נוספות','More chats'),()=>refresh(true),'waLoad'))
 }
 // A separate epoch advances only for a committed deletion or restriction.
 // Recheck identifiers in the loaded history, never download its media again.
 let privacyRev,privacyPending=false;
 async function readWindow(op,params){
  const account=attempt;
  for(;;){
   const rev=privacyRev,result=await ask(op,params);
   if(!live||account!==attempt)return {error:'changed'};
   if(result.error||rev===privacyRev)return result
  }
 }
 // The selection gesture is the only entry point. Use the original authenticated
 // stream, never a thumbnail, external URL or a quoted message's media.
 const readWorkMedia=null;
 const workTypes={'image/jpeg':'jpg','image/png':'png','image/webp':'webp',
  'video/mp4':'mp4','video/webm':'webm','video/3gpp':'3gp',
  'audio/mp4':'m4a','audio/mpeg':'mp3','audio/wav':'wav','audio/aac':'aac',
  'audio/amr':'amr','audio/flac':'flac','audio/webm':'webm','audio/ogg':'ogg'};
 async function workMedia(p,index,current,signal){
  const audio=p.kind==='audio',params={jid:p.jid,id:p.id,before:p.thumbRev};
  const {token}=await ask(audio?'openAudio':'openVisual',params);
  if(typeof token!=='string'||!/^[A-Z2-7]{26,64}$/.test(token))throw Error('unavailable');
  try{
   while(current()){
    const {status,mime,size}=await ask('pollAudio',{id:token});
    if(!current())break;
    if(status==='loading'){await new Promise(resolve=>setTimeout(resolve,350));continue}
    const type=p.kind==='photo'?'image':p.kind;
    if(status!=='ready'||!Object.hasOwn(workTypes,mime)||!mime.startsWith(type+'/')||!Number.isSafeInteger(size)||size<=0)break;
    const response=await readWorkMedia(token,signal);
    if(response.status!==200)break;
    const blob=await response.blob();
    if(!current()||blob.size!==size||blob.type!==mime)break;
    return new File([blob],type+'-'+index+'.'+workTypes[mime],{type:mime})
   }
   throw Error('unavailable')
  }finally{await ask('closeAudio',{id:token})}
 }
 WORK_STATUS
 // A result may outlive the source screen. Retain only the account epoch and
 // stable thread id, never a captured contact, its posts, or the selected files.
 function returnToThread(account,jid,scope){
  const here=()=>live&&account===attempt&&scope===workStatus.account&&active?.wa&&active.jid===jid&&!document.hidden;
  return async result=>{
   if(!here())throw Error('thread changed');
   const peer=window.agentPeer,contact=active,file=await peer.workFile(result);
   if(!here()||active!==contact||!window.waUpload.reviewWork(contact,file,()=>peer.closeWork(result)))throw Error('thread changed')
  }
 }
 async function workOn(t,posts,signal){
  const account=attempt,jid=t.jid,files=[],parts=[],scope=workStatus.account;
  const current=()=>scope===workStatus.account&&readWorkMedia&&!signal.aborted&&!document.hidden&&live&&account===attempt&&active===t&&t.jid===jid&&window.chatSelection.isWorkSelection(posts,signal);
  async function allowed(){
   for(let i=0;i<posts.length;i+=128){
    if(!current())return false;
    const res=await readWindow('thread',{jid,checkIDs:posts.slice(i,i+128).map(p=>p.id)});
    if(res.error||!Array.isArray(res.blocked)||res.blocked.length)return false
   }
   return current()
  }
  if(!await allowed())return false;
  const sourceKeys=await Promise.all(posts.map(p=>workStatus.source(jid,p.id)));
  if(!current()||!sourceKeys.every(Boolean))return false;
  for(const p of posts){
   if(!current())return false;
   if(p.kind==='text')parts.push(p.text);
   else{
    if(!files.length)stopNotePlayback();
    files.push(await workMedia(p,files.length+1,current,signal));
    if(p.caption)parts.push(p.caption)
   }
  }
  // The native playback lease is exclusive. Check the entire original set
  // again after the last download, including earlier text and attachments.
  if(files.length&&!await allowed()||!current())return false;
  return window.agentPeer.openWork({text:parts.join('\n\n'),files,sourceKeys,onResult:returnToThread(account,jid,scope)})
 }
 function redact(t,blocked){
  const updates=new Map(blocked.map(p=>[p.id,p]));
  if(!updates.size)return;
  const nodes=new Map([...stream.querySelectorAll('[data-wa-id]')].map(el=>[el.dataset.waId,el]));
  const rect=stream.getBoundingClientRect(),pinned=stream.scrollHeight-stream.clientHeight-stream.scrollTop<8;
  const anchor=!pinned&&[...nodes.values()].find(el=>!updates.has(el.dataset.waId)&&el.getBoundingClientRect().bottom>rect.top);
  const offset=()=>anchor.getBoundingClientRect().top-stream.getBoundingClientRect().top;
  const top=anchor&&offset();
  window.chatSelection?.invalidate(t,updates);
  if(updates.has(viewerKey)){viewer.hidden=true;window.waPlayback.closeViewer();dismissMedia()}
  if(updates.has(replyTarget?.id))setReply();
  const lane=lanes.preview;
  for(const key of lane.cache.keys()){
   const [params]=JSON.parse(key);
   if(params.jid===t.jid&&updates.has(params.id))evict(lane,key)
  }
  for(const job of lane.queue.values())if(job.params.jid===t.jid&&updates.has(job.params.id))job.revoked=true;
  for(const id of updates.keys()){quotes.invalidate(t,id);messagePins.invalidate(t,id)}
  for(const [i,p] of t.posts.entries()){
   const next=updates.get(p.id);
   if(!next||next.kind===p.kind)continue;
   const post={wa:true,jid:t.jid,id:p.id,mine:p.mine,at:p.at,sender:p.sender,kind:next.kind,text:next.text};
   t.posts[i]=post;
   historyIndexes.delete(t.posts);
   nodes.get(p.id)?.replaceWith(addPost(post,document.createDocumentFragment(),true))
  }
  window.groupAlbums(stream);
  // Correct only the residual shift after the browser's native scroll anchoring.
  if(pinned)stream.scrollTop=stream.scrollHeight;
  else if(anchor&&rect.height)stream.scrollTop+=(offset()-top)*stream.clientHeight/rect.height
 }
 async function reviewPrivacy(rev){
  if(rev==null)return;
  if(privacyRev!==rev){
   privacyRev=rev;privacyPending=!!active?.wa;
   chatInfo.querySelector('.waResults')?.dispatchEvent(new Event('restrictions'))
  }
  const t=active;
  if(!privacyPending||!t?.wa)return;
  const account=attempt,ids=new Set(messagePins.ids());
  if(viewerKey)ids.add(viewerKey);
  if(replyTarget?.id)ids.add(replyTarget.id);
  for(const p of t.posts){
   if(p.replyId)ids.add(p.replyId);
   if(p.id&&p.kind!=='deleted')ids.add(p.id)
  }
  const list=[...ids];
  for(let i=0;i<list.length;i+=128){
   const r=await ask('thread',{jid:t.jid,checkIDs:list.slice(i,i+128)});
   if(!live||account!==attempt||active!==t||!Array.isArray(r.blocked))return;
   redact(t,r.blocked)
  }
  privacyPending=false
 }
 // A repeated tap while local history is in flight shares that read.
 // A new room, account or mutation always gets a separate generation.
 let openingRoom,roomRetry;
 function cancelInboxOpen(){
  const pending=openingRoom;
  if(!pending?.inbox||pending.generation!==opening||active)return false;
  ++opening;openingRoom=null;pending.inbox.abort();window.geniePrivacy?.leave(pending.t);return true
 }
 function openLinked(t){
  if(openingRoom?.t===t&&openingRoom.generation===opening&&openingRoom.revision===mutation&&openingRoom.account===attempt)return openingRoom.promise;
  return trackOpen(t,messages(t,'open'))
 }
 function trackOpen(t,promise,row=null){
  openingRoom?.inbox?.abort();
  // Only an inbox tap has this lifetime. A historical return keeps its
  // live editor, and notification opens have their own navigation rules.
  const inbox=active?null:new AbortController();
  if(inbox){
   const options={capture:true,signal:inbox.signal};
   stage.addEventListener('click',e=>{
    if(!t||e.target.closest('.contact')?.chatPerson!==t||e.target.closest('.face'))cancelInboxOpen()
   },options);
   search.addEventListener('input',cancelInboxOpen,options);
   document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelInboxOpen()},options)
  }
  // New Chat needs a lookup before the history read. Re-enable its
  // button immediately on cancellation, even if the bridge is still busy.
  if(row){
   row.disabled=true;row.setAttribute('aria-busy','true');
   const enable=()=>{row.disabled=false;row.removeAttribute('aria-busy')};
   if(inbox)inbox.signal.addEventListener('abort',enable,{once:true});
   else promise.then(enable,enable)
  }
  const entry=openingRoom={t,generation:opening,revision:mutation,account:attempt,promise,inbox,row};
  const release=()=>{inbox?.abort();if(entry===openingRoom)openingRoom=null};
  promise.then(release,release);
  return promise
 }
 // Positions are relative to the original first post. Older pages
 // occupy negative slots so prepending never renumbers the visible tail.
 // Only transfer the index for a known prefix insertion. Reorders, undo
 // and removals still rebuild it, as does a length change after sync.
 const historyIndexes=new WeakMap();
 function indexHistory(posts,previous,added=posts){
  const cached=historyIndexes.get(posts);
  if(cached?.size===posts.length)return cached;
  const index=previous||{offset:0,byId:new Map(),gaps:new Set()};
  if(previous)index.offset+=added.length;
  index.size=posts.length;
  for(let i=0;i<added.length;i++){
   const post=added[i];index.byId.set(post.id,i-index.offset);
   if(post.kind==='unavailable')index.gaps.add(post.id)
  }
  historyIndexes.set(posts,index);
  return index
 }
 // Deep linked histories fall back to web layout. Let the browser skip
 // offscreen, plain rows only after it has measured their exact dimensions.
 // Never guess a placeholder size or hold a detached timeline for scrolling.
 const canSkipText=CSS.supports('content-visibility','auto')&&CSS.supports('contain-intrinsic-size','auto 1px auto 1px')&&
  CSS.supports('overflow-clip-margin','96px');
 let deepOpening=-1;
 function deferTextRows(added){
  if(!canSkipText||stream.childElementCount<300||document.fonts.status!=='loaded'||window.chatFeeds?.mixed())return;
  const candidates=deepOpening===opening?added:null;
  deepOpening=opening;
  const observer=new ResizeObserver(entries=>{
   observer.disconnect();
   for(const {target,contentBoxSize} of entries){
    const size=contentBoxSize?.[0];
    if(!size?.inlineSize||!size.blockSize||target.parentNode!==stream)continue;
    target.style.containIntrinsicSize='auto '+size.inlineSize+'px auto '+size.blockSize+'px';
    target.dataset.measured=stage.dir
   }
  });
  for(const item of candidates||stream.children){
   const row=candidates?mountedWhatsAppRows.get(item)?.deref():item;
   if(row?.chatPost?.kind!=='text'||row.hasAttribute('data-measured')||row.childElementCount!==1)continue;
   const bubble=row.firstElementChild;
   if(bubble.childElementCount===2&&bubble.classList.contains('inlineStamp')&&
      bubble.firstElementChild.classList.contains('caption')&&!bubble.firstElementChild.childElementCount&&
      bubble.lastElementChild.classList.contains('stamp'))observer.observe(row)
  }
 }
 async function messages(t,kind,loaded=null,pages=0){
  const revision=mutation,ticket=kind==='open'?++opening:opening,before=kind==='older'?t.posts[0]?.id:'';
  const returning=kind==='open'&&t===active&&t.historical;
  const phase=kind==='open'?'recent':kind==='older'?'page':'sync';
  const floor=kind==='sync'&&t.more?t.posts[0]:null;
  const tail=kind==='sync'?t.posts.at(-1)?.id||'':null;
  const params={jid:t.jid,before,phase,flag:false,...(floor?{id:floor.id}:{}),...(tail!==null?{tail}:{})};
  let observed=observedRevision,result=loaded||await readWindow('thread',params);
  // An inbox poll can consume a new revision while the room has no
  // mounted history yet. Refresh the small first window once before
  // assigning the unread divider or restoring any draft from it.
  if(kind==='open'&&observed!==observedRevision&&live&&ticket===opening&&!result.error){
   observed=observedRevision;
   result=await readWindow('thread',params)
  }
  if(!live||ticket!==opening||kind!=='open'&&t!==active)return;
  if(kind==='open'&&openingRoom?.generation===ticket&&openingRoom.inbox&&
    (document.hidden||glass.inert||glass.dataset.picking||by('inbox').inert||!menu.hidden||!chatInfo.hidden||stage.hasAttribute('data-peer')))return;
  if(returning&&(active!==t||!t.historical||glass.dataset.picking||!chatInfo.hidden||document.hidden))return;
  if(kind==='sync'&&(revision!==mutation||t.historical||observed!==observedRevision))return;
  if(kind==='older'&&before!==t.posts[0]?.id)return;
  if(kind==='sync'){
   if(result.error||!Array.isArray(result.messages)){
    const failures=roomRetry?.ticket===ticket?roomRetry.failures+1:1;
    const delay=Math.min(30000,500*2**Math.min(failures-1,6));
    roomRetry={ticket,failures,next:performance.now()+delay};
    if(failures!==2)return // Silent first retry. Show one warning on a persistent failure.
   }else roomRetry=null
  }
  if(result.error||!Array.isArray(result.messages)){notice(inboxLabel('לא ניתן לטעון את השיחה','Couldn’t load the chat. Try again.'));return}
  // Older hosts may return a full tail even after a small initial window.
  // Never append unseen history as if it were a new arrival.
  const edge=floor?result.messages.findIndex(p=>p.id===floor.id):-1;
  const rows=edge<0?result.messages:result.messages.slice(0,edge+1);
  const batch=rows.filter(p=>!t.hiddenHere?.has(p.id)&&(!floor||p.at>=floor.at)).reverse().map(m=>({...m,wa:true,jid:t.jid}));
  if(window.genieFriends&&batch.some(p=>!p.mine&&p.text?.startsWith('✦ Genie Chat · Accept\nGCF1.A.')))
   window.genieFriends.check([t]);
  if(kind==='open'){
   t.lastInbound=result.lastInbound||0;
   const unread=t.unread;
   if(!returning)restoreDraft(t,result);
   t.historical=false;t.posts=batch;t.more=result.more;
   if(returning){
    // Selection, the pending reply and any edits made during this read
    // belong to the live composer. Do not initialize the room a second time.
    const focus=document.activeElement===latest;
    replaceRoomTimeline(t);
    stream.scrollTop=stream.scrollHeight;
    if(focus)who.focus({preventScroll:true})
   }else openRoom(t,null,true);
   messagePins.show(t,result.pins);catchUp.open(t,returning?0:unread);historyTop=stream.scrollTop
   // Continuous traffic must not keep the user waiting for a quiet period.
   if(observed!==observedRevision)await messages(t,'sync')
  }
  else{
   const positions=indexHistory(t.posts);
   let {byId:existing,gaps,offset}=positions;
   const lastAt=t.posts.at(-1)?.at||0;
   const old=stream.scrollHeight,pos=stream.scrollTop,pinned=old-pos-stream.clientHeight<36;
   // Skip album walks on heartbeats, text updates and ordinary receipts.
   let regroup=false;
   if(kind==='older'){
    const added=batch.filter(p=>!existing.has(p.id));
    historyIndexes.delete(t.posts);
    t.posts=[...added,...t.posts];t.more=result.more;
    indexHistory(t.posts,positions,added);
    stream.querySelector('.waLoad')?.remove();
    const history=document.createDocumentFragment();
    for(const p of added){addPost(p,history);if(p.album)regroup=true}
    if(history.lastElementChild?.dataset.date===stream.firstElementChild?.textContent&&stream.firstElementChild?.matches('.day'))stream.firstElementChild.remove();
    stream.prepend(history);
    deferTextRows(added)
   }else{
    // A later history replay can identify a placeholder as metadata. Drop
    // only gaps known to be inside the refreshed time window.
    const retired=new Set();
    if(gaps.size){
     const present=new Set(batch.map(p=>p.id));
     for(const id of gaps){
      const p=t.posts[existing.get(id)+offset];
      if(!present.has(p.id)&&(!floor&&!result.more||p.at>batch[0]?.at))retired.add(p.id)
     }
    }
    if(retired.size){
     regroup=true;
     t.posts=t.posts.filter(p=>!retired.has(p.id));
     for(const row of stream.querySelectorAll('.post'))if(retired.has(row.dataset.waId)){
      const previous=row.previousElementSibling;
      if(previous?.classList.contains('day')&&row.nextElementSibling?.dataset.date!==row.dataset.date)previous.remove();
      row.remove()
     }
    }
    // A replaced or detached row must not receive the next message's status.
    // Older WebViews without WeakRef use one lookup table per changed batch.
    let nodes;
    const rowFor=post=>{
     const row=mountedWhatsAppRows.get(post)?.deref();
     if(row?.isConnected&&row.chatPost===post&&row.dataset.waId===post.id&&stream.contains(row))return row;
     nodes??=new Map([...stream.querySelectorAll('.post[data-wa-id]')].map(e=>[e.dataset.waId,e]));
     return nodes.get(post.id)
    };
    if(retired.size)({byId:existing,gaps,offset}=indexHistory(t.posts));
    for(const p of batch){
     if(!existing.has(p.id)){t.posts.push(p);addPost(p);if(p.album)regroup=true}
     else{
      const index=existing.get(p.id)+offset,previous=t.posts[index];
      previous.readEdge=p.readEdge;
      const sameOptions=previous.quickReplyRevision===p.quickReplyRevision;
      if(previous.mine===p.mine&&previous.at===p.at&&previous.sender===p.sender&&previous.fileAudio===p.fileAudio&&
         previous.albumSender===p.albumSender&&previous.albumIndex===p.albumIndex&&previous.album===p.album&&previous.kind===p.kind&&previous.text===p.text&&previous.textRev===p.textRev&&previous.edited===p.edited&&previous.caption===p.caption&&
         previous.seconds===p.seconds&&previous.replyKind===p.replyKind&&previous.replySeconds===p.replySeconds&&previous.replyFileAudio===p.replyFileAudio&&
         previous.reply===p.reply&&previous.replyId===p.replyId&&previous.replyBlocked===p.replyBlocked&&previous.replyAuthor===p.replyAuthor&&previous.replyMine===p.replyMine&&previous.star===p.star&&previous.ownReaction===p.ownReaction&&previous.thumbRev===p.thumbRev&&previous.hasPeer===p.hasPeer&&
         sameOptions&&JSON.stringify(previous.linkPreview)===JSON.stringify(p.linkPreview)&&JSON.stringify(previous.mentions)===JSON.stringify(p.mentions)&&JSON.stringify(previous.shared)===JSON.stringify(p.shared)&&JSON.stringify(previous.poll)===JSON.stringify(p.poll)&&JSON.stringify(previous.reactions)===JSON.stringify(p.reactions)){
       // Keep the original post reference for selection, media playback
       // and the receipt details view. Group counts can change silently.
       const statusChanged=(previous.receipt?.status??2)!==(p.receipt?.status??2);
       const micChanged=previous.incomingPlayed!==p.incomingPlayed;
       previous.receipt=p.receipt;previous.incomingPlayed=p.incomingPlayed;
       if(statusChanged||micChanged){
        const el=rowFor(previous);
        if(statusChanged)el?.querySelector('.stamp .waReceipt')?.replaceWith(window.waReceipts.mark(previous));
        if(previous.kind==='audio'){
         const player=el?.querySelector('.waPlayer');
         if(player)window.waReceipts.voice(previous,player)
        }
       }
       continue
      }
      const el=rowFor(previous);
      if(previous.album||p.album)regroup=true;
      t.posts[index]=p;
      if(p.kind==='unavailable')gaps.add(p.id);else gaps.delete(p.id);
      if(['deleted','once','ephemeral','masked','unavailable','notice'].includes(p.kind))quotes.invalidate(t,p.id);
      if(viewerKey===p.id&&(p.kind!==previous.kind||p.thumbRev!==previous.thumbRev))viewer.hidden=true;
      if(el){
       // A star, reaction or receipt changes the surrounding row, not its
       // verified media. Move the original preview so that active transfers,
       // focus return and the viewer keep their exact target.
       if(p.streamMedia&&previous.streamMedia&&p.thumbRev&&previous.thumbRev===p.thumbRev&&
          p.kind===previous.kind&&p.kind!=='audio'&&p.jid===previous.jid){
        const key=el.querySelector('.waPreview');
        if(key&&!jobs.get(key)?.revoked)previewMoves.set(p,key)
       }
       el.replaceWith(addPost(p,document.createDocumentFragment(),true))
      }
     }
    }
   }
   if(window.chatFeeds?.mixed())window.chatFeeds.sync(t,batch,kind==='older'||batch.some(p=>!existing.has(p.id)));
   if(regroup)window.groupAlbums(stream);
   window.outgoingUI.tail();
   if(kind==='sync'){messagePins.show(t,result.pins);catchUp.append(t,batch,existing,pinned,lastAt)}
   if(kind==='older'){
    older(t);
    stream.scrollTop=pos+stream.scrollHeight-old;
    historyTop=stream.scrollTop
   }
   else if(pinned)stream.scrollTop=stream.scrollHeight
  }
  if(kind==='older')return batch.length;
  if(kind==='sync'&&result.follow===true){
   // The native response is contiguous from our mounted tail. Yield
   // between pages and recheck navigation before each local read. Limit
   // one turn to three windows so call and privacy snapshots stay current.
   roomRetry={ticket,failures:0,next:0};
   if(tail===t.posts.at(-1)?.id||document.hidden)return;
   if(pages>=2){chatActivity.wake();return}
   await new Promise(done=>setTimeout(done,0));
   if(!live||t!==active||ticket!==opening||t.historical||revision!==mutation||observed!==observedRevision)return;
   if(document.hidden)return;
   return messages(t,'sync',null,pages+1)
  }
 }
 // A scroll may request a local page only. The separate primary-phone
 // control below always requires an explicit trusted tap and approval.
 let historyTop=0;
 async function localPage(t,key){
  if(!live||active!==t||!t.more||!key.isConnected||key.disabled)return;
  key.disabled=true;key.setAttribute('aria-busy','true');
  try{await messages(t,'older')}
  finally{key.disabled=false;key.removeAttribute('aria-busy')}
 }
 stream.addEventListener('scroll',()=>{
  // IME closing can clamp a pinned scroll offset near the top.
  if(stage.imeSliding)return;
  const top=stream.scrollTop,up=top<historyTop;
  historyTop=top;
  if(!up||!active?.wa||!window.chatFeeds.shows('whatsapp')||!active.more||document.hidden||!chatInfo.hidden||glass.dataset.picking)return;
  const key=stream.firstElementChild;
  if(key?.classList.contains('waLocalPage')&&top<stream.clientHeight*.55)localPage(active,key)
 },{passive:true});
 function older(t){
  historyTop=0;
  if(t.historical&&t.posts.length)nextHistoryPage(t);
  if(!t.posts.length||stream.querySelector('.waLoad'))return;
  const en=stage.dir==='ltr',oldest=t.posts[0].id;
  if(t.more){
   const load=button(en?'Earlier messages':'הודעות קודמות',()=>localPage(t,load),'waLoad waLocalPage');
   stream.prepend(load);return
  }
  const label=en?'Request older messages from phone':'בקשת הודעות קודמות מהטלפון';
  const key=button(label,async e=>{
   if(!e.isTrusted||!current()||key.disabled)return;
   key.disabled=true;
   const r=await ask('earlier',{jid:t.jid,id:oldest,name:t.name});
   if(!current())return;
   if(r.status==='changed'){await messages(t,'older');key.disabled=false;return}
   if(!r.requested){
    key.disabled=false;
    if(r.status==='offline'||r.status==='retry')notice(en?'Phone unavailable. Try again later':'הטלפון לא זמין. כדאי לנסות שוב מאוחר יותר');
    return
   }
   key.textContent=en?'Waiting for phone…':'בהמתנה לטלפון…';
   // Only local reads while waiting. A slow reply remains accessible on the
   // next local lookup. Never resubmit a peer request without a fresh tap.
   for(const wait of [600,1200,2400,4000,6000,9000]){
    await new Promise(done=>setTimeout(done,wait));
    if(!current())return;
    if(document.hidden)continue;
    const page=await readWindow('thread',{jid:t.jid,before:oldest,flag:false,phase:'page'});
    if(!current())return;
    if(page.messages?.length){await messages(t,'older',page);return}
   }
   if(current()){
    key.textContent=label;key.disabled=false;
    notice(en?'No older messages received yet':'עדיין לא התקבלו הודעות קודמות')
   }
  },'waLoad waEarlier');
  const current=()=>live&&active===t&&key.isConnected&&t.posts[0]?.id===oldest;
  stream.prepend(key)
 }
 function bind(t){
  if(mediaStorage.short())clearPreviewCache();
  awaitingButtons=null;
  dates.reset(t);catchUp.reset();messagePins.reset();
  if(t&&!t.wa)catchUp.open(t,0);
  chatActivity.bind(t);tagging.bind(t);
  quotes.reset();
  window.waPlayback.stop();
  glass.toggleAttribute('data-wa-thread',!!t?.wa);
  by('send').setAttribute('aria-label',t?.wa?'שליחה ב־WhatsApp':'שליחה בהדגמה');
  latest.hidden=!t?.historical;
  window.chatFeeds?.bind(t);
  window.outgoingUI.bind(t);
  if(t&&!glass.hasAttribute('data-feed-route'))callHeader(t);
  window.waUpload?.watchScreenshots();
  if(t?.wa)older(t);
  else{
   ++opening;
   stream.querySelectorAll('audio.waMedia').forEach(el=>el.pause());
   dismissMedia()
  }
 }
 // SuperLists never bind a room, adopt a reply, clear a draft or send a
 // read receipt. Only the reviewed text goes through the existing transport.
 const broadcastReady=t=>live&&t.archiveOwner&&t.archiveOwner===workStatus.account&&rows.includes(t);
 broadcastHistory=async t=>{
  if(!broadcastReady(t))return [];
  const page=await readWindow('thread',{jid:t.jid,flag:false,phase:'sync'});
  return broadcastReady(t)&&Array.isArray(page.messages)?page.messages:[]
 };
 broadcastWA=async(t,text,approved)=>{
  if(!broadcastReady(t)||pendingText(t)||active||document.hidden)return {error:'changed'};
  const r=approved?await approved():await ask('send',{jid:t.jid,name:t.name,text});
  if(r?.id&&!r.error){changed();return {sent:true}}
  return {error:r?.error||'unknown'}
 };
 async function send(t,text,reply){
  if(!text||dictate?.on||!live||active!==t||draft.value.trim()!==text||pendingText(t))return;
  const tags=tagging.ready(t),submission=sending={jid:t.jid,original:draft.value,edited:false,quote};
  submissions.add(submission);
  const ticket=window.outgoingUI.start(t,{text,reply});
  // Do not wait for the network, local draft persistence or a later poll.
  // The old revision stays in the draft store until its own acknowledgement.
  tagging.hide();tagging.pause();
  if(!by('dictationBar').hidden)endDictation();
  draft.value='';setReply();hideEmojis();
  if(!draft.hasAttribute('data-platform-paint'))draft.focus({preventScroll:true});
  const r=await ask(tags.length?'sendMention':'send',{jid:t.jid,name:t.name,text,...(reply?.id?{id:reply.id}:{}),...(tags.length?{tags}:{})});
  if(!submissions.delete(submission))return;
  if(sending===submission)sending=[...submissions].at(-1)||null;
  if(!live){ticket.settle('cancelled');return}
  if(r.error||!r.id){
   const uncertain=!r.error||['uncertain','timeout','connection'].includes(r.error);
   ticket.settle(r.error==='cancelled'?'cancelled':uncertain?'uncertain':'failed');
   if(active?.wa&&active.jid===t.jid&&!window.chatFeeds.external()){
    if(!submission.edited&&!draft.value&&!replyTarget){
     draft.value=submission.original;
     tagging.bind(active);setReply(submission.quote,reply)
    }
    if(uncertain)notice(inboxLabel('יש לבדוק ב־WhatsApp לפני ניסיון נוסף. מצב השליחה לא ידוע','Check WhatsApp before retrying. Delivery is uncertain.'));
    else if(tags.length&&r.error==='changed')notice(inboxLabel('יש לבדוק את הקבוצה, האזכורים והתגובה','Check the group, mentions and reply.'));
    else if(r.error!=='cancelled')notice(inboxLabel('ההודעה לא נשלחה','Message not sent'))
   }
   return
  }
  changed();
  ticket.commit(r);
  clearSentDraft(t,submission,reply);
  if(active===t&&t.historical&&r.cached)messages(t,'open');
  if(!r.cached)notice(inboxLabel('נשלח. העותק המקומי לא נשמר','Sent. Local copy unavailable.'));
  version=-1;schedule(100)
 }
 // Keep raw history out of the view. Only the visible window asks for small
 // images, independently of foreground thread loads, sending and calls.
 const lanes={avatar:{limit:3},preview:{limit:2}};
 const jobs=new WeakMap();
 let avatarRev,viewerKey,reconnectUntil=0,hasAvatars=false;
 function resetLane(op){
  lanes[op]={limit:lanes[op].limit,queue:new Map(),busy:0,cache:new Map(),size:0}
 }
 for(const op of Object.keys(lanes))resetLane(op);
 // A burst of independent decodes should only invalidate the native
 // list once per frame. Recheck account and job identity at commit time.
 const portraitsReady=new Map();
 function flushPortraits(){
  const ready=[...portraitsReady.values()];portraitsReady.clear();
  for(const mount of ready)mount();
  pump("avatar")
 }
 // The frame follows the actual media, including phone screenshots and
 // panoramas. Unknown sizes may settle once on decode without moving the reader.
 function fitMedia(el,w,h){
  if(!(w>0&&h>0))return;
  const ratio=w/h;
  if(!(ratio>0&&isFinite(ratio)))return;
  const visual=el.hasAttribute('data-media-state');
  const width=Math.max(110,Math.min(visual?256:278,(visual?348:396)*ratio));
  el.style.width=width+'px';
  el.style.aspectRatio=String(ratio)
 }
 // Keep the same message and click target through transfer, decode and replay.
 // An embedded poster is not evidence that the original was opened.
 function showOriginal(el,info){
  if(!el.hasAttribute('data-media-state'))return;
  el.dataset.mediaState='opened';
  el.querySelector('.waFetch')?.remove();
  const quality=el.querySelector('.waQuality');
  if(quality){
   quality.hidden=!info?.hd;
   if(info?.seconds)el.querySelector('.waLength').textContent=duration(info.seconds)
  }
  if(!el.hasAttribute('aria-busy'))el.setAttribute('aria-label',el.dataset.openLabel)
 }
 function markOpened(el,media){
  if(!el.hasAttribute('data-media-state'))return;
  const w=media.videoWidth,h=media.videoHeight;
  const info={hd:Math.min(w,h)>=720&&Math.max(w,h)>=1280,
   seconds:Number.isFinite(media.duration)&&media.duration>0?Math.ceil(media.duration):0};
  const cached=lanes.preview.cache.get(jobs.get(el)?.key);
  if(cached){cached.opened=info;delete cached.upgrade}
  showOriginal(el,info);
  return info
 }
 // The Android list draws the bitmap itself, so a CSS-only blur would
 // disappear there. Resample tiny placeholders once, at thumbnail scale.
 function soften(image){
  const w=image.naturalWidth,h=image.naturalHeight;
  const scale=Math.min(0.5,31/Math.max(w,h));
  const tiny=document.createElement('canvas'),out=document.createElement('canvas');
  tiny.width=Math.max(1,Math.round(w*scale));tiny.height=Math.max(1,Math.round(h*scale));
  out.width=w;out.height=h;
  const small=tiny.getContext('2d');
  small.imageSmoothingQuality='high';small.drawImage(image,0,0,tiny.width,tiny.height);
  const ctx=out.getContext('2d');
  ctx.drawImage(tiny,0,0,w,h);
  ctx.filter='blur('+Math.max(.8,Math.max(w,h)/62)+'px)';
  ctx.drawImage(tiny,0,0,w,h);
  return out.toDataURL('image/jpeg',.86)
 }
 // Prefer the inline thumbnail immediately. Upgrade just the onscreen items
 // in a separate single-file queue so detail never blocks first previews.
 let refining=false;
 const detailQueue=new Map();
 const onScreen=el=>{
  if(!el?.isConnected||!el.matches('.waVisual .waPreview,.waDocImage'))return false;
  const a=el.getBoundingClientRect(),b=stream.getBoundingClientRect();
  return a.height>0&&a.bottom>b.top&&a.top<b.bottom
 };
 const detailObserver=new IntersectionObserver(rows=>{
  for(const {target,isIntersecting} of rows){
   const entry=jobs.get(target);
   if(!entry)continue;
   if(isIntersecting)detailQueue.set(entry.key,entry);
   else if(detailQueue.get(entry.key)===entry)detailQueue.delete(entry.key)
  }
  refine()
 },{root:stream});
 async function refine(){
  if(refining||!live||document.hidden||stage.imeSliding)return;
  const lane=lanes.preview;
  for(const [key,entry] of detailQueue){
   detailQueue.delete(key);
   const cached=lane.cache.get(key);
   if(!cached?.upgrade||entry.revoked||!entry.version||!automatic(entry))continue;
   const visible=()=>[...entry.targets].some(el=>jobs.get(el)===entry&&onScreen(el));
   if(!visible())continue;
   const phase=cached.upgrade;delete cached.upgrade;
   for(const el of entry.targets)detailObserver.unobserve(el);
   refining=true;
   try{
    const r=await ask('preview',{...entry.params,before:entry.version,phase});
    if(lane!==lanes.preview||lane.cache.get(key)!==cached||entry.revoked||!live||!visible()||!automatic(entry)||
       !/^image\/(jpeg|png|webp)$/.test(r.mime)||!r.bytes||r.bytes.length>(r.source==='sticker'?700000:349528))continue;
    const src='data:'+r.mime+';base64,'+r.bytes;
    if(src===cached.src)continue;
    const img=new Image();img.src=src;await img.decode();
    if(lane!==lanes.preview||lane.cache.get(key)!==cached||cached.opened||entry.revoked||!live||!visible())continue;
    const old=[...entry.targets].find(onScreen)?.querySelector('.waThumb');
    const motion=old?.closest('[data-animated]')&&r.source==='sticker'&&r.mime==='image/webp';
    if(old&&!motion&&!old.classList.contains('waBlank')){
     if(img.naturalWidth*img.naturalHeight<=old.naturalWidth*old.naturalHeight)continue;
     if(old.parentElement.querySelector('.waPlay')&&blankVideoFrame(img))continue
    }
    cacheImage(lane,key,src,300,r.source==='photo');fulfill(lane,key,entry,src,img)
   }catch{}finally{refining=false}
  }
 }
 function fulfill(lane,key,entry,src,decoded){
  const portrait=entry.op==='avatar';
  if(portrait&&[...entry.targets].every(el=>el.firstElementChild?.src===src))return;
  const image=decoded||new Image();
  image.alt='';image.decoding='async';image.className=entry.op==='avatar'?'waPortrait':'waThumb';
  if(!decoded)image.src=src;
  const mount=()=>{
   if(lane!==lanes[entry.op]||entry.revoked||!live)return;
   if(lane.cache.get(key)?.src!==src)return;
   for(const el of entry.targets){
    if(!el.isConnected||jobs.get(el)!==entry)continue;
    // The keyboard can start while the decoder is running. Return the
    // target to visibility tracking, without retaining decoded bitmaps.
    if(stage.imeSliding||document.hidden){visibleImages.observe(el);continue}
    if(portrait&&el.firstElementChild?.src===src)continue;
    const img=!image.parentElement?image:image.cloneNode();
    if(portrait){
     const old=el.querySelector('img.waPortrait'),cached=lane.cache.get(key);
     watchMini(cached,el);
     if(old&&cached.miniSrc===old.src&&Math.max(img.naturalWidth,img.naturalHeight)>144&&chatRows.contains(el)){
      miniatures.set(img,old);portraitMargin.observe(el)
     }
     if(old&&cached.sharp&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      el.replaceChildren(img,old);
      old.classList.add('waFading');
      // The completed effect must not keep a reused mini transparent.
      old.animate([{opacity:1},{opacity:0}],{duration:780,easing:'ease-in-out'}).finished.then(()=>old.remove(),()=>old.remove())
     }else el.replaceChildren(img)
    }
    else{
     // Android's static bitmap painter would freeze animated WebP stickers.
     if(el.hasAttribute('data-animated')&&src.startsWith('data:image/webp;'))img.classList.add('waMedia');
     resolveMediaSize(el,image);
     const cached=lane.cache.get(key);
     if(cached.original||cached.opened)showOriginal(el,cached.opened);
     el.querySelector('.waFallback')?.remove();el.querySelector('.waThumb')?.remove();el.prepend(img);
     el.classList.remove('waNoPreview');el.classList.add('waReady');
     if(stream.contains(el))posterMargin.observe(el);
     if(lane.cache.get(key)?.upgrade&&entry.version)detailObserver.observe(el)
    }
   }
  };
  image.decode().then(async()=>{
   if(!portrait){
    const cached=lane.cache.get(key);
    if(lane!==lanes.preview||entry.revoked||!live||cached?.src!==src)return;
    const visual=[...entry.targets].find(el=>el.hasAttribute('data-media-state'));
    if(visual&&!cached.original&&!stage.imeSliding&&!document.hidden){
     try{
      if(visual.querySelector('.waPlay')&&blankVideoFrame(image))image.classList.add('waBlank');
      else if(Math.max(image.naturalWidth,image.naturalHeight)<180){
       image.src=soften(image);await image.decode()
      }
     }catch{image.src=src}
    }
    mount();return
   }
   if(lane!==lanes.avatar||entry.revoked||!live||lane.cache.get(key)?.src!==src)return;
   if(!portraitsReady.size)requestAnimationFrame(flushPortraits);
   portraitsReady.set(entry,mount)
  }).catch(()=>{if(lane.cache.get(key)?.src===src)evict(lane,key)})
 }
 function evict(lane,key){
  const previous=lane.cache.get(key);
  if(previous){lane.size-=previous.src.length+previous.miniSrc.length;lane.cache.delete(key)}
 }
 function cacheImage(lane,key,src,ttl,original=false,miniSrc=''){
  evict(lane,key);
  const born=Date.now();
  lane.cache.set(key,{src,miniSrc,original,born,expires:born+1000*ttl});
  if(lane===lanes.preview)expirePreviews();
  lane.size+=src.length+miniSrc.length;
  while(lane.cache.size>128||lane.size>4*1024*1024)evict(lane,lane.cache.keys().next().value)
 }
 // A fade or an empty screen at t=0 is a poor replacement for the sender's
 // thumbnail. Probe only a tiny grid, before encoding the full poster.
 function blankVideoFrame(player){
  const sample=document.createElement('canvas');
  sample.width=sample.height=16;
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(player,0,0,16,16);
  const pixels=ctx.getImageData(0,0,16,16).data;
  let black=0,white=0;
  for(let i=0;i<pixels.length;i+=4){
   const sum=pixels[i]+pixels[i+1]+pixels[i+2];
   if(sum<54)black++;
   else if(sum>711)white++
  }
  return Math.max(black,white)>250
 }
 async function framePreview(result,entry){
  if(!host?.desktop)return result;
  // The fallback reads the whole clip. A fling, keyboard transition or
  // revocation can retire the last interested tile during either request.
  const wanted=()=>live&&!document.hidden&&!stage.imeSliding&&!entry.revoked&&automatic(entry)&&
   lanes.preview.queue.get(entry.key)===entry&&[...entry.targets].some(el=>el.isConnected&&jobs.get(el)===entry);
  if(!wanted())return result;
  const media=await ask('media',entry.params);
  if(!wanted())return result;
  if(media.status==='expired')return media;
  if(media.mime!=='video/mp4'||!media.bytes||media.bytes.length>11200000)return result;
  const player=document.createElement('video');
  player.playsInline=player.muted=true;
  try{
   return await new Promise(resolve=>{
    const end=out=>{clearTimeout(limit);player.onloadeddata=player.onseeked=player.onerror=null;resolve(out)};
    const limit=setTimeout(()=>end(result),6000);
    player.onerror=()=>end(result);
    let attempts=0;
    player.onloadeddata=player.onseeked=()=>{
     if(!wanted())return end(result);
     try{
      // Only this detached desktop decoder seeks, in its existing data URL.
      if(blankVideoFrame(player)){
       if(attempts>=2||!(player.duration>0))return end(result);
       player.currentTime=attempts++?Math.min(2,player.duration*.7):Math.min(.5,player.duration*.25);
       return
      }
      const scale=Math.min(1,480/Math.max(player.videoWidth,player.videoHeight));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(player.videoWidth*scale));canvas.height=Math.max(1,Math.round(player.videoHeight*scale));
      canvas.getContext('2d').drawImage(player,0,0,canvas.width,canvas.height);
      end({source:'frame',mime:'image/jpeg',bytes:canvas.toDataURL('image/jpeg',.8).split(',')[1]})
     }catch{end(result)}
    };
    player.src='data:video/mp4;base64,'+media.bytes
   })
  }finally{player.removeAttribute('src');player.load()}
 }
 // A late poster or recovery action must not move the text the reader
 // jumped to. Ordinary, already sized thumbnails never enter this path.
 function preserveMediaPosition(el,change){
  if(!stream.contains(el))return change();
  const old=stream.scrollHeight,top=stream.scrollTop;
  let follow=old-top-stream.clientHeight<10;
  if(!follow){
   const bounds=stream.getBoundingClientRect(),end=el.getBoundingClientRect().bottom;
   follow=end<=bounds.top;
   if(!follow&&end<bounds.bottom){
    const hit=stream.querySelector('[data-quote-focus],[data-jump]')?.getBoundingClientRect();
    follow=hit&&hit.top>=end&&hit.top<bounds.bottom
   }
  }
  change();
  if(follow)stream.scrollTop=top+stream.scrollHeight-old
 }
 function resolveMediaSize(el,img){
  if(!el.hasAttribute('data-unmeasured'))return;
  preserveMediaPosition(el,()=>{
   fitMedia(el,img.naturalWidth,img.naturalHeight);delete el.dataset.unmeasured
  })
 }
 function previewFallback(entry,status){
  for(const el of entry.targets){
   if(!el.isConnected||jobs.get(el)!==entry||el.classList.contains('waReady'))continue;
   if(status==='offline')el.dataset.waitOnline='';
   if(status==='expired'&&el.parentElement&&!el.classList.contains('waTile'))offerRecovery(el.parentElement,entry.params);
   el.classList.add('waNoPreview');
   el.querySelector('.waFallback')?.remove();
   const labels=stage.dir==='ltr'?{offline:'Waiting for connection',expired:'File expired',too_large:'Large file',missing:'No preview'}:
    {offline:'ממתינים לחיבור',expired:'הקובץ פג',too_large:'קובץ גדול',missing:'אין תצוגה מקדימה'};
   el.append(node('span','waFallback',labels[status]||inboxLabel('פתיחה','Open')))
  }
 }
 // An inbox row, header or profile can show the same mini. Keep weak
 // references on that cache generation only, including views opened
 // while detail is in flight. Fall back to a scan on older or busy hosts.
 function watchMini(cached,el){
  if(typeof WeakRef!=='function'||cached.views===null||!cached.upgrade&&!cached.views)return;
  const views=cached.views??=[];
  if(views.some(ref=>ref.deref()===el))return;
  if(views.length>=8)cached.views=null;
  else views.push(new WeakRef(el))
 }
 // Spend one of the existing three portrait slots on detail, only for
 // near-visible rows. Revision and cache identity guard every late result.
 async function sharpen(lane,key,entry,cached,local){
  lane.sharpening=true;lane.busy++;
  for(const el of entry.targets)watchMini(cached,el);
  if(local){entry.busy=true;entry.probedDetail=true}
  else cached.upgrade=false;
  try{
   const r=await ask('avatar',{...entry.params,...(local?{phase:'cached',flag:true}:{phase:'detail'})});
   if(local&&r.upgrade==='portrait')return; // Hosts without cached detail return the mini.
   if(!live||lane!==lanes.avatar||entry.revoked||lane.cache.get(key)!==cached)return;
   if(r.missing){
    cacheImage(lane,key,'',r.ttl||90);
    for(const el of glass.querySelectorAll('.face'))if(jobs.get(el)?.key===key)el.textContent=el.initial;
    return
   }
   if(r.mime!=='image/jpeg'||!r.bytes||r.bytes.length>174764||!r.ttl)return;
   const src='data:image/jpeg;base64,'+r.bytes;
   // Reuse only the current, known-small image behind this specific detail.
   // Both representations count toward the same cache size and lifetime.
   const miniSrc=cached.src.length<=16384&&cached.src!==src&&[...entry.targets].some(el=>{
    const img=el.firstElementChild;
    return img?.src===cached.src&&img.naturalWidth&&Math.max(img.naturalWidth,img.naturalHeight)<=144
   })?cached.src:'';
   cacheImage(lane,key,src,r.ttl,false,miniSrc);
   const sharp=lane.cache.get(key);
   sharp.sharp=true;sharp.stale=!!r.stale;
   if(local&&sharp.stale)entry.sharpMini=cached.src;
   const targets=new Set();
   // Only a successful upgrade can use this shortlist. Missing photos
   // and permission changes always invalidate every affected view.
   const views=cached.views?.map(ref=>ref.deref())||[...glass.querySelectorAll('.face'),...gate.querySelectorAll('.face')];
   for(const el of views){
    if(!el||!el.matches('.face')||!glass.contains(el)&&!gate.contains(el))continue;
    const job=jobs.get(el);
    if(job?.key===key&&el.querySelector('img.waPortrait'))targets.add(job)
   }
   for(const target of targets)fulfill(lane,key,target,src)
  }catch{}finally{
   if(local)entry.busy=false;
   lane.sharpening=false;lane.busy--;if(lane===lanes.avatar)pump('avatar')
  }
 }
 function pump(op){
  // Hold both cached and fresh thumbnails during keyboard travel. Reuse
  // the bounded cache and existing visibility queue, never a second copy.
  if(document.hidden||stage.imeSliding)return;
  const lane=lanes[op];
  for(const [key,entry] of lane.queue){
   if(entry.busy)continue;
   if(!live||entry.revoked||![...entry.targets].some(el=>el.isConnected&&jobs.get(el)===entry)){
    lane.queue.delete(key);continue
   }
   if(op==='preview'&&!automatic(entry)){skipPreview(lane,entry);continue}
   const cached=lane.cache.get(key);
   const offline=op==='avatar'&&glass.dataset.wa!=='online';
   if(op==='avatar'&&cached?.upgrade&&(!cached.stale||offline)&&cached.expires>Date.now()){
    if(!entry.mini){
     entry.mini=true;
     fulfill(lane,key,entry,cached.src);
     for(const el of entry.targets)visibleImages.observe(el)
    }
    if(![...entry.targets].some(el=>el.firstElementChild?.src===cached.src))continue;
    if(lane.sharpening||lane.busy>=lane.limit||offline&&entry.probedDetail)continue;
    // An offline miss leaves the visible mini queued for reconnect.
    if(!offline){
     lane.queue.delete(key);
     for(const el of entry.targets)visibleImages.unobserve(el)
    }
    sharpen(lane,key,entry,cached,offline);
    continue
   }
   if(cached?.expires>Date.now()&&!cached.stale||entry.failure){
    lane.queue.delete(key);
    for(const el of entry.targets)visibleImages.unobserve(el);
    if(entry.failure)previewFallback(entry,entry.failure);
    else{
     lane.cache.delete(key);lane.cache.set(key,cached);
     if(cached.src)fulfill(lane,key,entry,cached.src)
    }
    continue
   }
   if(entry.retryAt>Date.now())continue;
   // Look beyond the bounded first page without waiting on the socket.
   // A local miss never counts as an authoritative negative result.
   const local=op==='avatar'&&!entry.probed&&!cached?.src&&(offline||hasAvatars);
   // One independent local read can pass three slow downloads, even
   // while scrolling. No new worker or per-row timer is needed.
   if(local?lane.reading:offline||lane.busy>=lane.limit)continue;
   // Android has two thumbnail workers but only one full-video decoder.
   // Leave the second worker free for small previews as the user scrolls.
   if(entry.frame&&lane.framing)continue;
   if(entry.frame)lane.framing=true;
   if(local){entry.probed=true;lane.reading=true}
   else{
    lane.busy++;
    // Track exits until the preview response lands. Offscreen tiles may
    // still reuse the small response later, without decoding it now.
    if(op==='avatar')for(const target of entry.targets)visibleImages.unobserve(target)
   }
   entry.busy=true;
   const request={...entry.params};
   if(local)request.phase='cached';
   if(op==='preview'){
    if(entry.version)request.before=entry.version;
    if(!host?.desktop&&!entry.frame)request.flag=true
   }
   ask(op,request).then(r=>op==='preview'&&r.canFrame?framePreview(r,entry):r)
    .catch(()=>({error:'decode'})).then(r=>{
    if(lane!==lanes[op])return;
    if(entry.frame)lane.framing=false;
    if(local)lane.reading=false;else lane.busy--;
    entry.busy=false;
    if(entry.revoked||lane.queue.get(key)!==entry){pump(op);return}
    if(op==='preview'&&!automatic(entry)){skipPreview(lane,entry);pump(op);return}
    // Older hosts return canFrame on a failed extraction too. Only retry
    // when the host explicitly deferred, once, through the visibility queue.
    if(op==='preview'&&request.flag&&r.canFrame&&r.deferredFrame===true){
     entry.frame=true;pump(op);return
    }
    // A suspended fallback isn't a missing poster. Leave the visible
    // request queued for resumeImages instead of caching a failure.
    if(op==='preview'&&!r.bytes&&(entry.frame||r.canFrame)&&(stage.imeSliding||document.hidden))return;
    // A fast tap can decode the full file before the inline preview replies.
    if(op==='preview'&&lane.cache.get(key)?.original&&lane.cache.get(key)!==cached){
     if(stage.imeSliding||document.hidden)return;
     for(const el of entry.targets)visibleImages.unobserve(el);
     lane.queue.delete(key);pump(op);return
    }
    const src=/^image\/(jpeg|png|webp)$/.test(r.mime)&&r.bytes?.length<(r.source==='sticker'?700000:400000)?'data:'+r.mime+';base64,'+r.bytes:'';
    if(local){
     if(src&&!r.error){
      cacheImage(lane,key,src,r.ttl||300);
      lane.cache.get(key).upgrade=r.upgrade==='portrait';
      if(r.stale){
       lane.cache.get(key).stale=true;
       fulfill(lane,key,entry,src)
      }
     }
    }else if(op==='avatar'&&r.missing){
     cacheImage(lane,key,'',r.ttl||90);
     for(const el of glass.querySelectorAll('.face')){
      if(jobs.get(el)?.key===key&&el.firstElementChild)el.textContent=el.initial
     }
    }else if(op==='avatar'&&cached?.src&&(!src||r.stale)){
     // Keep an authorized photo on transient failure. The heartbeat only
     // retries visible rows, with the native backoff and no per-row timer.
     entry.retryAt=Date.now()+1000*(r.ttl||12);
     for(const el of entry.targets)visibleImages.observe(el)
    }else if(!r.error&&(src||op==='avatar')){
     if(op==='avatar'&&cached?.sharp&&src&&entry.sharpMini===src){
      // Revalidation of the same mini should never flash a softer image.
      cached.expires=Date.now()+1000*r.ttl;cached.stale=false
     }else{
      cacheImage(lane,key,src,r.ttl||(src?300:30),op==='preview'&&r.source==='photo');
      if(op==='avatar'&&src){entry.mini=false;lane.cache.get(key).upgrade=r.upgrade==='portrait'}
     }
     if(op==='preview'&&['detail','original'].includes(r.upgrade))lane.cache.get(key).upgrade=r.upgrade
    }
    else if(op==='preview')entry.failure=r.status||'unknown';
    else lane.queue.delete(key);
    if(stage.imeSliding||document.hidden){
     for(const el of entry.targets)if(el.isConnected&&jobs.get(el)===entry)visibleImages.observe(el)
    }
    pump(op)
   })
  }
 }
 // Only visible or near-visible rows may enter the queue. Keep observing
 // queued targets until dispatch so a fling can withdraw work before it starts.
 function withdraw(el){
  const job=jobs.get(el);if(!job)return;
  const lane=lanes[job.op];
  job.targets.delete(el);
  if(!job.busy&&!job.targets.size&&lane.queue.get(job.key)===job)lane.queue.delete(job.key)
 }
 const visibleImages=new IntersectionObserver(entries=>{
  for(const {target:el,isIntersecting} of entries){
   if(!live||!el.isConnected)continue;
   const job=jobs.get(el);if(!job)continue;
   const {op,key,params,version}=job,lane=lanes[op];
   if(!isIntersecting){withdraw(el);continue}
   const entry=lane.queue.get(key)||{op,key,params,version,meta:job.meta,targets:new Set()};
   entry.targets.add(el);jobs.set(el,entry);
   if(!entry.busy)lane.queue.set(key,entry);
   else if(op==='avatar')visibleImages.unobserve(el)
  }
  // Process exits and arrivals together, before occupying a network slot.
  pump('preview');pump('avatar')
 },{rootMargin:'120px'});
 function lazyImage(el,op,params,version=0,deferDetail=false,post={}){
  // A portrait revision can arrive while the old request is still queued.
  visibleImages.unobserve(el);withdraw(el);
  const key=JSON.stringify([params,version]);
  const meta=op==='preview'?{kind:post.kind,mine:post.mine,size:post.size}:null;
  jobs.set(el,{op,key,params,version,meta,targets:new Set()});
  // Restore actions immediately. Measured history rows can reuse this cache
  // from the visibility queue. Keep early decode for unknown dimensions
  // (to settle layout) and independent library tiles.
  if(op==='preview'&&!stage.imeSliding){
   const cached=lanes.preview.cache.get(key);
   if(cached?.src&&cached.expires>Date.now()){
    if(cached.original||cached.opened)showOriginal(el,cached.opened);
    if(el.hasAttribute('data-unmeasured')||el.classList.contains('waTile')){
     const job=jobs.get(el);job.targets.add(el);
     fulfill(lanes.preview,key,job,cached.src);return
    }
   }
  }
  const seed=op==='avatar'&&lanes.avatar.cache.get(key);
  if(!stage.imeSliding&&seed?.src&&seed.expires>Date.now()){
   jobs.get(el).targets.add(el);
   const img=seed.ready||new Image();delete seed.ready;
   img.alt='';img.className='waPortrait';
   img.onerror=()=>{
    if(img.parentElement!==el)return;
    const current=lanes.avatar.cache.get(key);
    if(current?.src===img.src||current?.miniSrc===img.src)evict(lanes.avatar,key);
    el.textContent=el.initial;visibleImages.observe(el)
   };
   // Keep the first screen and profile views sharp on a warm rebuild.
   // More distant rows can start with the same mini as on cold launch.
   const compact=deferDetail&&seed.miniSrc;
   watchMini(seed,el);
   if(!img.src)img.src=compact||seed.src;
   el.replaceChildren(img);if(!compact&&!seed.stale&&!seed.upgrade)return
  }
  visibleImages.observe(el)
 }
 // Keep faces present even during a rapid native scroll. Only swap back
 // to an already decoded mini far outside a settled WebView viewport.
 // Key by the mounted detail so revocation cannot revive an old portrait.
 const miniatures=new WeakMap(),distantFaces=new Set();
 let portraitTimer=0;
 const portraitMargin=new IntersectionObserver(entries=>{
  for(const {target:el,isIntersecting} of entries){
   if(isIntersecting||!miniatures.has(el.firstElementChild))distantFaces.delete(el);
   else distantFaces.add(el)
  }
  clearTimeout(portraitTimer);
  if(distantFaces.size>8)portraitTimer=setTimeout(releaseFaces,1000)
 },{root:box,rootMargin:'1450px 0px'});
 function forgetMini(el){
  portraitMargin.unobserve(el);distantFaces.delete(el);
  if(!distantFaces.size)clearTimeout(portraitTimer)
 }
 function releaseFaces(){
  clearTimeout(portraitTimer);
  if(!distantFaces.size||!live||document.hidden||stage.imeSliding||glass.classList.contains('thread')||
    box.hasAttribute('data-platform-paint'))return;
  const area=box.getBoundingClientRect(),ready=[];
  if(!area.height)return;
  for(const el of distantFaces){
   const job=jobs.get(el),mini=miniatures.get(el.firstElementChild);
   if(!chatRows.contains(el)||job?.op!=='avatar'||job.revoked||!mini){forgetMini(el);continue}
   if(mini.parentElement||job.busy)continue;
   const r=el.getBoundingClientRect();
   if(r.height&&(r.bottom<area.top-850||r.top>area.bottom+850))ready.push(el)
  }
  for(const el of ready){
   const mini=miniatures.get(el.firstElementChild);forgetMini(el);
   mini.classList.remove('waFading');el.replaceChildren(mini);
   visibleImages.observe(el)
  }
 }
 // A cache eviction cannot release an image still mounted in a long thread.
 // Keep a wide margin on both sides plus a few recently departed posters.
 // Only crossings feed this queue. No scroll listener or per-tile timers.
 const distantPosters=new Map(),posterBatch=12;
 let reclaimTimer=0;
 const posterMargin=new IntersectionObserver(rows=>{
  const now=performance.now();
  for(const {target:el,isIntersecting} of rows){
   if(isIntersecting||!stream.contains(el)||!el.classList.contains('waReady'))distantPosters.delete(el);
   else distantPosters.set(el,now)
  }
  scheduleReclaim()
 },{root:stream,rootMargin:'1400px 0px'});
 function scheduleReclaim(){
  if(!reclaimTimer&&distantPosters.size>posterBatch&&live&&!document.hidden&&!stage.imeSliding)
   reclaimTimer=setTimeout(reclaimPosters,900)
 }
 function untrackPoster(el){
  posterMargin.unobserve(el);distantPosters.delete(el);
  if(!distantPosters.size&&reclaimTimer){clearTimeout(reclaimTimer);reclaimTimer=0}
 }
 function releasePoster(el,img,job){
  untrackPoster(el);
  detailObserver.unobserve(el);withdraw(el);
  if(!job.targets.size&&detailQueue.get(job.key)===job)detailQueue.delete(job.key);
  img.remove();el.classList.remove('waReady');visibleImages.observe(el)
 }
 function reclaimPosters(){
  reclaimTimer=0;
  if(distantPosters.size<=posterBatch||!live||document.hidden||stage.imeSliding)return;
  // Once over budget, leave up to half a batch in reserve. A single
  // additional crossing should not immediately start another sweep.
  const limit=Math.min(posterBatch,distantPosters.size-posterBatch/2),cutoff=performance.now()-800;
  const bounds=stream.getBoundingClientRect(),ready=[];
  let pending=false;
  for(const [el,since] of distantPosters){
   if(since>cutoff){pending=true;break}
   const job=jobs.get(el),img=el.querySelector('.waThumb');
   if(!img||!stream.contains(el)||job?.op!=='preview'||job.revoked){untrackPoster(el);continue}
   if(job.busy||job.params.id===viewerKey||el.matches(':active,:focus-within,[data-unmeasured]')||
      el.closest('.post.picked')||el.closest('.post')?.querySelector('[aria-busy=true]'))continue;
   // The reader may have reversed before the next intersection delivery.
   const rect=el.getBoundingClientRect();
   if(rect.height&&rect.bottom>=bounds.top-120&&rect.top<=bounds.bottom+120)continue;
   ready.push({el,img,job});
   if(ready.length===limit)break
  }
  for(const {el,img,job} of ready)releasePoster(el,img,job);
  if(ready.length||pending)scheduleReclaim()
 }
 function resumeImages(){
  if(!document.hidden&&live){pump('preview');pump('avatar');refine();scheduleReclaim()}
 }
 stage.addEventListener('imeend',()=>{
  if(stage.imeSliding)return;
  if(active?.wa)historyTop=stream.scrollTop;
  resumeImages()
 });
 document.addEventListener('visibilitychange',resumeImages);
 function automatic(entry){return mediaStorage.whatsapp(entry.params.jid,entry.meta||{})}
 function skipPreview(lane,entry){
  lane.queue.delete(entry.key);
  for(const el of entry.targets){
   visibleImages.unobserve(el);
   el.dataset.manualPreview=''
  }
  previewFallback(entry,'manual')
 }
 // Cache hits already respect expiry. Release the references even if
 // nobody revisits that row, using one timer for the entire bounded cache.
 let expiryTimer;
 function expirePreviews(){
  clearTimeout(expiryTimer);
  const lane=lanes.preview,now=Date.now(),limit=mediaStorage.lifetime();
  let next=Infinity;
  for(const [key,entry] of lane.cache){
   entry.expires=Math.min(entry.expires,entry.born+limit);
   if(entry.expires<=now)evict(lane,key);
   else next=Math.min(next,entry.expires)
  }
  if(Number.isFinite(next))expiryTimer=setTimeout(expirePreviews,next-now)
 }
 function refreshMediaRules(){
  expirePreviews();
  for(const el of stream.querySelectorAll('[data-manual-preview]')){
   const job=jobs.get(el);
   if(job&&!job.revoked&&automatic(job)){
    delete el.dataset.manualPreview;
    el.classList.remove('waNoPreview');el.querySelector('.waFallback')?.remove();
    visibleImages.observe(el)
   }
  }
  pump('preview')
 }
 function previewBytes(){
  // Encoded payload only. Never estimate heap usage from base64 characters.
  let bytes=0;
  for(const {src} of lanes.preview.cache.values()){
   if(src)bytes+=(src.length-src.indexOf(',')-1)*3/4-(src.endsWith('==')?2:src.endsWith('=')?1:0)
  }
  return Math.floor(bytes)
 }
 function clearPreviewCache(){
  clearTimeout(expiryTimer);lanes.preview.cache.clear();lanes.preview.size=0
 }
 function trimImages(){
  releaseFaces();
  for(const lane of Object.values(lanes)){lane.cache.clear();lane.size=0}
  // A mounted data URL retains its bytes even after cache eviction. Keep
  // the viewport and its margin warm, and leave measured tile sizes intact.
  const bounds=stream.getBoundingClientRect(),distant=[];
  for(const el of stream.querySelectorAll('.waPreview,.waDocImage')){
   const job=jobs.get(el);
   if(job?.op!=='preview'||job.revoked||job.params.id===viewerKey)continue;
   const img=el.querySelector('.waThumb');
   if(!img){
    // A decode may still be waiting on the cache entry just evicted.
    if(!el.classList.contains('waNoPreview')&&!lanes.preview.queue.has(job.key))visibleImages.observe(el);
    continue
   }
   const r=el.getBoundingClientRect();
   if(!r.height||r.bottom<bounds.top-120||r.top>bounds.bottom+120)distant.push({el,img,job})
  }
  for(const {el,img,job} of distant)releasePoster(el,img,job)
 }
 const releasedImages=new MutationObserver(changes=>{
  for(const change of changes)for(const removed of change.removedNodes){
   if(removed.nodeType!==1||removed.isConnected)continue;
   const detach=el=>{
    if(el.classList.contains('waPreview'))window.telegramMedia?.unwatch(el);
    visibleImages.unobserve(el);detailObserver.unobserve(el);
    const job=jobs.get(el);
    if(job?.op==='preview')untrackPoster(el);
    if(job?.op==='avatar')forgetMini(el);
    if(job&&detailQueue.get(job.key)===job)detailQueue.delete(job.key);
    withdraw(el);jobs.delete(el)
   };
   if(jobs.has(removed)||removed.classList.contains('waPreview'))detach(removed);
   removed.querySelectorAll('.face,.waPreview,.waTile').forEach(detach)
  }
 });
 for(const root of [glass,gate])releasedImages.observe(root,{childList:true,subtree:true});
 function portrait(t,el,deferDetail=false){
  if(live&&t.jid){el.initial=el.textContent;lazyImage(el,'avatar',{jid:t.jid},0,deferDetail)}
 }
 function portraitsChanged(revision,changed){
  if(revision===avatarRev)return;
  // Only a contiguous, scoped change is safe to apply selectively. Privacy,
  // account changes and missed revisions still invalidate everything.
  const affected=revision===avatarRev+1&&Array.isArray(changed)&&changed.length&&
   changed.every(jid=>typeof jid==='string'&&jid)?new Set(changed):null;
  avatarRev=revision;
  if(!affected)resetLane('avatar');
  else{
   // Voice portraits use opaque aliases. A revision names the real JIDs,
   // so retire aliases too, including detached and in-flight entries.
   const lane=lanes.avatar;
   for(const collection of [lane.cache,lane.queue])for(const key of collection.keys()){
    const jid=JSON.parse(key)[0].jid;
    if(jid==='self'||jid?.startsWith('voice:'))affected.add(jid)
   }
  }
  if(affected)for(const jid of affected){
   const lane=lanes.avatar,key=JSON.stringify([{jid},0]),job=lane.queue.get(key);
   if(job){job.revoked=true;lane.queue.delete(key)}
   evict(lane,key)
  }
  for(const root of [glass,gate])root.querySelectorAll('.face').forEach(el=>{
   const entry=jobs.get(el);
   if(entry?.op!=='avatar')return;
   const jid=entry.params.jid;
   if(affected&&jid!=='self'&&!jid.startsWith('voice:')&&!affected.has(jid))return;
   forgetMini(el);entry.revoked=true;el.textContent=el.initial;
   if(!entry.cachedOnly)lazyImage(el,'avatar',entry.params)
  })
 }
 const viewer=by('picture'),still=viewer.querySelector('img'),blank=still.src;
 MEDIA_CONTROLS
 function dismissMedia(){
  if(!viewerKey)return;
  viewerKey=null;gallery.reset();
  const video=viewer.querySelector('video');
  if(video){video.pause();video.removeAttribute('src');video.load();video.remove()}
  still.onload=still.onerror=null;still.hidden=false;still.src=blank;
  by('closePicture').setAttribute('aria-label','סגירת התמונה')
 }
 new MutationObserver(()=>{if(viewer.hidden){window.waPlayback.closeViewer();dismissMedia()}}).observe(viewer,{attributes:true,attributeFilter:['hidden']});
 function duration(seconds){
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
 }
 function offerRecovery(bubble,params){
  if(bubble.querySelector('.waRecover'))return;
  const retry=button(inboxLabel('בקשת מדיה מחדש מהטלפון','Request media from phone'),async e=>{
   e.stopPropagation();retry.disabled=true;
   const result=await ask('recover',params);
   if(!retry.isConnected||active?.jid!==params.jid)return;
   retry.disabled=!!result.requested;
   if(result.requested){retry.textContent=inboxLabel('בקשת המדיה נשלחה','Media requested');schedule(250)}
   else notice(result.status==='offline'?inboxLabel('יש להתחבר ל־WhatsApp','Connect to WhatsApp'):inboxLabel('לא ניתן לחדש את המדיה כרגע','Media recovery unavailable'))
  },'waRecover');
  preserveMediaPosition(bubble,()=>bubble.append(retry))
 }
 const previewMoves=new WeakMap();
 function media(p,bubble){
  if(p.sender)bubble.append(node('strong','waSender',p.sender));
  if(p.shared)return sharedItems(p,bubble);
  if(p.kind==='file')return window.waDocument.render(p,bubble,ask,lazyImage,offerRecovery,fitMedia);
  if(p.kind==='unavailable'||p.kind==='deleted')bubble.classList.add('waUnavailable');
  if(p.kind==='unavailable'){
   const legacy=p.reason==='missing_history';
   p.caption=legacy?'תוכן ההודעה חסר בהיסטוריה שסונכרנה':'סוג ההודעה עדיין לא נתמך בג׳יני';
   if(legacy&&p.hasPeer!==false){
    const retry=button('בקשה מהטלפון',async e=>{
     e.stopPropagation();retry.disabled=true;
     const result=await ask('recover',{jid:p.jid,id:p.id});
     if(!retry.isConnected||active?.jid!==p.jid)return;
     retry.disabled=!!result.requested;
     if(result.requested){retry.textContent='הבקשה נשלחה';schedule(250)}
     else notice(result.status==='offline'?'יש להתחבר ל־WhatsApp':'לא ניתן לשחזר את ההודעה כרגע')
    },'waRecover');bubble.append(retry)
   }
  }
  const stickerVideo=p.telegram&&p.kind==='sticker'&&p.sourceType==='video';
  const gif=p.kind==='video'&&p.gif===true||stickerVideo;
  const label=gif?'GIF':({photo:'תמונה',video:'סרטון',sticker:'מדבקה'})[p.kind];
  const video=p.kind==='video'||stickerVideo,params={jid:p.jid,id:p.id};
  const local=p.direct?'/genie-direct/'+p.token:null;
  if(p.kind==='audio')return window.waPlayback.render(p,bubble,ask,()=>offerRecovery(bubble,params),local);
  if(!label)return;
  bubble.classList.add('waVisual');
  const existing=previewMoves.get(p);
  if(existing){
   previewMoves.delete(p);
   existing.querySelector('.waMediaMeta>.stamp')?.remove();
   bubble.append(existing)
  }else bubble.append(visualPreview(p,label,gif,video,params,local))
 }
 function visualPreview(p,label,gif,video,params,local){
  // Reuse a sharper poster after an explicit open, without another download.
  // Never replace an animated sticker with a flattened frame.
  function frame(media,retry=0,info){
   const entry=jobs.get(key),lane=lanes.preview;
   if(p.telegram&&p.spoiler||!media.isConnected||!key.isConnected||viewer.hidden||viewerKey!==p.id)return;
   if(!p.telegram&&(!entry||entry.revoked||!live))return;
   const w=video?media.videoWidth:media.naturalWidth,h=video?media.videoHeight:media.naturalHeight;
   if(!w||!h)return;
   if(!retry)info=markOpened(key,media);
   if(p.animated||video&&!p.telegram&&lane.cache.get(entry.key)?.original)return;
   const old=key.querySelector('.waThumb'),scale=Math.min(1,(p.telegram?384:768)/Math.max(w,h));
   if(!video&&old&&old.naturalWidth*old.naturalHeight>=w*h*scale*scale)return;
   try{
    // Sample the viewer as it plays. Never seek it or start another decoder.
    if(video&&blankVideoFrame(media)){
     // A paused seek can deliver its last timeupdate before loadeddata.
     // Give the compositor one frame before waiting for playback to move.
     if(!retry&&media.paused&&!media.seeking&&media.readyState>=2){
      requestAnimationFrame(()=>frame(media,1,info));return
     }
     if(retry<5){
      const next=Math.min(media.duration*.9,.2*2**retry);
      media.ontimeupdate=()=>{
       if(media.currentTime<next||media.seeking||media.readyState<2)return;
       media.ontimeupdate=null;
       frame(media,retry+1,info)
      }
     }
     return
    }
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    canvas.getContext('2d').drawImage(media,0,0,canvas.width,canvas.height);
    const type=p.kind==='sticker'?'image/webp':'image/jpeg';
    let src=canvas.toDataURL(type,.86);
    if(src.length>349560)src=canvas.toDataURL(type,.68);
    if(src.length>349560)return;
    if(p.telegram){
     window.telegramMedia.sharpen(key,src,resolveMediaSize);
     return
    }
    entry.targets.add(key);delete entry.failure;
    cacheImage(lane,entry.key,src,300,true);
    lane.cache.get(entry.key).opened=info;
    fulfill(lane,entry.key,entry,src)
   }catch{}
  }
  function present(src,fail,transfer){
   dismissMedia();viewerKey=p.id;
   if(video){
    const player=node('video','waMedia');
    player.controls=player.playsInline=true;player.poster=key.querySelector('img:not(.waBlank)')?.src||'';
    if(gif){
     player.defaultMuted=player.muted=true;
     player.loop=!matchMedia('(prefers-reduced-motion: reduce)').matches
    }
    player.onclick=e=>e.stopPropagation();player.onerror=()=>{if(player.isConnected)fail()};
    player.onloadeddata=()=>frame(player);
    still.hidden=true;viewer.append(player);player.src=src;player.play().catch(()=>{})
   }else{
    still.onload=()=>frame(still);still.onerror=fail;still.src=src
   }
   const save=p.telegram?(p.kind==='sticker'?null:{id:p.id,telegram:p.telegram,blob:transfer}):
    local?{id:p.id,direct:p.token}:transfer&&p.thumbRev&&p.kind!=='sticker'?{...params,before:p.thumbRev,transfer}:null;
   viewer.hidden=false;gallery.open(key,video,save);
   by('closePicture').setAttribute('aria-label',inboxLabel('סגירת '+label,'Close media'));
   by('closePicture').focus({preventScroll:true})
  }
  async function legacy(){
   // Legacy records without a complete authenticated file descriptor.
   const session=opening;
   const r=await ask('media',params);
   if(session!==opening||!live||!key.isConnected||active?.jid!==p.jid)return;
   if(r.status==='expired'||!r.bytes||!(/^(image\/(jpeg|webp|png)|video\/mp4)$/.test(r.mime)))return {status:r.status};
   return {src:'data:'+r.mime+';base64,'+r.bytes}
  }
  const key=button('',e=>{
   e.stopPropagation();
   const recover=()=>offerRecovery(key.closest('.bubble'),params);
   return window.waPlayback.start(key,{...params,before:p.thumbRev},ask,recover,{
    open:present,local,telegram:p.telegram,legacy:p.streamMedia?null:legacy,
    close(){if(viewerKey===p.id){viewer.hidden=true;dismissMedia()}}
   })
  },'waPreview');
  key.setAttribute('aria-label','פתיחת '+label);
  const mediaName=stage.dir==='ltr'?(gif?'GIF':video?'video':'photo'):label;
  if(p.kind==='sticker'){
   key.style.aspectRatio='1';key.classList.add('waSticker');
   key.setAttribute('aria-label',inboxLabel('פתיחת מדבקה','Open sticker'));
   if(p.animated&&!matchMedia('(prefers-reduced-motion: reduce)').matches)key.dataset.animated=''
  }
  else{
   key.dataset.mediaState='preview';
   key.dataset.openLabel=(stage.dir==='ltr'?'Open ':'פתיחת ')+mediaName;
   key.setAttribute('aria-label',key.dataset.openLabel);
   if(p.width>0&&p.height>0)fitMedia(key,p.width,p.height);
   else{key.style.aspectRatio='1.5';key.dataset.unmeasured=''}
  }
  const center=node('span',video?'waPlay':'waPhoto');center.append(iconEl(video?'notePlay':'photo'));
  key.append(center);
  if(p.kind!=='sticker'){
   const meta=node('span','waMediaMeta');
   const bytes=Number.isSafeInteger(p.size)&&p.size>0?p.size:0;
   if(!local&&(bytes||p.streamMedia)){
    const size=bytes>=1048576?Number((bytes/1048576).toFixed(1))+' MB':bytes?Math.ceil(bytes/1024)+' KB':'';
    const fetch=node('span','waFetch');
    fetch.append(iconEl('waSaveVisual'));
    if(size)fetch.append(size);
    meta.append(fetch);
    key.setAttribute('aria-label',(stage.dir==='ltr'?'Download and open ':'הורדה ופתיחה של ')+mediaName+(size?', '+size:''))
   }
   if(video){
    const quality=node('span','waQuality','HD');quality.hidden=true;
    if(!gif)meta.append(quality);
    meta.append(node('span','waLength',gif?'GIF':p.seconds?duration(p.seconds):label))
   }
   key.append(meta)
  }
  if(p.telegram){
   window.telegramMedia.preview(key,p.telegram,resolveMediaSize)
  }else if(local){
   // Direct files are already verified and stored. Decode a small poster
   // near the viewport and open the original only on request.
   showOriginal(key,{hd:Math.min(p.width,p.height)>=720});
   const img=new Image();img.alt='';img.className='waThumb';img.loading='lazy';img.decoding='async';
   img.onload=()=>{
    resolveMediaSize(key,img);
    key.classList.add('waReady')
   };
   img.onerror=()=>img.remove();
   img.src=local+(p.kind==='sticker'?'':'/preview');
   key.prepend(img)
  }else lazyImage(key,'preview',params,p.thumbRev,false,p)
  return key
 }
 // Keep the same header during the exit slide. The room becomes inert on
 // close, and its call targets are rebound before the next chat appears.
 function callKey(id,symbol,run){
  const key=button('',()=>{
   if(by('room').inert||by('room').hasAttribute('data-recording')||glass.hasAttribute('data-picking'))return;
   if(key.dataset.blocked)return notice(key.dataset.blocked);
   if(!active?.wa||!live||window.chatFeeds?.external()||call||dialing)return;
   if(lastCall)return callSurface.resume();
   run(active)
  },'icon');
  key.id=id;key.hidden=true;key.innerHTML=graphic(symbol);by('star').before(key);
  return key
 }
 const videoKey=callKey('waVideoDial','waVideo',t=>host.videoApp(t.group||t.jid?.endsWith('@g.us')?'':t.jid));
 const dialKey=callKey('waDial','waPhone',dial),groupDialKey=callKey('waGroupDial','waPhone',dial);
 bindWhatsAppTap?.(dialKey,()=>active?.wa&&{op:'dial',jid:active.jid});
 if(bindWhatsAppTap){
  const textIntent=()=>{
   if(!live||!active?.wa||draft.readOnly||by('send').disabled||window.chatFeeds?.external())return;
   const tags=tagging.ready(active);
   return {op:tags.length?'sendMention':'send',jid:active.jid,text:draft.value.trim(),id:replyTarget?.id||undefined,
    ...(tags.length?{tags}:{})}
  };
  bindWhatsAppTap(by('send'),textIntent);
  bindWhatsAppTap(draft,e=>e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&textIntent(),'keydown')
 }
 function callHeader(t){
  const wa=t.wa&&live&&!window.chatFeeds?.external(),group=!!(t.group||t.jid?.endsWith('@g.us'));
  by('roomMore').parentElement.classList.add('waHeader');
  by('roomMore').setAttribute('aria-label',inboxLabel('אפשרויות לשיחה','Chat options'));
  // An initial video call opens the installed client. The in-call
  // upgrade flow is distinct, and video must never silently dial audio.
  const video=wa&&typeof host?.videoApp==='function';
  videoKey.hidden=false;dialKey.hidden=group;groupDialKey.hidden=!group;
  videoKey.setAttribute('aria-label',video?inboxLabel('פתיחת WhatsApp לשיחת וידאו','Open WhatsApp for a video call'):inboxLabel('שיחת וידאו','Video call'));
  chatControls.explain(videoKey,!video&&inboxLabel('שיחות וידאו אינן זמינות כאן','Video calls are unavailable here'));
  const voice=group?groupDialKey:dialKey;
  voice.setAttribute('aria-label',!wa?inboxLabel('שיחה קולית','Voice call'):group?inboxLabel('שיחה קולית קבוצתית ב־WhatsApp','WhatsApp group voice call'):inboxLabel('שיחה קולית ב־WhatsApp','WhatsApp voice call'));
  chatControls.explain(voice,!wa&&inboxLabel('שיחות קוליות אינן זמינות בערוץ הזה','Voice calls are unavailable on this platform'))
 }
 LINKED_CALLS
 CATCH_UP
 SHARED_ITEMS
 POLL_SURFACE
 STATUS_VIEW
 CONTACTS_SURFACE
 STICKER_SHELF
 CHANNELS_SURFACE
 FIND_SURFACE
 QUOTE_JUMPS
 PINNED_MESSAGES
 GROUP_SURFACE
 NEW_GROUP_VIEW
 function menuItems(includeStyle=true){
  if(!host&&!preview&&window.GenieHost)return [];
  if(!live)return [['waPhone','Continue with WhatsApp',()=>{enabled=true;intro()}]];
  const alerts=host?.alertsEnabled?[['waAlert',host.alertsEnabled()?inboxLabel('כיבוי התראות ברקע','Turn off background notifications'):inboxLabel('הפעלת התראות ברקע','Turn on background notifications'),async()=>{
   const result=await ask('alertSettings');
   if(result.error==='cancelled')return;
   notice(result.error?inboxLabel('יש לאשר התראות עבור ג׳יני בהגדרות Android','Allow Genie notifications in Android settings'):host.alertsEnabled()?inboxLabel('התראות Genie Chat פעילות','Genie Chat notifications are on'):inboxLabel('ההתראות כובו','Notifications are off'))
  }]]:[];
  if(host?.takeAlert&&window.geniePermissions)alerts.push(['waAlert',inboxLabel('התראות WhatsApp','WhatsApp alerts'),()=>window.geniePermissions.open()]);
  if(includeStyle&&host?.notificationOptions)alerts.unshift(['waAlert',stage.dir==='ltr'?'Notification style and sounds':'סגנון וצלילי התראות',()=>host.notificationOptions(stage.dir==='ltr')]);
  return [['search',inboxLabel('חיפוש בכל ההודעות','Search all messages'),()=>findLibrary()],['statusFeed',stage.dir==='ltr'?'Status':'סטטוס',openStatus],['waChannels',stage.dir==='ltr'?'Channels':'ערוצים',openChannels],['people',inboxLabel('קבוצה חדשה','New group'),openGroupCreator],...alerts,...(glass.dataset.wa==='offline'?[['waPhone',inboxLabel('חיבור מחדש','Reconnect'),()=>ask('retry')]]:[]),['waPhone',inboxLabel('ניתוק WhatsApp','Disconnect WhatsApp'),logout]]
 }
 function back(){
  if(!screen)return false;
  if(screen==='conference'){dismiss();return true}
  if(screen==='newGroup'){creator?.back();return true}
  if(screen==='calling'){callSurface.back();return true}
  if(screen==='connected')return true;
  event('wa_back');
  if(['pairing','code','qrRetry'].includes(screen))stopPair(false);
  else if(['preview','loading','options','number'].includes(screen)){attempt++;intro()}
  else if(stage.classList.contains('in-chat'))dismiss();
  else if(host)window.GenieHost?.leaveChatTask?.();else dismiss();
  return true
 }
 if(preview&&!host||host?.desktop)queueMicrotask(start);
 // A foreground Save as gesture reuses the validated playback file and
 // normal document picker. Never fetch a batch or displace active playback.
 let copying=false;
 async function saveSelectedMedia(p,button,valid,event){
  if(!event?.isTrusted||event.currentTarget!==button)return;
  if(copying||window.waPlayback.busy)return notice(inboxLabel('סיימו את ההשמעה או ההעתקה תחילה','Finish playback or copying first'));
  if(!valid()||!p.thumbRev||!p.streamMedia||!['photo','video'].includes(p.kind)||!active?.posts.includes(p))return;
  const account=attempt,params={jid:p.jid,id:p.id,before:p.thumbRev};
  const current=()=>live&&attempt===account&&valid()&&!document.hidden&&active?.jid===p.jid&&active.posts.includes(p);
  let token;
  copying=true;
  try{
   if(!current())return;
   const result=await ask('openVisual',params);
   if(!/^[A-Z2-7]{26,64}$/.test(result.token))throw Error();
   token=result.token;
   while(current()){
    const r=await ask('pollAudio',{id:token});
    if(!current())break;
    if(r.status==='ready'){
     if(!Number.isSafeInteger(r.size)||r.size<=0||p.size&&r.size!==p.size)throw Error();
     return await window.waDocument.saveVisual(button,{...params,transfer:token},ask,current,button)
    }
    if(r.status!=='loading')throw Error();
    await new Promise(resolve=>setTimeout(resolve,350))
   }
  }catch{if(current())notice(inboxLabel('לא ניתן לשמור עותק','Couldn’t save a copy'))}
  finally{if(token)ask('closeAudio',{id:token});copying=false}
 }
 return {start,back,refreshCallStrip:callSurface.refresh,reading:jid=>active?.wa&&active.jid===jid&&!active.historical&&glass.dataset.page==='chat'&&glass.classList.contains('thread')&&stage.classList.contains('in-chat'),trimImages,previewBytes,clearPreviewCache,refreshMediaRules,saveSelectedMedia,quotes,dates,createPoll,renderPoll,renderQuickReplies,directPolls,stickers,rememberDraft,pendingText,holdSubmittedDraft,callsPanel,findLibrary,groupProfile,get live(){return live},get visualOnce(){return live&&visualOnce},get rows(){return rows},get query(){return query},menuItems,decorate,contactNames,bind,send,media,fitMedia,portrait,dial,open:openLinked,workOn,workBadge:workStatus.decorate,
  beginUpload,cancelInboxOpen,callHeader,activity:chatActivity,
  transferDraft,openPhone:(button,phone,t)=>selectContact(button,{phone},t),
  get loadMoreContacts(){return live&&more&&!query&&!inboxQuery()?()=>refresh(true):null},
  get draftScope(){return live&&workStatus.account?draftScope:null},
  get archiveOwner(){return live?workStatus.account:null},
  async sharePlace(t,place){
   if(!live||t!==active||!t.wa)return {error:'changed'};
   const result=await ask('sendPlace',{jid:t.jid,place});
   if(!result.error&&live)changed();
   return result
  },
  async shareCard(t,person){
   if(!live||t!==active||!t.wa)return {error:'changed'};
   if(!person)return ask('addressBook');
   const params={jid:t.jid,id:person.jid,text:person.name};
   if(new TextEncoder().encode(JSON.stringify({op:'sendContact',...params})).length>100000)return {error:'changed'};
   const result=await ask('sendContact',params);
   if(!result.error&&live)changed();
   return result
  },
  async action(t,op,params={}){
   if(op==='refreshButtons'&&live&&t===active&&t?.wa&&params.id){
    const result=await ask(op,{jid:t.jid,id:params.id});
    if(live&&t===active&&result.requested){
     awaitingButtons={id:params.id,until:Date.now()+30000};
     changed()
    }
    return result
   }
   if(!live||!t?.wa||!['reactionPeople','receiptPeople','sendReadReceipt','forwardMedia','upload','uploadPart','uploadVisualOnce','uploadVisualPart','uploadCancel','hide','pin','chatmute','star','react','revise','revoke','send','seen','archive','fav'].includes(op))return {error:'invalid'};
   if(op==='archive'&&t.archiveOwner!==workStatus.account)return {error:'changed'};
   if((op==='uploadVisualOnce'||op==='uploadVisualPart')&&!visualOnce)return {error:'unavailable'};
   if(op==='forwardMedia'&&params.forwardItems){
    const wire=JSON.stringify({op,...params,jid:t.jid});
    if(new TextEncoder().encode(wire).length>100000)return {error:'reviewSize'};
    const result=await ask(op,{...params,jid:t.jid});
    if(live&&(result.sent||!result.error))changed();
    return result
   }
   const r=await ask(op,{...params,jid:t.jid,name:String(t.name).slice(0,250)});
   if(op==='reactionPeople'||op==='receiptPeople'||op==='sendReadReceipt'||op==='uploadPart'||op==='uploadVisualPart'||op==='uploadCancel')return r;
   if(!r.error&&(op==='revoke'||op==='hide'&&params.flag)){quotes.invalidate(t,params.id);messagePins.invalidate(t,params.id)}
   if(!r.error&&op==='hide'){
    t.hiddenHere??=new Set();
    if(params.flag)t.hiddenHere.add(params.id);else t.hiddenHere.delete(params.id)
   }
   if(!r.error&&live)changed()
   return r
  },
  change(t,op,flag){if(t?.wa)ask(op,{jid:t.jid,flag}).then(changed)}}
})();
