// A self-contained session. Never inherit a room, attachment, prompt or credentials.
window.genieLocalCodex=(()=>{
 const l=inboxLabel,store='genie.iphone.codex-routes.v1';
 const name=()=>'Codex · '+l('במכשיר הזה','On this device');
 function routes(){
  try{
   const saved=JSON.parse(localStorage.getItem(store)||'[]');
   return Array.isArray(saved)?saved.slice(0,8).filter(r=>r&&typeof r.server==='string'&&typeof r.assets==='string'&&r.kind==='wisp'):[]
  }catch{return []}
 }
 function address(value,protocol){
  const u=new URL(value.trim());
  const local=u.hostname==='127.0.0.1'&&location.hostname===u.hostname;
  if((u.protocol!==protocol&&!(local&&u.protocol===protocol.replace('s:',':')))||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/')||u.href.length>512)throw Error('address');
  return u.href
 }
 function open(){
  const panel=window.chatFeeds.mediaPanel(name());
  panel.classList.add('iosPeople','iosCodex');
  const info=node('p','iosPeopleNote');
  info.setAttribute('role','status');
  const controls=node('div','iosCodexControls');
  panel.append(info,controls);
  const button=(title,fn,primary=false)=>{
   const b=btn(title,primary?'pearl':'feedItem',e=>{if(e.isTrusted&&b.isConnected)fn()});controls.append(b);return b
  };
  let worker,timer,line,editor;
  function stop(){
   clearTimeout(timer);worker?.terminate();worker=null
  }
  const observer=new MutationObserver(()=>{
   if(!panel.isConnected){stop();observer.disconnect();window.removeEventListener('pagehide',exit)}
  });
  observer.observe(chatInfo,{childList:true});
  function exit(){if(panel.isConnected&&worker){stop();controls.replaceChildren();info.textContent=l('השיחה הסתיימה','Session ended');button(l('חזרה','Back'),open)}}
  window.addEventListener('pagehide',exit);
  function failed(why){
   stop();controls.replaceChildren();
   info.textContent=({
    unsupported:l('גרסה זו חסרה תמיכה ב־WebAssembly JSPI.','This version lacks WebAssembly JSPI support.'),
    boot:l('ההפעלה נכשלה. בדקו את מקור הקבצים ואת המקום הפנוי.','Couldn’t start. Check the asset server and available space.'),
    login:l('הכניסה לא הושלמה. בדקו את חיבור הרשת והחשבון.','Sign-in did not complete. Check the network and account.'),
    integrity:l('הקובץ שונה מהגרסה המאושרת. ההפעלה נעצרה.','File verification failed. Startup stopped.'),
    policy:l('ההרשאות לא התאימו לשיחה מוגנת.','The session returned unexpected permissions.')
   })[why]||l('החיבור הסתיים. לא נשלח דבר שוב.','Session ended. Nothing was resent.');
   button(l('חזרה','Back'),open)
  }
  const deadline=ms=>{clearTimeout(timer);timer=setTimeout(()=>failed('timeout'),ms)};
  const supported=typeof WebAssembly?.Suspending==='function'&&typeof WebAssembly?.promising==='function'&&typeof Worker==='function';
  if(!supported){
   info.textContent=l('להפעלה במכשיר צריך גרסת דפדפן עם WebAssembly JSPI. אפשר גם להתחבר לסוכן במחשב.','On-device Codex needs WebAssembly JSPI. You can still connect to a computer agent.');
   button(l('חיבור לסוכן שלי','Connect an agent'),()=>{closeChatInfo();window.agentPeer.connect()});return
  }
  function run(route){
   controls.replaceChildren();
   button(l('עצירה','Stop'),open);
   const update=({kind,value})=>{
    const stages={
     assets:l('מאמת קובצי מערכת…','Verifying runtime files…'),boot:l('מפעיל Linux…','Starting Linux…'),
     starting:l('מפעיל את Codex…','Starting Codex…')
    };
    if(stages[kind]){info.textContent=stages[kind];deadline(150000);return}
    if(kind==='error'||kind==='closed')return failed(value);
    if(kind==='ready'){
     clearTimeout(timer);
     info.textContent=l('Codex פועל במכשיר. כדי לשוחח יש להתחבר.','Codex is running locally. Sign in to start a chat.');
     controls.replaceChildren();
     button(l('כניסה עם ChatGPT','Sign in with ChatGPT'),()=>{
      controls.replaceChildren();button(l('ביטול','Cancel'),open);
      info.textContent=l('מבקש קוד כניסה…','Requesting a sign-in code…');
      deadline(45000);worker.postMessage({action:'login'})
     },true);
     button(l('עצירה','Stop'),open)
    }
    if(kind==='code'){
     deadline(900000);controls.replaceChildren();
     info.textContent=l('הקלידו את הקוד רק באתר OpenAI. אין לשתף אותו.','Enter this code only on OpenAI’s site. Never share it.');
     const code=node('strong','',value);code.dir='ltr';
     const link=node('a','iosNumberAction',l('פתיחה ב־OpenAI','Open OpenAI'));
     link.href='https://auth.openai.com/codex/device';link.rel='noopener noreferrer';link.target='_blank';
     controls.append(code,link);button(l('ביטול','Cancel'),open)
    }
    if(kind==='signed'){
     clearTimeout(timer);controls.replaceChildren();
     info.textContent=l('מחובר · שיחה זמנית, ללא גישה לשיחות אחרות.','Connected · Private session without access to other chats.');
     const log=node('div','iosCodexLog');log.setAttribute('role','log');
     editor=node('textarea','iosBookSearch');editor.dir='auto';editor.maxLength=12000;
     editor.placeholder=l('הודעה ל־Codex','Message Codex');editor.setAttribute('aria-label',editor.placeholder);
     controls.append(log,editor);
     const send=button(l('שליחה','Send'),()=>{
      const text=editor.value.trim();if(!text||editor.disabled)return;
      const bubble=node('p','iosAsk',text);bubble.dir='auto';
      line=node('p','iosReply','…');line.dir='auto';log.append(bubble,line);
      editor.disabled=send.disabled=true;editor.value='';deadline(120000);
      worker.postMessage({action:'send',text});log.scrollTop=log.scrollHeight
     },true);
     editor.oninput=()=>send.disabled=!editor.value.trim();
     send.disabled=true;
     button(l('סיום ומחיקת השיחה','End and clear session'),open)
    }
    if(kind==='delta'||kind==='reply'){
     line.textContent=value;line.parentNode.scrollTop=line.parentNode.scrollHeight;
     if(kind==='reply'){clearTimeout(timer);editor.disabled=false;editor.focus()}else deadline(120000)
    }
   };
   try{
    worker=new Worker('/iphone/codex/worker.mjs',{type:'module'});
    const current=worker;
    worker.onmessage=e=>{if(panel.isConnected&&current===worker)update(e.data)};
    worker.onerror=()=>{if(current===worker)failed('boot')};
    update({kind:'assets'});worker.postMessage({action:'boot',route})
   }catch{failed('boot')}
  }
  info.textContent=l('ניסוי · המנוע רץ במכשיר. דרושים מקור קבצים ומעבר רשת מהימן. ההורדה הראשונה עשויה להגיע ל־255 MB. סגירה מוחקת את השיחה והכניסה.','Preview · Runs locally. Requires a trusted asset source and network relay. First use may download 255 MB. Closing clears the conversation and sign-in.');
  const saved=routes();
  for(const route of saved){
   try{address(route.assets,'https:');address(route.server,'wss:')}catch{continue}
   button(l('הפעלה דרך ','Start via ')+new URL(route.server).host,()=>run(route));
   button(l('הסרת מסלול','Remove route'),()=>{
    try{localStorage.setItem(store,JSON.stringify(saved.filter(r=>r!==route)));open()}catch{failed('storage')}
   })
  }
  const fields=node('details'),form=node('div','iosCodexControls');
  fields.append(node('summary','',l('הוספת חיבור','Add a connection')),form);controls.append(fields);
  function field(title,placeholder){
   const group=node('label','',title),input=node('input','iosBookSearch');
   input.dir='ltr';input.type='url';input.autocomplete='off';input.placeholder=placeholder;input.maxLength=512;
   group.append(input);form.append(group);return input
  }
  const assets=field(l('קובצי מנוע','Runtime files'),'https://…/'),server=field(l('שרת Wisp','Wisp relay'),'wss://…/');
  form.append(node('p','',l('השרת רואה יעדים וזמני חיבור. השתמשו רק בכתובות מהימנות ללא סיסמאות.','Relays can see destinations and timing. Use trusted addresses without secrets.')));
  const save=button(l('שמירת חיבור','Save connection'),()=>{
   try{
    const r={kind:'wisp',server:address(server.value,'wss:'),assets:address(assets.value,'https:')};
    if(saved.length>=8)throw Error('full');
    localStorage.setItem(store,JSON.stringify([r,...saved.filter(x=>x.server!==r.server||x.assets!==r.assets)]));open()
   }catch{info.textContent=l('בדקו שהכתובות מסתיימות ב־/ ושיש פחות משמונה חיבורים.','Check for trailing slashes and a maximum of eight connections.')}
  },true);form.append(save);
  button(l('חיבור לסוכן במחשב','Connect a computer agent'),()=>{closeChatInfo();window.agentPeer.connect()})
 }
 return {open,get name(){return name()}}
})();
