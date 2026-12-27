// Android-only Telegram adapter. The public preview never loads this code.
// Keep the optional computer connection available to owners who use it.
(()=>{
 const vault=window.GenieTelegram;
 if(!vault)return;
 const legacy=window.genieProviders.telegram;
 const t=(he,en)=>stage.dir==='ltr'?en:he;
 const library=()=>import('/telegram.js');
 const changed=()=>window.chatFeeds.changed('telegram');
 const revoked=e=>['AUTH_KEY_UNREGISTERED','SESSION_REVOKED','SESSION_EXPIRED','USER_DEACTIVATED','AUTH_KEY_DUPLICATED'].includes(e?.text);
 let live,restoring,screen;
 function forget(){
  const old=live;
  live=restoring=null;
  window.chatFeeds.drop('telegram');vault.clear();
  old?.client.destroy().catch(()=>{});
  changed()
 }
 function attach(lib,client,account){
  const s=live={client,account};
  const valid=()=>s===live;
  // Older APKs bundle a feed that sends an incomplete history offset.
  // Adapt only its call site, keeping the SDK and session untouched.
  const reader=lib.feedCapabilities?client:{
   iterDialogs:opts=>client.iterDialogs(opts),
   getPeerDialogs:peer=>client.getPeerDialogs(peer),
   sendText:(...args)=>client.sendText(...args),
   getHistory:(peer,opts)=>client.getHistory(peer,{...opts,offset:{date:0,...opts.offset}})
  };
  const alerts=typeof telegramAlerts==='function'&&reader===client?
   telegramAlerts(client,account,valid,window.genieSourceAlerts):null;
  const feed=lib.feed(alerts?.reader||reader,account,valid,t('קובץ מצורף','Attachment'));
  s.request=async(op,q)=>{
   const result=await feed(op,q);
   alerts?.result(op,q,result);
   return result
  };
  let timer,busy=false,dirty=false;
  const refresh=()=>{
   if(timer||document.hidden||!valid())return;
   // A busy group must not keep superseding the first pending inbox page.
   if(busy){dirty=true;return}
   timer=setTimeout(async()=>{
    timer=null;
    if(document.hidden||!valid())return;
    busy=true;
    try{await changed()}finally{busy=false;if(dirty){dirty=false;refresh()}}
   },300)
  };
  // Remember mutations before coalescing events. An ordinary new message
  // should only refresh the latest page, even in a deeply scrolled room.
  const invalidate=(peer,ids,readThrough)=>{
   if(valid())window.chatFeeds.invalidateTelegram?.(String(account),peer,ids,readThrough);
   refresh()
  };
  client.onNewMessage.add(refresh);
  client.onEditMessage.add(m=>{
   let peer;try{peer=m?.chat?.id}catch{}
   invalidate(peer,[m?.id])
  });
  client.onDeleteMessage.add(e=>invalidate(e?.channelId,e?.messageIds||[]));
  client.onHistoryRead?.add(e=>{
   if(e?.isOutbox&&!e.isDiscussion&&!e.isMonoForum)invalidate(e.chatId,[],e.maxReadId);
   else refresh()
  });
  client.onRawUpdate?.add(({update})=>{
   if(update?._==='updateDraftMessage')return refresh();
   if(update?._!=='updateMessageReactions')return;
   const p=update.peer;
   // Match mtcute's marked IDs for users, basic groups and channels.
   const peer=p?.userId??(p?.chatId?-p.chatId:p?.channelId?-1e12-p.channelId:null);
   invalidate(peer,[update.msgId])
  });
  client.onError.add(e=>{if(valid()&&revoked(e))forget()});
  return s
 }
 async function restore(owner){
  let client;
  try{
   const saved=JSON.parse(vault.load()),lib=await library();
   client=await lib.create(saved);
   await client.importSession(saved.session);
   const me=await client.getMe();
   if(me.id!==saved.account||me.isBot)throw {text:'SESSION_REVOKED'};
   if(restoring!==owner)throw Error();
   await client.notifyLoggedIn(me.raw);
   if(restoring!==owner)throw Error();
   return attach(lib,client,me.id)
  }catch(e){
   if(restoring===owner&&revoked(e))forget();
   await client?.destroy().catch(()=>{});
   return null
  }finally{if(restoring===owner)restoring=null}
 }
 // Keep the native approval in this closure, tied to the current login,
 // endpoint, quote, media type and uploader. Never accept a caller-supplied
 // flag, transfer ID or approval on the public request() interface.
 reserveTelegramMedia=(account,jid,address,kind,replyTo,signal)=>{
  const session=live;
  if(!session||String(session.account)!==account||!jid.startsWith('tg.'+account+'.')||
     !['audio','video','photo','file'].includes(kind)||document.hidden||!vault.approveSend())return;
  return q=>{
   if(session!==live||document.hidden||signal.aborted||q.signal!==signal||q.jid!==jid||q.address!==address||
      q.replyTo!==replyTo||q.kind!==kind||!(q.blob instanceof Blob)||!q.blob.size)return {error:'cancelled'};
   return run(session,'send',q)
  }
 };
 async function request(op,q={}){
  const direct=!!live||vault.paired();
  const extended=['read','react','download','avatar','draft'].includes(op);
  if(!extended&&!['state','list','thread','send'].includes(op))return {error:'scope'};
  if((extended||op==='thread'||op==='send')&&(typeof q.jid!=='string'||q.jid.startsWith('tg.')!==direct))return {error:'cancelled'};
  if(!direct){
   if(extended||q.blob||q.replyTo)return {error:'scope'};
   if(legacy?.paired?.())return legacy.request(op,q);
   return {enabled:false}
  }
  if((op==='send'||op==='react')&&(!live||q.confirmed!==true||document.hidden||!vault.approveSend()))return {error:'cancelled'};
  if(op==='draft'){
   const s=live,valid=q.current;
   if(!s||String(s.account)!==q.account||typeof valid!=='function')return {error:'cancelled'};
   q={...q,current:()=>s===live&&!document.hidden&&!window.geniePrivacy?.incognito()&&valid()};
   if(!q.current())return {error:'cancelled'}
  }
  if(op==='read'&&(!live||document.hidden||window.geniePrivacy?.incognito()))return {error:'cancelled'};
  if(!live&&!restoring){restoring={};restoring.promise=restore(restoring)}
  const s=live||await restoring.promise;
  if(!s||s!==live)return {error:'connection'};
  return run(s,op,q)
 }
 async function run(s,op,q){
  try{return await s.request(op,q)}
  catch(e){
   if(s===live&&revoked(e))forget();
   return {error:'connection'}
  }
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden||!live&&!vault.paired())return;
  if(live)window.chatFeeds.invalidateTelegram?.(String(live.account));
  changed()
 });

 const style=node('style','',`
 #glass #chatInfo:has(.tgPanel){bottom:var(--keyboard,0px)}
 #chatInfo .tgPanel{padding:12px 23px 54px;flex:1;overflow:auto}
 .tgPanel h2{font-size:25px;line-height:1.25;margin:14px 0}
 .tgPanel p{font-size:15px;line-height:1.55;margin:12px 0 18px;color:#d7e3fc;text-wrap:pretty}
 .tgPanel label{display:block;text-align:start;font-size:15px;margin-bottom:14px}
 #glass .tgPanel input{display:block;width:100%;padding:12px 14px;margin:6px 0;color:white;border:1px solid #e4f6ff4d;border-radius:14px;background:#0a163854;font:inherit;font-size:18px;user-select:text}
 #glass .tgPanel input:focus{outline:2px solid #83efe0}
 #glass .tgPanel canvas{display:block;position:static;width:min(68vw,265px);height:auto;margin:16px auto;border-radius:14px}
 .tgPanel .tgErr{color:#ffc9cd}
 `);
 document.head.append(style);
 async function open(){
  if(screen)return;
  if(!live&&!vault.paired()&&legacy?.paired?.())return legacy.open();
  const body=node('div','friendArea tgPanel scroll'),bar=node('div','infoBar');
  const valid=()=>screen===body&&body.isConnected&&!chatInfo.hidden;
  let lib,config,attempt;
  function stop(){
   const old=attempt;attempt=null;
   old?.abort.abort();old?.client?.destroy().catch(()=>{})
  }
  function end(){
   if(screen!==body)return;
   observer.disconnect();screen=null;
   stop();vault.protect(false);
   if(body.isConnected)closeChatInfo()
  }
  const observer=new MutationObserver(()=>{if(!valid())end()});
  function action(text,fn,secondary=false){
   const b=btn(text,secondary?'friendQuiet':'friendPrimary',e=>{
    if(valid()&&b.isConnected&&e.isTrusted&&!b.disabled)fn()
   });
   body.append(b);return b
  }
  function title(heading,detail){
   body.replaceChildren(node('h2','',heading));
   if(detail)body.append(node('p','',detail));
   body.scrollTop=0
  }
  function field(label,kind,mode,length){
   const wrap=node('label','',label),input=node('input');
   input.type=kind;input.dir='ltr';input.maxLength=length;input.inputMode=mode;
   input.autocomplete='off';input.spellcheck=false;input.autocapitalize='off';
   wrap.append(input);body.append(wrap);return input
  }
  function inlineError(text){
   const note=node('p','tgErr',text);note.setAttribute('role','alert');
   body.querySelector('.tgErr')?.remove();body.append(note)
  }
  function loading(){title(t('מתחברים לטלגרם…','Connecting to Telegram…'))}
  function form(){
   title(t('הגדרה חד־פעמית','One-time setup'),
    t('לגרסה הזו דרושים פרטי יישום של Telegram. אפשר ליצור אותם בטלפון ב־my.telegram.org תחת API development tools. הם יישמרו מוצפנים במכשיר אחרי הכניסה.',
      'This build needs Telegram app credentials. Create them on your phone under API development tools at my.telegram.org. They’re stored encrypted on this device after sign-in.'));
   action(t('פתיחת my.telegram.org','Open my.telegram.org'),()=>vault.registration(),true);
   const id=field('API ID','text','numeric',10),hash=field('API hash','password','text',32);
   action(t('המשך','Continue'),()=>{
    if(!/^[1-9]\d{0,9}$/.test(id.value)||+id.value>2147483647||!/^[a-f\d]{32}$/i.test(hash.value))
     return inlineError(t('יש לבדוק את המספר ואת 32 התווים של ה־hash.','Check the ID and the 32-character hash.'));
    config={apiId:+id.value,apiHash:hash.value.toLowerCase()};hash.value='';choose()
   });
   if(legacy?.open)action(t('חיבור דרך מחשב (אופציונלי)','Connect by computer (optional)'),()=>{end();legacy.open()},true)
  }
  function choose(){
   stop();
   if(!config)return form();
   title(t('כניסה לטלגרם','Sign in to Telegram'),
    t('ג׳יני יציג כאן שיחות אישיות, קבוצות וערוצים מטלגרם. לחיצה על שליחה שולחת מיד. החיבור נשמר מוצפן בטלפון עד לניתוק.',
      'Genie will show your Telegram chats, groups and channels here. Tap Send once to send a message. Your session is encrypted on this phone until you disconnect.'));
   const phone=field(t('מספר טלפון כולל קידומת מדינה','Phone number with country code'),'tel','tel',24);
   phone.placeholder='+…';
   action(t('קבלת קוד','Get a code'),()=>{
    const number=phone.value.replace(/[\s()-]/g,'');
    if(!/^\+[1-9]\d{6,14}$/.test(number))return inlineError(t('יש להתחיל ב־+ ובקידומת המדינה.','Start with + and your country code.'));
    login(number)
   });
   action(t('כניסה עם קוד QR','Sign in with QR'),()=>login(),true);
   if(!lib.app)action(t('שינוי פרטי היישום','Edit app credentials'),form,true)
  }
  function promptCode(a,password,detail,retry){
   if(!a.valid())throw Error();
   title(password?t('אימות דו־שלבי','Two-step verification'):t('קוד כניסה','Login code'),detail);
   const fieldName=password?t('סיסמת טלגרם','Telegram password'):t('הקוד שקיבלת','Code you received');
   const input=field(fieldName,'password',password||a.word?'text':'numeric',password?512:64);
   if(retry)inlineError(password?t('הסיסמה שגויה. נסו שוב.','Incorrect password. Try again.'):t('הקוד שגוי. נסו שוב.','Incorrect code. Try again.'));
   return new Promise((resolve,reject)=>{
    const cancel=()=>reject(Error());
    a.abort.signal.addEventListener('abort',cancel,{once:true});
    action(t('כניסה','Sign in'),()=>{
     const value=password?input.value:input.value.trim();
     if(!value||!a.valid())return;
     a.abort.signal.removeEventListener('abort',cancel);
     input.value='';loading();resolve(value)
    });
    action(t('חזרה לאפשרויות הכניסה','Change sign-in method'),choose,true);
    input.focus()
   })
  }
  async function byPhone(a,phone){
   const abortSignal=a.abort.signal;
   const sent=await a.client.sendCode({phone,abortSignal});
   if(sent.id)return sent;
   const detail={app:t('הקוד מחכה באפליקציית טלגרם.','Check your Telegram app for the code.'),
    sms:t('הקוד נשלח ב־SMS.','Check your SMS messages.'),call:t('הקוד יימסר בשיחת טלפון.','Listen for the code in a phone call.'),
    sms_word:t('הקלידו את המילה שקיבלתם ב־SMS.','Enter the word sent by SMS.'),
    sms_phrase:t('הקלידו את הביטוי שקיבלתם ב־SMS.','Enter the phrase sent by SMS.')}[sent.type];
   if(!detail)throw {text:'OTHER_METHOD'};
   a.word=sent.type.startsWith('sms_');
   for(let retry=false;;retry=true){
    const phoneCode=await promptCode(a,false,detail,retry);
    try{return await a.client.signIn({phone,phoneCodeHash:sent.phoneCodeHash,phoneCode,abortSignal})}
    catch(e){if(e.text!=='PHONE_CODE_INVALID')throw e}
   }
  }
  async function login(phone){
   stop();loading();
   const a=attempt={abort:new AbortController(),valid:()=>valid()&&attempt===a};
   const abortSignal=a.abort.signal;
   try{
    a.client=await lib.create(config);
    if(!a.valid()){await a.client.destroy();return}
    let me;
    try{
     me=phone?await byPhone(a,phone):await a.client.signInQr({abortSignal,onUrlUpdated:url=>{
      if(!a.valid())return;
      title(t('סריקה ממכשיר אחר','Scan from another device'),
       t('בטלגרם במכשיר המחובר, בחרו הגדרות ← מכשירים ← קישור מכשיר. הקוד מתחדש כאן אוטומטית.',
         'On a signed-in device, open Telegram → Settings → Devices → Link Device. This code refreshes automatically.'));
      const qr=node('canvas');body.append(qr);lib.draw(qr,url);
      action(t('כניסה עם מספר טלפון','Use phone number'),choose,true)
     }})
    }catch(e){
     if(e.text!=='SESSION_PASSWORD_NEEDED')throw e;
     for(let retry=false;;retry=true){
      const password=await promptCode(a,true,t('טלגרם דורש את הסיסמה הנוספת שהגדרתם.','Enter your additional Telegram password.'),retry);
      try{me=await a.client.checkPassword({password,abortSignal});break}
      catch(e){if(e.text!=='PASSWORD_HASH_INVALID')throw e}
     }
    }
    if(!a.valid()||!me?.id||me.isBot)throw Error();
    const session=await a.client.exportSession();
    if(!a.valid())return;
    if(!vault.save(JSON.stringify({...config,session,account:me.id}))){
     a.client.logOut().catch(()=>{});throw {text:'STORAGE'}
    }
    attempt=null;attach(lib,a.client,me.id);end();window.chatFeeds.drop('telegram');changed();
    notice(t('טלגרם מחובר','Telegram connected'))
   }catch(e){
    if(!a.valid())return;
    choose();
    const error={
     API_ID_INVALID:t('פרטי היישום אינם תקינים.','Invalid Telegram app credentials.'),
     PHONE_NUMBER_INVALID:t('מספר הטלפון אינו תקין.','Invalid phone number.'),
     PHONE_CODE_EXPIRED:t('תוקף הקוד פג. יש לבקש קוד חדש.','Code expired. Request a new code.'),
     OTHER_METHOD:t('אופן האימות הזה דורש את אפליקציית טלגרם. נסו QR.','This verification requires the Telegram app. Try QR.'),
     STORAGE:t('שמירת החיבור המוצפן נכשלה. בדקו את רשימת המכשירים בטלגרם.','Couldn’t save the encrypted session. Check Devices in Telegram.')
    }[e.text];
    inlineError(error||(e.code===420?t('טלגרם מבקש להמתין לפני ניסיון נוסף.','Telegram requires a wait before retrying.'):
     t('הכניסה נכשלה. בדקו את החיבור או נסו QR.','Sign-in failed. Check your connection or try QR.')))
   }
  }
  async function disconnect(){
   const client=live?.client;
   restoring=null;live=null;
   const ok=vault.clear();end();window.chatFeeds.drop('telegram');
   let confirmed=false;
   if(client){
    try{await Promise.race([client.logOut().then(()=>{confirmed=true}),new Promise(r=>setTimeout(r,6500))])}catch{}
    client.destroy().catch(()=>{})
   }
   notice(ok&&confirmed?t('טלגרם נותק','Telegram disconnected'):
    t('יש לסיים את החיבור גם בטלגרם ← הגדרות ← מכשירים.','End this session in Telegram → Settings → Devices as well.'))
  }
  function manage(){
   title(t('ניהול החיבור','Manage connection'),live?t('טלגרם מחובר לטלפון הזה.','Telegram is connected on this phone.'):
    t('החיבור שמור בטלפון. אפשר לנסות להתחבר שוב.','A session is saved here. You can retry the connection.'));
   action(t('רענון שיחות','Refresh conversations'),()=>{end();changed()});
   action(t('ניתוק טלגרם','Disconnect Telegram'),()=>{
    title(t('לנתק את טלגרם?','Disconnect Telegram?'),t('החיבור יוסר מהטלפון. ההודעות בטלגרם יישארו.','This removes the session from your phone. Your Telegram messages stay in Telegram.'));
    action(t('ניתוק','Disconnect'),disconnect).classList.add('friendDanger');
    action(t('ביטול','Cancel'),manage,true)
   },true)
  }
  screen=body;
  bar.append(dockBtn('next',t('חזרה','Back'),end,'next'),node('h2','','Telegram'));
  by('room').inert=by('inbox').inert=true;chatInfo.back=end;
  chatInfo.setAttribute('aria-label','Telegram');chatInfo.replaceChildren(bar,body);chatInfo.hidden=false;
  observer.observe(chatInfo,{attributes:true,childList:true});
  if(live||vault.paired())return manage();
  vault.protect(true);loading();
  try{lib=await library();if(valid()){config=lib.app;choose()}}
  catch{if(valid())title(t('רכיב טלגרם אינו זמין בגרסה זו','Telegram is unavailable in this build'))}
 }
 window.genieProviders.telegram={open,request,paired:()=>!!live||vault.paired()||!!legacy?.paired?.()};
})();
