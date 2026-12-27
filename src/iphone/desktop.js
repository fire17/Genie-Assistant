// A single inbox, conversation and draft survive resizing across the breakpoint.
// No second subscription, hidden conversation copy or synthetic messages.
window.genieWide=(()=>{
 const match=matchMedia('(min-width: 900px) and (min-height: 500px), (min-width: 900px) and (pointer: fine)');
 const enabled=()=>match.matches;
 const l=inboxLabel,area=glass.querySelector('.glass-content'),list=by('inbox'),dock=by('appDock');
 const intro=node('section','webIntro'),title=node('h1'),hint=node('p');
 const newChat=btn(null,'webStart',()=>by('compose').click());
 const bell=btn(null,'webBell',()=>window.geniePermissions.open());
 const heading=node('div','webHeading'),controls=node('div','webControls');
 const toolsLabel=node('strong'),settingsLabel=node('span');
 const toggle=btn(null,'webFilterKey',()=>{
  expanded=toggle.getAttribute('aria-expanded')!=='true';
  showControls()
 });
 let expanded;
 function showControls(){
  const opened=expanded??(!active&&!stage.dataset.peer&&!stage.dataset.directChat&&
   !chatRows.querySelector('.contact')&&!search.value.trim()&&filter==='all'&&inboxMain.active==='main');
  list.classList.toggle('webCompact',!opened);
  toggle.hidden=mode!=='inbox';
  toggle.setAttribute('aria-expanded',String(opened));
  toggle.classList.toggle('filtered',filter!=='all'||chatKind!=='both'||inboxMain.active!=='main')
 }
 let mounted=false,queued=false,selectedAgent=null;
 function selectAgent(key){
  selectedAgent=key?'agent-'+key:null;
  if(enabled())sync()
 }
 function labels(){
  sync();
  newChat.replaceChildren(iconEl('write'),l('שיחה חדשה','New chat'));
  bell.title=l('התראות והרשאות','Notifications and permissions');
  bell.setAttribute('aria-label',bell.title);
  settingsLabel.textContent=l('הגדרות','Settings');
  toolsLabel.textContent=l('מקורות','Sources');
  toggle.title=l('מקורות וסינון','Sources and filters');
  toggle.setAttribute('aria-label',toggle.title);
  dock.setAttribute('aria-label',l('ניווט ראשי','Main navigation'));
  list.setAttribute('aria-label',l('תיבת ההודעות','Inbox'))
 }
 function refresh(){
  if(queued||!enabled())return;
  queued=true;
  requestAnimationFrame(()=>{
   queued=false;
   if(!enabled()||tab!=='chat')return;
   makeList()
  })
 }
 function sync(){
  if(!enabled())return;
  const choosing=mode==='new';
  if(mounted){
   if(mode==='inbox')by('boxTitle').textContent=l('צ׳אטים','Chats');
   showControls()
  }
  title.textContent=choosing?l('עם מי לדבר?','Who would you like to chat with?'):l('ברוכים הבאים לג׳יני','Welcome to Genie');
  hint.textContent=choosing?l('בחרו איש קשר, התחברו לסוכן או פתחו פתק אישי.','Choose a contact, connect an agent, or open your personal notes.'):l('בחרו שיחה מהרשימה או התחילו שיחה חדשה.','Select a chat from the list or start a new conversation.');
  if(inboxMain.composeSource)hint.textContent=l('בחרו מהרשימה של ','Choose from ')+window.sourceStrip.label(inboxMain.composeSource);
  newChat.hidden=choosing;
  if(choosing)newChat.tabIndex=-1;else newChat.removeAttribute('tabindex');
  const selected=stage.dataset.directChat||selectedAgent;
  for(const row of chatRows.children){
   if(selected?row.dataset.contact===selected:active&&row.chatPerson===active)row.setAttribute('aria-current','true');
   else row.removeAttribute('aria-current')
  }
 }
 function enhance(welcome){
  if(!enabled())return;
  welcome.querySelector('strong').textContent=l('גישה מהירה','Quick access');
  const keys=['bubble','agents','write','settings'];
  const descriptions=[
   l('הזמנה לשיחה או הזנת קוד','Invite someone or enter a code'),
   l('צימוד הסוכן האישי שלך','Pair your own assistant'),
   l('נשמרים במכשיר הזה','Saved on this device'),
   l('ניהול הגישה במכשיר הזה','Manage access on this device')
  ];
  for(const b of welcome.querySelectorAll('button')){
   const i=keys.indexOf(b.dataset.action);
   const label=node('span','webLabel',b.textContent);
   label.append(node('small','',descriptions[i]));
   b.replaceChildren(iconEl(keys[i],'webTile'),label,iconEl('next','webArrow'))
  }
 }
 function apply(wide){
  if(mounted===wide)return;
  mounted=wide;stage.classList.toggle('webWide',wide);
  if(by('chatInfo').hidden)list.inert=tab!=='chat'||!!active&&!wide;
  if(stage.dataset.peer==='chat')area.inert=!wide;
  const compose=by('compose'),more=by('inboxMore'),bar=list.querySelector('.titlebar');
  const shelf=list.querySelector('.sourceShelf'),lookup=list.querySelector('.lookup');
  if(wide){
   heading.append(by('boxTitle'),by('magicButton'));
   bar.append(more,heading,compose);
   compose.replaceChildren(iconEl('plus'));
   controls.append(toolsLabel,by('chatKinds').parentElement,by('sourceSettings'));
   lookup.append(toggle);shelf.prepend(lookup,controls);
   sync()
  }else{
   more.before(by('boxTitle'),by('magicButton'),by('chatKinds').parentElement,by('sourceSettings'));
   controls.remove();heading.remove();toggle.remove();
   list.classList.remove('webCompact');shelf.append(lookup);
   compose.replaceChildren(iconEl('write'));bar.after(compose);
   syncInboxTitle()
  }
  window.genieDirect?.syncLayout?.();
  if(!wide)for(const row of chatRows.querySelectorAll('[aria-current]'))row.removeAttribute('aria-current');
  if(stage.classList.contains('in-chat'))makeList()
 }
 function init(){
  bell.append(iconEl('sourceGear'),settingsLabel);dock.append(bell);
  controls.id='webControls';
  toggle.setAttribute('aria-controls','webControls sourceStrip contacts');
  toggle.append(iconEl('settings'));
  const art=node('div','webArt');
  art.setAttribute('aria-hidden','true');
  art.innerHTML=`<svg viewBox="0 0 380 224" fill="none">
   <defs>
    <linearGradient id="webShell" x1="0" x2="1" y2=".8"><stop stop-color="#86ffe9"/><stop offset=".57" stop-color="#a4dcff"/><stop offset="1" stop-color="#dabcff"/></linearGradient>
    <linearGradient id="webReply" x2=".7" y2="1"><stop stop-color="#ecf4ff"/><stop offset=".48" stop-color="#dccbff"/><stop offset="1" stop-color="#fdc7d7"/></linearGradient>
    <path id="webSpark" d="M0 -15 Q1 -2 13 0 Q1 1 0 15 Q-2 1 -13 0 Q-2 -1 0 -15Z"/>
   </defs>
   <g stroke-width="1">
    <ellipse cx="190" cy="117" rx="159" ry="52" transform="rotate(-16 190 117)" stroke="#90ffea" opacity=".17"/>
    <ellipse cx="190" cy="117" rx="144" ry="56" transform="rotate(20 190 117)" stroke="#c7b6ff" opacity=".2"/>
    <circle cx="190" cy="116" r="101" stroke="#c9eaff" stroke-dasharray="2 7" opacity=".17"/>
   </g>
   <g class="webGem">
    <path d="M173 44C130 44 102 68 102 104C102 124 112 140 130 152L122 176Q120 182 128 180L162 164C215 168 246 140 246 104C246 68 215 44 173 44Z" fill="url(#webShell)" stroke="#efffff" stroke-opacity=".66" stroke-width="1.5"/>
    <g stroke-width="8" stroke-linecap="round"><path d="M130 105C154 105 152 77 164 77S184 133 196 133S206 105 219 105" stroke="#23416c"/><path d="M130 105C148 105 156 121 164 121S184 89 196 89S208 105 219 105" stroke="#6662a8" stroke-width="6"/></g>
    <path d="M240 110C212 110 192 126 192 148S210 186 241 185L264 196Q269 198 268 193L264 179Q287 169 287 147C287 125 267 110 240 110Z" fill="url(#webReply)" stroke="#283353" stroke-width="5"/>
    <g fill="#594983"><circle cx="220" cy="148" r="5"/><circle cx="239" cy="148" r="5"/><circle cx="258" cy="148" r="5"/></g>
   </g>
   <use href="#webSpark" x="274" y="62" fill="#e7d4ff"/><use href="#webSpark" x="71" y="122" fill="#9ffff2"/>
   <use href="#webSpark" transform="translate(292 75) scale(.48)" fill="#ffdfa8"/>
   <circle cx="45" cy="175" r="3.5" fill="#85ebe0"/><circle cx="307" cy="118" r="3" fill="#b6aeff"/>
   <circle cx="105" cy="48" r="3" fill="#a6dfff"/>
  </svg>`;
  const copy=node('div','webCopy');copy.append(art,title,hint,newChat);
  intro.append(copy);area.prepend(intro);labels();
  // An agent has its own composer. Let it finish recording or close its
  // attachment tray before navigating away, just like the phone Back key.
  function navigate(e){
   if(!enabled()||!e.target.closest('button')||e.target.closest('.webFilterKey,.filters,#inboxMore,#sourceStrip .sourceChoice,#chatKinds,.webBell'))return;
   const row=e.target.closest('.contact');
   if(stage.dataset.directChat&&!row?.chatPerson?.direct)window.genieDirect.closePane();
   if(stage.dataset.peer!=='chat')return;
   window.agentPeer.back();
   if(stage.dataset.peer){e.stopImmediatePropagation();e.preventDefault()}
  }
  list.addEventListener('click',navigate,true);dock.addEventListener('click',navigate,true);
  menu.addEventListener('click',e=>{
   if(by('inboxMore').getAttribute('aria-expanded')!=='true'||e.target.closest('.searchLookEntry,.searchLookPicker'))return;
   navigate(e);
   if(active&&e.target.closest('button'))leaveRoom()
  },true);
  list.addEventListener('click',e=>{
   if(enabled()&&active&&e.target.closest('.contact,#compose,#sourceSettings,#magicButton,#sourceGridKey,.iphoneWelcome button')){
    if(e.target.closest('.contact')?.chatPerson===active&&mode==='inbox'&&!search.value.trim()){
     e.stopImmediatePropagation();draft.focus({preventScroll:true});return
    }
    leaveRoom()
   }
  },true);
  document.addEventListener('keydown',e=>{
   if(!enabled()||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k'||e.altKey||e.shiftKey||e.isComposing||
      document.querySelector('dialog[open]:not([data-pane])')||(stage.dataset.peer&&stage.dataset.peer!=='chat')||tab!=='chat'||!by('chatInfo').hidden||!menu.hidden||!by('picture').hidden)return;
   e.preventDefault();search.focus({preventScroll:true});search.select()
  });
  new MutationObserver(()=>{
   if(enabled()&&tab==='chat'&&!stage.dataset.peer)refresh()
  }).observe(glass,{attributes:true,attributeFilter:['data-page']})
 }
 return {init,enabled,apply,refresh,labels,enhance,sync,selectAgent}
})();
