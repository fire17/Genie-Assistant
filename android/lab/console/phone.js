// Local Genie Link. Never cache a pairing invitation, session or phone report in the browser.
const el=id=>document.getElementById(id);
const text=(id,value)=>{if(el(id).textContent!==value)el(id).textContent=value};
function node(tag,value='',cls=''){
 const item=document.createElement(tag);
 item.textContent=value;item.className=cls;return item
}
const screens={
 app_start:'Startup',welcome:'Welcome',link:'Link setup',settings:'Settings',line:'Magic Line',pair:'Genie Link',
 invite:'Invitation',verify:'Verification',approval:'Approval',paired:'Device paired',ready:'Genie home',assistant:'Assistant',
 wa_loading:'Chat startup',wa_welcome:'Chat welcome',wa_options:'Link options',wa_number:'Phone number',
 wa_request:'Code request',wa_code:'Linking code',wa_qr:'WhatsApp approval',wa_error:'Linking issue',
 wa_connected:'Chat connected',wa_call:'WhatsApp call',inbox:'Inbox',thread:'Conversation',projects:'Projects',
 wishes:'Wishes',calls:'Calls',actions:'Quick actions',agenda:'Calendar',timer:'Timer',alarm:'Alarm',event:'Event',
 reminder:'Reminder',message:'Message',weather:'Weather',app:'Apps',calculator:'Calculator',preferences:'Preferences'
};
const events={
 script_error:'Interface error',mic_request:'Requested microphone access',mic_allowed:'Microphone allowed',mic_denied:'Microphone denied',
 number_request:'Requested phone number access',number_allowed:'Phone number access allowed',number_denied:'Phone number access denied',
 role_open:'Opened assistant selection',role_ok:'Default assistant set',role_skip:'Skipped assistant setup',
 link_skip:'Skipped Genie Link',overlay_open:'Opened overlay permission',usage_open:'Opened usage permission',
 line_mode:'Changed line visibility',line_route:'Changed tap behavior',link_create:'Requested invitation',
 link_ready:'Invitation ready',link_copy:'Copied invitation',link_share:'Opened invitation sharing',
 link_error:'Pairing failed',link_cancel:'Pairing canceled',link_expired:'Invitation expired',link_ok:'Phone paired',
 link_pause:'Paused Genie Link',link_resume:'Resumed Genie Link',wa_start:'Continue with WhatsApp',wa_manual:'Manual number entry',
 wa_phone:'Phone linking selected',wa_qr_only:'QR only selected',wa_cancel:'WhatsApp linking canceled',wa_back:'Back to welcome',
 wa_retry:'Retried linking',wa_requested:'Requested linking code',wa_ready:'Linking code ready',wa_limited:'WhatsApp rate limit',
 wa_hold:'Approval session active',wa_hold_failed:'Background session unavailable',wa_approved:'WhatsApp approved link',wa_finish:'Link handshake failed',
 wa_rejected:'WhatsApp declined request',wa_timeout:'Code request timed out',wa_unavailable:'Code unavailable',
 wa_expired:'WhatsApp link expired',wa_open:'Opened WhatsApp',wa_copy:'Copied linking code',wa_copy_fail:'Copy failed',
 wa_open_fail:'Couldn’t open WhatsApp',wa_linked:'WhatsApp linked',wa_demo:'Opened demo',wa_unlink:'Removed WhatsApp link',
 launch:'App started',upgrade:'App updated',crash:'Crash or freeze detected',foreground:'Entered foreground',background:'Moved to background',
 call_connect:'Connecting call',call_listen:'Listening',call_speak:'Speaking',call_end:'Call ended',call_error:'Call failed',
 mic:'Microphone issue',connection:'Connection issue',service:'Service issue',auth:'Authorization issue',model:'Model issue',
 configuration:'Configuration issue',unavailable:'Service unavailable',timeout:'Timed out'
};
const issues=new Set('script_error link_error link_expired wa_limited wa_rejected wa_timeout wa_unavailable wa_expired wa_copy_fail wa_open_fail wa_hold_failed wa_finish crash call_error mic connection service auth model configuration unavailable timeout'.split(' '));
const success=new Set('role_ok link_ok wa_ready wa_linked upgrade'.split(' '));
const faults={
 mic:'Check Android microphone permission.',auth:'Check the app key or pair again.',pair:'Pair this device again.',
 connection:'Check connectivity to APIPlan.',service:'Check APIPlan service health.',timeout:'Voice connection timed out.',
 unavailable:'Voice service unavailable.',model:'Check the voice model.',configuration:'Check the voice configuration.'
};
const when=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const count=(n,word)=>n+' '+word+(n===1?'':'s');
function duration(ms){
 if(ms===0)return '0s';
 if(ms<100)return '<0.1s';
 if(ms<60000)return (Math.floor(ms/100)/10)+'s';
 const s=Math.floor(ms/1000);
 return s>=3600?Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m':Math.floor(s/60)+'m '+s%60+'s'
}
let choices=[],lastEvents='',lastVersions='',lastSession='';
function versions(list){
 const key=JSON.stringify(list);
 if(key===lastVersions)return;
 lastVersions=key;
 el('builds').hidden=!list.length;
 el('versions').replaceChildren(...list.slice().reverse().map(v=>{
  const tr=node('tr');
  tr.append(node('td','#'+v.build),node('td',when.format(v.installed)),node('td',when.format(v.seen)));
  return tr
 }))
}
// Screen exits and the active foreground span use Android's elapsed clock.
// Wall times are for display only. A gap in the trace must never count as a visit.
function drawSession(){
 const item=choices.find(x=>x.session===el('session').value);
 if(!item)return;
 if(lastSession&&!lastSession.startsWith(item.session+'-'))el('visits').replaceChildren();
 const filter=el('filter').value,parts=new Map();
 let total=0,retries=0,problems=0;
 function visit(screen,ms){
  if(!screens[screen])return;
  const part=parts.get(screen)||{ms:0,n:0};
  part.ms+=ms;part.n++;total+=ms;parts.set(screen,part)
 }
 for(const [,,kind,screen,name,ms] of item.rows){
  if(kind==='exit')visit(screen,ms);
  if(name==='wa_retry')retries++;
  if(issues.has(name))problems++
 }
 if(item.current)visit(item.current,item.elapsed);
 text('total',duration(total)+' active');
 text('summary',count(parts.size,'screen')+' · '+(retries===1?'1 retry':retries+' retries'));
 text('issues',problems?' · '+count(problems,'issue'):'');
 const unseen=new Set(el('visits').children);
 for(const [screen,{ms,n}] of parts){
  let li=el('visit-'+screen);
  if(!li){
   li=node('li');li.id='visit-'+screen;
   const row=node('div','','visit'),track=node('div','','track');
   row.append(node('div',screens[screen]),node('span'));
   track.append(node('i'));li.append(row,track);el('visits').append(li)
  }
  unseen.delete(li);
  li.firstChild.lastChild.textContent=(n>1?n+' visits · ':'')+duration(ms);
  li.lastChild.firstChild.style.width=(total?ms*100/total:0)+'%'
 }
 unseen.forEach(li=>li.remove());
 el('emptyTimes').hidden=parts.size!==0;
 const scope=item.session+'-'+filter;
 const key=scope+'-'+item.rows.length+'-'+item.rows.at(-1)?.[0];
 if(lastEvents===key)return;
 const list=el('events');
 const follow=lastSession!==scope||list.scrollHeight-list.scrollTop-list.clientHeight<22;
 if(lastSession!==scope){list.replaceChildren();el('visits').scrollTop=0}
 lastSession=scope;lastEvents=key;
 const keep=new Set(list.children);
 for(const [seq,at,kind,screen,name,ms] of item.rows){
  const issue=issues.has(name);
  if(filter==='event'&&kind!=='event'||filter==='issue'&&!issue)continue;
  const existing=el('event-'+seq);
  if(existing){keep.delete(existing);continue}
  const label=kind==='event'?events[name]:kind==='exit'?screens[screen]+' · exit':screens[screen];
  if(!label)continue;
  const li=node('li','',issue?'issue':success.has(name)?'ok':kind);
  li.id='event-'+seq;
  const stamp=node('time',clock.format(at));
  stamp.dateTime=new Date(at).toISOString();stamp.title=when.format(at);
  li.append(stamp,node('i','','tick'),node('span',label,'eventName'),node('span',kind==='exit'?duration(ms):'','detail'));
  if(kind==='event'){
   li.title=screens[screen];
   if(filter!=='all')li.querySelector('.eventName').append(node('small',screens[screen]))
  }
  list.append(li)
 }
 keep.forEach(li=>li.remove());
 el('emptyEvents').hidden=!!list.childElementCount;
 text('emptyEvents',filter==='issue'?'No issues reported.':filter==='event'?'No actions in this session.':'Waiting for activity.');
 if(follow)list.scrollTop=list.scrollHeight
}
function sessions(s){
 const old=el('session').value;
 const follow=!old||old===choices[0]?.session&&choices[0]?.current!==undefined;
 choices=[];
 if(s.story==='on'){
  if(s.timeline)choices.push(s.timeline);
  choices.push(...(s.sessions||[]).slice().reverse())
 }
 const picker=el('session');
 const names=choices.map((item,i)=>i===0&&s.timeline?'Latest · #'+s.build:when.format(item.rows[0][1])+' · #'+item.build);
 if(picker.length!==choices.length||choices.some((item,i)=>picker.options[i].value!==item.session||picker.options[i].label!==names[i])){
  picker.replaceChildren(...choices.map((item,i)=>new Option(names[i],item.session)));
  if(!follow&&choices.some(item=>item.session===old))picker.value=old
 }
 el('story').hidden=!choices.length;
 el('pending').hidden=!!choices.length;
 if(choices.length){drawSession();return}
 lastSession=lastEvents='';
 el('events').replaceChildren();el('visits').replaceChildren();
 const [title,copy]=!s.build?
  ['Waiting for a build report','An existing link reconnects after an update. Install a compatible debug APK and open Genie to confirm the running build.']:
  s.story==='on'?['Waiting for activity','Open Genie or Genie Chat to see the first screen.']:
  ['Screen timing is off','Turn on screen timing in Genie → Settings → Genie Link to review setup steps, retries and time on each screen.'];
 text('pendingTitle',title);text('pendingText',copy)
}
function dashboard(s){
 const online=s.phase!=='reconnecting',current=s.story==='on'&&s.timeline?.current;
 text('status',online?'Connected':'Reconnecting');
 el('status').classList.toggle('offline',!online);
 const ui=online&&current&&s.chatUi?s.chatUi:null;
 text('running',s.build?'#'+s.build+(ui?' · UI #'+ui:''):'Unreported');
 text('installed',s.installed?'Installed '+when.format(s.installed):'Awaiting confirmation');
 text('where',online?'Current screen':'Last reported screen');
 text('current',screens[current]||(s.story==='on'?'Background':s.build?'Timing off':'Unavailable'));
 text('elapsed',current?duration(s.timeline.elapsed)+' on screen':s.story==='on'?'No active screen':'Screen timing inactive');
 text('health',({idle:'Idle',connecting:'Connecting',listening:'Listening',responding:'Responding',error:'Issue'})[s.state]||'Private');
 text('voice',s.state?(s.assistant?'Default assistant':'Assistant not selected'):'Voice diagnostics off');
 const note=faults[s.fault]||'';
 text('deviceNote',note);el('deviceNote').hidden=!note;
 versions(s.versions||[]);sessions(s);
 const at=s.lastSeen||(online&&s.at*1000);
 el('refresh').hidden=!at;
 text('refresh',at?'Last report · '+when.format(at):'');
 text('scope',(s.story==='on'?'This computer keeps up to 500 screen and action events for up to seven days. Only time in the foreground counts. You can turn it off in Genie Link on your phone. ':s.build?'Build history and link status are shared. ':'This phone reports link status. ')+(s.state?'Voice status is temporarily shared. ':'')+'No messages, codes, audio or screenshots are collected here.')
}
el('session').onchange=drawSession;
el('filter').onchange=drawSession;
let busy=false,ref='',mode='start',timer,secondary='end',monitor=false;
function render(s){
 let code='',note='',cancel='',button='',poll=false,title='Genie Link',copy='On your phone, open Genie → Settings → Genie Link. Tap Copy code, paste it here and return to Genie.';
 mode='start';secondary='end';ref='';
 const connected=['online','reconnecting','live'].includes(s.phase);
 if(connected!==monitor){
  monitor=connected;document.querySelector('main').classList.toggle('monitor',monitor);
  el('controls').open=!monitor;
  if(!monitor){
   sessions({});versions([]);
   for(const id of ['running','installed','current','elapsed','health','voice','refresh','deviceNote'])text(id,'');
   el('filter').value='all';el('builds').open=false
  }
 }
 el('dashboard').hidden=el('manage').hidden=el('status').hidden=!monitor;
 el('phone').hidden=monitor;
 el('notice').hidden=true;
 if(!monitor)el('refresh').hidden=true;
 switch(s.phase){
 case 'starting':copy='Connecting to your phone…';cancel='Cancel';poll=true;break;
 case 'verify':
  title='Approve your phone';copy='Compare the fingerprint on your phone. Approval enables Realtime 2.1 and automatic reconnection to this Mac.';
  note=s.pinned?'The invitation matches this phone’s key.':'Check the fingerprint on both screens before approving.';
  code=s.check.slice(0,4)+' '+s.check.slice(4);button='Approve this phone';cancel='Cancel';ref=s.check;mode='approve';poll=true;break;
 case 'paired':case 'ended':
  title='Voice is ready';copy='Your phone can use Realtime 2.1 independently.';button='Pair another phone';mode='new';poll=true;break;
 case 'online':case 'reconnecting':case 'live':
  dashboard(s);poll=true;
  if(s.phase==='live')cancel='Stop sharing';
  else{button='Pair another phone';mode='new';cancel='Forget link';secondary='forget'}
  break;
 case 'missing':copy='The dedicated Android APIPlan key is missing on this computer.';break;
 default:
  button='Connect';
  if(s.phase==='invalid')note='Use the entire invitation or the 20 characters shown on your phone.';
  if(s.phase==='expired')note='The previous link closed. Generate a new code on your phone.';
 }
 el('pairInvite').hidden=mode!=='start'||!button;
 text('title',title);text('copy',copy);
 text('code',code);el('code').hidden=!code;
 text('note',note);el('note').hidden=!note;
 el('action').hidden=!button;text('action',button);
 el('cancel').hidden=!cancel;text('cancel',cancel);
 if(poll)timer=setTimeout(()=>request('state'),monitor?3000:950)
}
async function request(cmd){
 if(busy)return;
 if(cmd==='forget'&&!confirm('Forget this phone on the Mac? This does not revoke its voice key.'))return;
 clearTimeout(timer);
 if(cmd==='new'){render({phase:'idle'});el('pairInvite').focus();return}
 busy=true;
 try{
  const body=cmd==='start'?el('pairInvite').value.trim():undefined;
  if(cmd==='start')el('pairInvite').value='';
  const res=await fetch('/phone-link/'+cmd,{method:cmd==='state'?'GET':'POST',body,cache:'no-store',headers:{'x-genie-phone':'1','x-genie-match':ref}});
  if(res.status===409){timer=setTimeout(()=>request('state'),500);return}
  const state=await res.json();
  if(!state.phase)throw Error();
  render(state)
 }catch{
  if(monitor){text('status','Offline');el('status').classList.add('offline');text('where','Last reported screen')}
  else render({phase:'expired'});
  text('notice','The local Genie service is unavailable. Retrying…');el('notice').hidden=false;
  timer=setTimeout(()=>request('state'),4000)
 }finally{busy=false}
}
el('pairInvite').onkeydown=e=>{if(e.key==='Enter')request('start')};
el('action').onclick=()=>request(mode);
el('cancel').onclick=()=>request(secondary);
request('state')
