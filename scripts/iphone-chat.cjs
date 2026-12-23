// Derive the installed app from the public build. Keep the shared inbox,
// composer and peer protocol intact, and omit preview-only conversations.
module.exports=function iphoneChat(html){
 const patch=(marker,value)=>{
  if((typeof marker==='string'?html.split(marker).length-1:[...html.matchAll(new RegExp(marker.source,marker.flags+'g'))].length)!==1)
   throw Error('Expected one iPhone chat hook for '+marker)
  html=html.replace(marker,()=>value)
 }
 // Keep preferences and pairing independent of the preview on the same
 // origin. Do not change wire protocol identifiers or the origin itself.
 patch('const W=390,',`const iphoneStorage=kind=>{
  const key=k=>k.startsWith('genie.iphone.')?k:'genie.iphone.'+k;
  return {
   getItem:k=>window[kind].getItem(key(k)),
   setItem:(k,v)=>window[kind].setItem(key(k),v),
   removeItem:k=>window[kind].removeItem(key(k))
  }
 };
 const localStorage=iphoneStorage('localStorage'),sessionStorage=iphoneStorage('sessionStorage');
 const W=390,`);
 patch("'genie-private-peers-v1'","'genie-iphone-private-peers-v1'");
 patch("'genie-local-alarms'","'genie-iphone-local-alarms'");
 patch(/^ async function item\(key,value\)\{[\s\S]*?^ \}/m,
  require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/iphone/peer-storage.js'),'utf8'));
 patch(/^const photos=\{.*$/m,'const photos={};');
 patch(/^const seed=\[[\s\S]*?^const localPhotos=new Map\(\);/m,
  "const agentProfiles={},nowDate=Date.now(),localPhotos=new Map();\nlet chats=[];");
 patch(/^function saveChat\(\)\{[\s\S]*?^\}/m,'function saveChat(){window.genieIphone?.saveNotes()}');
 patch(/^const demoState=\{[\s\S]*?^function rememberDesk\(\).*$/m,
  "let desk={projects:[],wishes:[]},tab='chat',detail=null,missedOnly=false;\n"+
  "const scrollPlaces={},partialInputs=new Map();\nfunction rememberDesk(){window.genieIphone?.saveDesk()}");
 patch(/^const wishMedia=\{.*$/m,'const wishMedia={};');
 patch(/^const creations=\[[\s\S]*?^let wishTab=/m,'const creations=[];\nlet wishTab=');
 patch(/^const callEpoch=\(\(\)=>\{[\s\S]*?^const callLabels=/m,'const callLabels=');
 patch(/^const callHistory=\[[\s\S]*?^const callTime=/m,'const callHistory=[];\nconst callTime=');
 patch('if(tab===\'calls\')renderCalls()', "if(tab==='calls')window.genieIphone?.calls()");
 // The linked log supports the same filters, detail and chat navigation as
 // Android. This host cannot place a call, so never bind a dial gesture.
 patch(/^ function callButton\(t,full=false\)\{[\s\S]*?^ \}/m,` function callButton(t,full=false){
  const reason=l('שיחות קוליות אינן זמינות בגרסת הדפדפן','Voice calls are unavailable in the web edition');
  const b=button(full?l('שיחה','Call'):'',()=>notice(reason),full?'logCallback':'callToChat');
  b.prepend(iconEl('waPhone'));b.setAttribute('aria-label',l('שיחה עם ','Call ')+t.name);
  chatControls.explain(b,reason);return b
 }`);
 patch("l('שיחה חדשה ב־WhatsApp','New WhatsApp call')","l('אנשי קשר ב־WhatsApp','WhatsApp contacts')");
 patch("const request=new URLSearchParams(location.search);","const request=new URLSearchParams();");
 patch("preview=new URLSearchParams(location.search).get('view')==='whatsapp'","preview=false");
 // Reuse the handset state machine for phone codes, QR and session recovery.
 patch(/^ function intro\(\)\{[\s\S]*?^ \}\n function phoneChoice\(/m,
  " function intro(){attemptPhone='';phoneMode=false;show('welcome');window.genieWelcome.render({page,art,host,beginPhone,beginQR,dismiss})}\n function phoneChoice(");
 patch('return {start,back,refreshCallStrip','return {welcome(){enabled=true;intro()},start,back,refreshCallStrip');
 patch("page.append(status,progress('Waiting for approval'));",
  "page.append(status,progress('Waiting for approval'));window.genieWelcome.copyCode(page,field,status);");
 patch('if(preview&&!host||host?.desktop)queueMicrotask(start);','');
 patch("if(!live)return [['waPhone','Continue with WhatsApp',()=>{enabled=true;intro()}]];",
  "if(!live)return [['waPhone',inboxLabel('חיבור ל־WhatsApp','Connect WhatsApp'),()=>window.genieWelcome.open()]];");
 patch('chatControls.explain(voice,!wa&&inboxLabel','chatControls.explain(voice,inboxLabel');
 patch("const source=t=>t.wa?'whatsapp':t.agent?'agents':t.feed||'whatsapp';",
  "const source=t=>t.personal||t.direct?'genie':t.wa?'whatsapp':t.agent?'agents':t.feed||'whatsapp';");
 patch('const local=chats.filter(t=>(t.agent||!wa?.live&&!feeds?.standalone)&&scope.includes(t));',
  'const local=chats.filter(t=>(t.personal||t.direct)&&scope.includes(t));');
 patch("const subtitle=t.feed?t.feedLabels:t.wa?", "const subtitle=t.direct?inboxLabel('מג׳יני לג׳יני','Genie to Genie'):t.personal?inboxLabel('רק במכשיר הזה','Only on this device'):t.feed?t.feedLabels:t.wa?");
 patch("if(t.lab)return window.genieLab.open();",
  "if(t.direct)return window.genieDirect.open(t.id);if(t.lab)return window.genieLab.open();");
 patch("if(last.mine&&last.feed==='telegram'&&last.receipt)", "if(last.mine&&(t.direct||last.feed==='telegram')&&last.receipt)");
 patch("recordings.set(msg.note,URL.createObjectURL(blob));",
  "window.genieIphone.keepFile(msg.note,blob);recordings.set(msg.note,URL.createObjectURL(blob));");
 patch('localPhotos.set(msg.upload,previewURL);','window.genieIphone.keepPhoto(msg.upload,previewURL);localPhotos.set(msg.upload,previewURL);');
 patch('function clearAttachment(){','function clearAttachment(){window.genieIphone?.pickPhoto();');
 patch('previewURL=URL.createObjectURL(img);setReply(quote)','previewURL=URL.createObjectURL(img);window.genieIphone.pickPhoto(previewURL,img);setReply(quote)');
 patch('active.draft=draft.value;window.waChat?.rememberDraft(active,flush)',
  'active.draft=draft.value;window.waChat?.rememberDraft(active,flush);if(active.personal)window.genieIphone?.draftChanged(flush)');
 patch("function closeMessages(){","function closeMessages(){if(window.genieIphone)return;");
 patch('wa?.decorate();feeds?.decorate();wa?.activity?.rows(prior,keep);',
  "wa?.decorate();feeds?.decorate();wa?.activity?.rows(prior,keep);window.genieIphone?.decorate();");
 // WebKit can reveal history, dock and composer in one layout pass.
 // Write keyboard offsets outside resize delivery to avoid a second layout
 // of the same ancestors during that pass.
 patch("const threadMeasure=new ResizeObserver(()=>{",`let threadFrame=0;
const threadMeasure=new ResizeObserver(()=>{
 if(!threadFrame)threadFrame=requestAnimationFrame(measureThread)
});
function measureThread(){
 threadFrame=0;`);
 patch("historyHeight=stream.clientHeight\n});\nthreadMeasure.observe(stream);",
  "historyHeight=stream.clientHeight\n}\nthreadMeasure.observe(stream);");
 // The installed app already measures window and visualViewport changes
 // once per frame in viewport(). syncThread runs on its deviceviewport event.
 // Reading layout during each intermediate Safari scroll used stale insets.
 patch("for(const target of [window,window.visualViewport])for(const event of ['resize','scroll'])target?.addEventListener(event,syncThread,{passive:true});","");
 // A completed inbox read can advance the revision even if the concurrent
 // local room read failed. Recheck just that room on a later heartbeat.
 // Remember only the opening generation. Never retry a send or change rooms.
 patch("let openingRoom;", "let openingRoom,webReadRetry;");
 patch("if(version!==state.rev){",`if(version===state.rev&&webReadRetry?.ticket===opening&&
       active?.wa&&!active.historical&&!document.hidden&&performance.now()>=webReadRetry.next){
     await messages(active,'sync')
    }else if(version!==state.rev){`);
 patch("if(result.error||!Array.isArray(result.messages)){notice(",`if(kind==='sync'){
   if(result.error||!Array.isArray(result.messages)){
    const failures=webReadRetry?.ticket===ticket?webReadRetry.failures+1:1;
    const delay=Math.min(30000,500*2**Math.min(failures-1,6));
    webReadRetry={ticket,failures,next:performance.now()+delay};
    if(failures!==2)return // Silent first retry. Show one warning on a persistent failure.
   }else webReadRetry=null
  }
  if(result.error||!Array.isArray(result.messages)){notice(`);
 // Desktop keeps the shared, live inbox next to the current conversation.
 // Keep hidden phone inboxes idle. The wide host batches updates from
 // both requests so the visible sidebar never waits for Back.
 patch("if(!restore&&(!active||!glass.classList.contains('thread'))){",
  "if(!restore&&active&&glass.classList.contains('thread'))window.genieWide?.refresh();else if(!restore){");
 patch("if(kind==='sync'){messagePins.show(t,result.pins);",
  "if(kind==='sync'){window.genieWide?.refresh();messagePins.show(t,result.pins);");
 patch("const inList=()=>foreground()&&!active&&mode!=='new'&&!glass.classList.contains('thread');",
  "const inList=()=>foreground()&&mode!=='new'&&(!active&&!glass.classList.contains('thread')||window.genieWide?.enabled());");
 patch('if(eligible(row))activityJids.push(row.chatPerson.jid);',
  'if(eligible(row)&&row.chatPerson.jid!==scope?.t.jid)activityJids.push(row.chatPerson.jid);');
 patch("by('inbox').inert=true;by('room').inert=false;glass.classList.add('thread');",
  "by('inbox').inert=!window.genieWide?.enabled();by('room').inert=false;glass.classList.add('thread');window.genieWide?.refresh();");
 patch("by('inbox').inert=!!active;", "by('inbox').inert=!!active&&!window.genieWide?.enabled();");
 patch("by('inbox').inert=!chat||!!active;","by('inbox').inert=!chat||!!active&&!window.genieWide?.enabled();");
 patch("glass.querySelector('.glass-content').inert=true;",
  "glass.querySelector('.glass-content').inert=!(v==='chat'&&window.genieWide?.enabled());");
 patch("if(active||!pane.hidden)return;","if((active||!pane.hidden)&&!window.genieWide?.enabled())return;");
 patch("view=v;person=p;pane.dir=stage.dir", "view=v;person=p;window.genieWide?.selectAgent(v==='chat'?p?.key:null);pane.dir=stage.dir");
 patch("delete stage.dataset.peer;glass.querySelector('.glass-content').inert=false;",
  "delete stage.dataset.peer;window.genieWide?.selectAgent(null);glass.querySelector('.glass-content').inert=false;");
 patch("p.unread>remaining)link.seen(p,remaining)", "p.unread>remaining){link.seen(p,remaining);window.genieWide?.refresh()}");
 // Expose only browser-backed sources in the rail. Leave native-only
 // providers visible with their availability text in Connections.
 patch("const ids=['whatsapp','sms','telegram','instagram','messenger','gmail','genie','agents'];",
  "const ids=['whatsapp','genie','agents','telegram','gmail'];");
 patch("const id=button.dataset.provider,name=button.querySelector('bdi').textContent;",
  "const id=button.dataset.provider,name=button.querySelector('bdi').textContent;if(!inboxMain.ids.includes(id))continue;");
 patch(/option\(body,'genie',l\('ג׳יני ישיר','Genie Direct'\),driver\('genie'\)\?[\s\S]*?:missing\);/,
  "option(body,'genie',l('ג׳יני','Genie'),l('שיחות ישירות ופתקים אישיים','Direct chats and personal notes'),()=>{closeChatInfo();window.genieDirect?.open()});");
 // Keep a paired computer distinct from an on-device connection.
 patch("const setup=id==='gmail'&&window.geniePhoneGmail?l('בחירת חשבון Google · קריאה בלבד','Choose Google account · Read only'):l('חיבור חשבון','Connect account');",
  `const setup=id==='telegram'&&adapter?.direct?l('חיבור במכשיר הזה','Connect on this device'):l('חיבור דרך מחשב','Connect via computer');`);
 patch("l('ניהול ספקים','Manage providers'),window.agentPeer?.providers",
  "l('ניהול ספקים דרך מחשב','Manage via computer'),window.agentPeer?.providers");
 patch("name:c.name,fav:c.fav,group:c.group?", "providerLabel:c.name,name:window.geniePeople?.resolve(c)||c.name,fav:c.fav,group:c.group?");
 patch("option(body,'sms','SMS',missing,sms&&", `option(body,'sms','SMS',
   window.geniePeople?.messages?l('פתיחה בהודעות לאישור השליחה · ללא סנכרון תיבה','Confirm in Messages · No inbox sync'):missing,
   window.geniePeople?.messages?()=>window.geniePeople.open(()=>sources('sms')):sms&&`);
 patch("const wishTabs={wishes:'למעקב',tasks:'משימות',apps:'אפליקציות',library:'ספרייה'};",
  "const wishTabs={wishes:'למעקב',tasks:'משימות'};");
 patch(/^ form\.append\(kinds,help,label\('בקשה'.*$/m,
  " form.append(kinds,help,label('בקשה',title),label('סוג',group),add,node('p','taskNote',inboxLabel('נשמר רק במכשיר הזה','Saved only on this device')));");
 patch("desk.projects.forEach((p,i)=>{",`if(!desk.projects.length){
  const empty=node('div','empty');
  const mark=by('appDock').querySelector('[data-dock=projects] svg').cloneNode(true);mark.classList.add('dockSymbol');
  empty.append(mark,node('div','',inboxLabel('אין עדיין פרויקטים','No projects yet')),
   node('span','',inboxLabel('תנו לפרויקט שם כדי להתחיל לארגן משימות.','Name a project above to start organizing tasks.')));
  list.append(empty)
 }
 desk.projects.forEach((p,i)=>{`);
 // Resolve the existing dock labels at render time, including when the
 // user switches languages without reloading an ongoing peer session.
 const labels=new Map(Object.entries({
  'חזרה לרשימה':'Back to list','חזרה לצ׳אט':'Back to chats','פרויקטים':'Projects','שם הפרויקט החדש':'New project name',
  'הוספת משימה':'Add a task','עדיין אין משימות':'No tasks yet',' מתוך ':' of ','לצ׳אט עם ':'Chat with ',
  'משאלות':'Wishes','הוספה למשאלות או למשימות':'New wish or task','תצוגת משאלות':'Wishes view',
  'בוצעה':'Done','הושלמה':'Completed','לביצוע':'To do','במעקב':'Tracked','סומן כהושלם':'Marked complete',
  'חזרה לביצוע':'Back to tasks','חזרה למעקב':'Back to tracked wishes','ביטול סימון':'Mark incomplete',
  'סימון כהושלם':'Mark complete','הכול':'All','סוג המשאלה':'Wish type','היסטוריית משימות':'Past tasks',
  'הושלמו':'Completed','אין משאלות מהסוג הזה':'No wishes here yet','הוספת משאלה':'Add a wish',
  'משימה שדורשת אישור אפשר להעביר למעקב דרך פרטי המשימה.':'Open task details to move a task to tracked wishes.',
  'העברה למעקב':'Track as a wish','העברה למשימות':'Move to tasks','פרטי המשימה':'Task details','פרטי המשאלה':'Wish details',
  'הועבר למשימות':'Moved to tasks','נוסף למעקב':'Tracking wish','הוספה':'Add','מה לעשות בשבילך?':'What would you like to do?',
  'פעולה קצרה שתישמר ברשימת המשימות.':'A quick item for your to-do list.','נשארת במעקב עד לסימון ההשלמה.':'Keep track of a wish until it’s completed.',
  'משאלה למעקב':'Tracked wish','משימה מהירה':'Quick task','אופן המעקב':'How to track','שמירה':'Save',
  'בקשה':'Request','סוג':'Type','המשימה נוספה':'Task added','המשאלה נוספה למעקב':'Wish added'
 }));
 html=html.replace(/^function pageTitle\(title\)[\s\S]*?^function renderDock\(\)/m,section=>
  section.replace(/'([א-ת׳ .?]+)'/g,(literal,text)=>labels.has(text)?'inboxLabel('+literal+','+JSON.stringify(labels.get(text))+')':literal));
 // Direct phone dialogs live outside #glass. Reuse the shared voice note
 // player, including speed, scrubbing, progress and the active audio owner.
 for(const block of [/#glass \.voiceBubble\{[\s\S]*?(?=\/\* Keep every edge)/,
  /#glass \.post:has\(>\.waVoiceNote\)[\s\S]*?(?=#glass \.waReceipt\[data-status="0"\])/]){
  const css=html.match(block)?.[0];
  if(!css)throw Error('Missing shared playback styles');
  patch(css,css.replaceAll('#glass ',':is(#glass,#genieDirect) ').replaceAll(' .mine ',' :is(.mine,.gdMine) '))
 }
 patch("for(const b of by('history').querySelectorAll('.waRate'))showRate(b)",
  "for(const b of document.querySelectorAll('#history .waRate,#genieDirect .waRate'))showRate(b)");
 patch('if(clip.ui?.local){attach(clip,fail);return}',`if(clip.ui?.local){
   if(typeof clip.ui.local==='function'){
    try{
     const blob=await clip.ui.local();
     if(!current(clip))return;
     clip.objectURL=URL.createObjectURL(blob)
    }catch{return fail()}
   }
   attach(clip,fail);return
  }`);
 patch("return {get busy(){return !!active},wave,clock,start,stop,pause,render,",`return {
  stopWithin(parent){if(active&&parent.contains(active.key))stop()},
  get busy(){return !!active},wave,clock,start,stop,pause,render,`);
 return html
}
