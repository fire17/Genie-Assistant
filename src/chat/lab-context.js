// A shake freezes at most one minute from this foreground visit. Only these
// fixed labels can reach review. Never retain DOM nodes, payloads or errors.
function labContext(host,l,safe){
 const screens={
  inbox:['תיבת השיחות','Inbox'],thread:['שיחה','Conversation'],actions:['פעולות','Actions'],
  wishes:['משאלות','Wishes'],projects:['פרויקטים','Projects'],calls:['שיחות קוליות','Calls']
 };
 const events={
  script_error:['שגיאה בממשק','Interface error'],connection:['בעיית חיבור','Connection error'],
  timeout:['תם זמן ההמתנה','Request timed out'],call_error:['שגיאה בשיחה','Call error']
 };
 const signals={
  slow:['תגובה איטית','Slow response'],delay:['הפעולה מתעכבת','Delayed action'],
  recovered:['הפעולה הושלמה באיחור','Delayed action completed'],repeated:['לחיצות חוזרות','Repeated taps'],
  clipped:['רכיב נחתך במסך','Clipped control']
 };
 const rows=[];
 let active=false,expiry;
 function clear(){clearTimeout(expiry);rows.length=0}
 function prune(){
  const oldest=performance.now()-60000;
  while(rows.length&&rows[0].at<=oldest)rows.shift();
  if(rows.length)expiry=setTimeout(prune,Math.ceil(rows[0].at-oldest))
 }
 function allowed(){
  try{return active&&host.storyEnabled?.()===true&&host.linkState()!=='paused'&&
   window.geniePrivacy?.incognito?.()===false&&!window.waPlayback?.privateClip?.()}
  catch{return false}
 }
 function visible(){
  return safe()&&devicePage==='ready'&&!glass.inert&&chatInfo.hidden&&floatLayer.hidden&&
   !stage.matches('[data-peer],[data-call-strip]')&&!document.body.hasAttribute('data-lab')&&
   !Array.from(document.querySelectorAll('[data-private],[data-sensitive],input[autocomplete=current-password],input[autocomplete=new-password]')).some(el=>el.getClientRects().length)
 }
 function add(label){
  if(!active||!label||!visible())return;
  if(!allowed())return clear();
  const at=performance.now(),last=rows.at(-1);
  if(last&&last.label===label&&at-last.at<500)return;
  if(rows.length===8)rows.shift();
  rows.push({at,label});
  if(rows.length===1)expiry=setTimeout(prune,60000)
 }
 function story(name,kind){
  if(!active)return;
  if(name==='link_pause')return clear();
  const labels=kind==='screen'?screens:kind==='event'?events:signals;
  if(Object.hasOwn(labels,name))add(labels[name])
 }
 function action(e){
  if(!e.isTrusted)return;
  if(e.target.closest?.('#storySwitch'))return clear();
  const button=e.target.closest?.('#inboxMore,#roomMore,#leaveRoom,#send');
  if(!button||!glass.contains(button)||button.closest('[disabled],[inert],[hidden],[aria-disabled=true]'))return;
  add(button.id==='send'?['לחיצה על שליחה','Tapped Send']:button.id==='leaveRoom'?
   ['לחיצה על חזרה','Tapped Back']:['לחיצה על התפריט','Tapped menu'])
 }
 function signal(e){
  if(!e.isTrusted)return;
  add(e.type==='online'?['החיבור חזר','Back online']:e.type==='offline'?['אין חיבור','Offline']:events.script_error)
 }
 function arm(on){
  if(on===active)return;
  active=on;clear();
  const listen=on?'addEventListener':'removeEventListener';
  document[listen]('click',action,true);
  for(const name of ['error','unhandledrejection','offline','online'])window[listen](name,signal)
 }
 function freeze(){
  if(!allowed()||!visible())return '';
  const now=performance.now(),recent=rows.filter(r=>now-r.at<=60000);
  clear();
  const page=glass.classList.contains('thread')?'thread':glass.dataset.page;
  const current=Object.hasOwn(screens,page)?screens[page]:screens.inbox;
  if(recent.at(-1)?.label!==current)recent.push({at:now,label:current});
  return [l('לפני הניעור','Before the shake'),...recent.slice(-8).map(r=>{
   const seconds=Math.floor((now-r.at)/1000);
   return (seconds?l('לפני '+seconds+' שנ׳',seconds+'s before'):l('ברגע הניעור','At shake'))+' · '+l(...r.label)
  })].join('\n')
 }
 return {story,arm,freeze,allowed,clear}
}
