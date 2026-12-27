// A ten-minute, phone-issued invitation. Never store the code, put it in a URL, or log it.
let contact=null,deviceFault='',phoneModule,presenceUpdate,lastHealth='';
function reportLinkHealth(){
 const state=deviceFault?'error':!call?'idle':!call.ready?'connecting':call.generating?'responding':'listening';
 const next=state+'/'+deviceFault;
 if(next===lastHealth)return;
 lastHealth=next;GenieHost.linkHealth(state,deviceFault)
}
// One control follows the visible settings view, including before pairing.
// The same Android preference drives onboarding and settings.
const timingOptions=by('storyOptions');
function renderTiming(parent){
 if(!GenieHost.storyEnabled||!GenieHost.shareStory)return false;
 if(timingOptions.parentElement!==parent)parent.insertBefore(timingOptions,parent===by('deviceRows')?by('chooseLine'):null);
 const paired=GenieHost.paired(),paused=paired&&GenieHost.linkState()==='paused';
 const on=GenieHost.storyEnabled(),control=by('storySwitch');
 timingOptions.hidden=false;
 control.setAttribute('aria-checked',String(on));
 by('storyState').textContent=on?(paused?'Paused':'On'):'Off';
 by('storyDetails').textContent=paired?
  'Your paired computer sees the build version. Share screen names, time spent and actions until turned off. No screenshots, messages or audio.':
  'Save screen names, time spent and actions here until turned off. Share only with a paired computer. No screenshots, messages or audio.';
 control.onclick=e=>{
  if(!e.isTrusted)return;
  GenieHost.shareStory(!GenieHost.storyEnabled());
  renderTiming(parent);renderPresence()
 };
 return on
}
window.deviceStoryOptions=renderTiming;
function renderPresence(){
 clearTimeout(presenceUpdate);
 if(document.hidden||!['pair','settings'].includes(devicePage)||contact)return;
 const timing=renderTiming(devicePage==='settings'?by('deviceRows'):by('savedLink'));
 if(!GenieHost.paired())return;
 const state=GenieHost.linkState(),paused=state==='paused',sharing=GenieHost.sharingHealth();
 const label=({online:'Connected',paused:'Link paused',legacy:'New code needed',unavailable:'Link unavailable',retry:'Reconnecting…'})[state]||'Waiting for your computer';
 by('pairValue').textContent=label+' · '+(timing?(paused?'Timing paused':'Screen timing on'):sharing?'Diagnostics on':'Realtime 2.1');
 if(devicePage==='pair'&&!by('savedLink').hidden){
  by('presenceLight').dataset.state=state;
  by('presenceText').textContent=label;
  by('pauseLink').hidden=state==='legacy';
  by('pauseLink').textContent=paused?'Resume automatic connection':'Pause automatic connection';
  const background=GenieHost.backgroundLinkState?.();
  by('backgroundLink').hidden=!background||state==='legacy';
  if(background){
   const toggle=by('backgroundSwitch'),on=['on','starting','paused'].includes(background);
   toggle.setAttribute('aria-checked',String(on));toggle.disabled=paused&&!on;
   by('backgroundState').textContent=({on:'On',paused:'Paused',starting:'Starting…'})[background]||'Off';
   by('backgroundHint').textContent=background==='failed'?'Android stopped the background service. Tap to try again.':
    paused?'Resume the link to reconnect.':'Keeps the connection available while using other apps. May use more battery.';
   toggle.onclick=e=>{if(e.isTrusted)GenieHost.setBackgroundLink(!on)}
  }
  by('healthLink').hidden=paused||state==='legacy';
  by('healthLink').textContent=sharing?'Stop sharing diagnostics':'Share diagnostics for 15 minutes';
  by('pauseLink').onclick=()=>{
   if(!paused)deviceStory('link_pause');
   GenieHost.pauseLink(!paused);
   if(paused)deviceStory('link_resume');
   renderPresence()
  };
  by('healthLink').onclick=()=>{GenieHost.shareHealth(!sharing);renderPresence()};
 }
 presenceUpdate=setTimeout(renderPresence,2200)
}
document.addEventListener('visibilitychange',renderPresence);
const hexBytes=buffer=>Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
async function phoneDigest(bytes){return hexBytes(await crypto.subtle.digest('SHA-256',bytes))}
function failDevice(code){
 // Old paired clients recognize only the aggregate service category.
 deviceFault=code.startsWith('voice_')?'service':code;stop(deviceFault);deviceStatus();
 if(inAssistant){
  const message={unavailable:'Speech recognition unavailable. Pair in Genie Link for Realtime voice.',auth:'Voice access expired. Reconnect in Genie Link.',pair:'Voice access needs a new Genie Link.',mic:'Allow microphone access in Android settings.'};
  const he=document.documentElement.lang==='he'||document.documentElement.dir==='rtl';
  const detail={
   voice_region:he?'עיבוד הקול נכשל. אם ביקשתם פעולה, בדקו אם בוצעה לפני ניסיון נוסף.':'Voice processing failed. Check any requested action before trying again.',
   voice_login:he?'קודקס לא הצליח לאמת את החשבון הקיים.':'Codex could not verify your existing account.',
   voice_runtime:he?'רכיב קודקס לא הצליח להיפתח.':'Codex could not start.',
   voice_plan:he?'בדיקת המינוי בקודקס נכשלה. נסו שוב בעוד רגע.':'Codex could not check the plan. Try again shortly.',
   voice_storage:he?'לא ניתן לקרוא את החיבור השמור בטלפון.':'Could not read the saved connection on this phone.',
   voice_session:he?'החיבור השמור בקודקס לא זמין לשיחה קולית.':'The saved Codex session is unavailable for voice.',
   voice_account:he?'לא ניתן לאמת את החשבון המחובר בג׳יני.':'Genie could not verify the connected account.',
   voice_limit:he?'בדקו את מגבלות השימוש במינוי.':'Check your ChatGPT plan and usage limits.',
   voice_reply:he?'שירות הקול לא הצליח להשלים תשובה. הקישו על הקו לניסיון נוסף.':'The voice service could not finish its reply. Tap the line to try again.',
   voice_setup:he?'שירות הקול לא הצליח לפתוח שיחה. נסו שוב.':'The voice service could not start a session. Try again.'
  };
  phoneToast(detail[code]||message[code]||'Connection interrupted. Tap the line to try again.')
 }
}
function clearInviteUI(){
 by('phoneCode').textContent='';
 by('savedLink').hidden=true;
 by('pairEntry').hidden=true;
 by('deviceBottom').classList.remove('invitation');
 by('devicePrimary').disabled=false;
 by('deviceSecondary').hidden=false;
 by('deviceSecondary').disabled=false
}
function closePhoneLink(message,reason='link_cancel'){
 const c=contact;if(!c)return;
 if(!c.saved)deviceStory(reason);
 contact=null;clearTimeout(c.timeout);clearInterval(c.tick);clearTimeout(c.copied);
 c.code='';c.line='';
 try{c.stream?.close()}catch{}
 try{c.peer?.close()}catch{}
 if(!c.saved)GenieHost.cancelKey();
 clearInviteUI();
 if(devicePage==='pair')phonePair(message||'Connection closed.');
 if(devicePage==='settings')showDevice('settings')
}
function refreshInvite(){
 const c=contact;
 if(!c||c.saved)return;
 const left=Math.ceil((c.expires-Date.now())/1000);
 if(left<=0)return closePhoneLink('This code has expired. Generate a new one to connect.','link_expired');
 by('phoneTimer').textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
}
function exportInvite(share){
 const c=contact;
 refreshInvite();
 if(!c?.line||contact!==c)return;
 if(!GenieHost.exportInvite(c.line,share)){
  deviceStory('link_error');
  by('pairStatus').textContent=share?'Sharing is unavailable. Try Copy code.':'Couldn’t copy. Try Share instead.';
  return
 }
 deviceStory(share?'link_share':'link_copy');
 if(!share){
  by('devicePrimary').textContent='✓ Copied';
  by('pairStatus').textContent='Paste the invitation into your private chat with Genie.';
  clearTimeout(c.copied);
  c.copied=setTimeout(()=>{if(c===contact&&c.line)by('devicePrimary').textContent='Copy code'},2400)
 }
}
async function listenForOwner(){
 if(contact)return;
 deviceStory('link_create');
 const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
 const code=Array.from(crypto.getRandomValues(new Uint8Array(20)),n=>alphabet[n&31]).join('');
 const c=contact={saved:false,expires:Date.now()+600000,code};
 const protocol='genie/phone/2',encoder=new TextEncoder(),decoder=new TextDecoder();
 const say=t=>by('pairStatus').textContent=t;
 const hash=side=>phoneDigest(encoder.encode(protocol+'/'+side+'/'+code));
 const deadline=ms=>{clearTimeout(c.timeout);c.timeout=setTimeout(()=>{if(c===contact)closePhoneLink(c.saved?'Voice access saved. Checking connection…':'Connection timed out. Generate a new code.','link_expired')},ms)};
 c.tick=setInterval(refreshInvite,1000);refreshInvite();
 try{
  const key=GenieHost.requestKey();
  if(!key)throw Error();
  const print=await phoneDigest(new Uint8Array(pcmBytes(key)));
  const mod=await (phoneModule??=import('./irohman_web.js').then(async m=>{await m.default();return m}).catch(e=>{phoneModule=null;throw e}));
  if(c!==contact)return;
  const owner=mod.secretToNodeId(await hash('owner'));
  const peer=await mod.IrohLink.bind(await hash('phone'),JSON.stringify({alpns:[protocol],publish:true}));
  if(c!==contact){peer.close();return}
  c.peer=peer;
  c.line='GENIE-ASSISTANT '+print+':'+code;
  by('phoneCode').textContent=code.match(/.{4}/g).join(' ');
  by('devicePrimary').disabled=by('deviceSecondary').disabled=false;
  deviceStory('link_ready');deviceStory('invite','screen');
  say('Waiting for a connection…');
  while(c===contact){
   const stream=await peer.accept();
   if(!stream)throw Error();
   if(c!==contact){stream.close();return}
   if(stream.remoteId()!==owner){stream.close();continue}
   c.stream=stream;break
  }
  if(c!==contact)return;
  const stream=c.stream;
  async function write(text){
   const b=encoder.encode(text),frame=new Uint8Array(4+b.length);
   new DataView(frame.buffer).setUint32(0,b.length);
   frame.set(b,4);await stream.write(frame)
  }
  async function read(){
   const h=await stream.readExact(4),n=new DataView(h.buffer,h.byteOffset,4).getUint32(0);
   if(!n||n>65536)throw Error();
   const text=decoder.decode(await stream.readExact(n));
   refreshInvite();
   if(c!==contact)throw Error();
   return text
  }
  deadline(30000);
  if(await read()!==protocol)throw Error();
  const diagnostics=by('sharePhone').checked;
  c.code='';c.line='';clearInviteUI();
  deviceStory('verify','screen');
  by('deviceCopy').textContent='Checking this phone’s identity…';
  by('devicePrimary').textContent='Cancel connection';
  by('devicePrimary').onclick=()=>closePhoneLink('Connection cancelled.');
  by('deviceSecondary').hidden=true;
  say('');
  await write(JSON.stringify({key,diagnostics,persistent:true}));
  const proof=GenieHost.challenge(await read());
  if(!proof)throw Error();
  await write(proof);
  deadline(300000);
  deviceStory('approval','screen');
  by('deviceCopy').textContent='Waiting for Genie to approve this phone.';
  say('Phone fingerprint · '+print.slice(0,4).toUpperCase()+' '+print.slice(4,8).toUpperCase());
  const box=await read();
  if(c!==contact||!GenieHost.install(box))throw Error();
  GenieHost.shareHealth(diagnostics);
  deviceStory('link_ok');
  c.saved=true;clearInterval(c.tick);deviceFault='';deadline(12000);
  await write('stored');
  if(await read()!=='ok')throw Error();
  closePhoneLink('Realtime 2.1 is ready.')
 }catch{
  if(contact===c)closePhoneLink(c.saved?'Voice access saved. Checking connection…':'Connection closed. Check your internet and generate a new code.','link_error')
 }
}
function phonePair(message='',replace=false){
 const saved=GenieHost.paired();
 const primary=by('devicePrimary'),secondary=by('deviceSecondary');
 clearInviteUI();
 by('forgetPhone').hidden=!saved||!!contact;
 const newInvite=()=>phonePair('',true);
 deviceStory(saved&&!replace?'paired':'pair','screen');
 if(saved&&!replace){
  by('deviceCopy').textContent=GenieHost.linkState()==='legacy'?'Create a new link once to enable automatic reconnection.':'You can leave this screen. Genie reconnects automatically when your computer is available.';
  by('savedLink').hidden=false;
  renderPresence();
  by('pairStatus').textContent=message;
  primary.textContent='Done';primary.onclick=()=>inChatTask?window.deviceBack():deviceReady();
  secondary.textContent='Create a new link';
  secondary.onclick=newInvite;
  return
 }
 if(message){
  by('deviceCopy').textContent=message;
  by('pairStatus').textContent='';
  primary.textContent='New code';primary.onclick=newInvite;
  secondary.textContent='Back';secondary.onclick=()=>window.deviceBack();return
 }
 by('deviceCopy').textContent='Share privately, then return here. Pairing keeps Genie connected and shares screen names, actions and timing with your computer. No messages, screenshots or audio. Change this in Genie Link.';
 by('pairEntry').hidden=false;
 by('forgetPhone').hidden=true;
 by('deviceBottom').classList.add('invitation');
 by('phoneCode').textContent='Preparing…';by('sharePhone').checked=true;
 by('pairStatus').textContent='Opening a private link…';
 primary.textContent='Copy code';primary.disabled=secondary.disabled=true;
 secondary.textContent='Share';primary.onclick=()=>exportInvite(false);secondary.onclick=()=>exportInvite(true);
 listenForOwner()
}
by('renewPhone').onclick=()=>{closePhoneLink();phonePair('',true)};
by('forgetPhone').onclick=async e=>{
 if(!e.isTrusted)return;
 const en=stage.dir==='ltr',trigger=e.currentTarget;
 const valid=()=>devicePage==='pair'&&!contact&&!trigger.hidden&&GenieHost.paired();
 if(await window.genieConsent({title:en?'Unlink this computer?':'לנתק את המחשב הזה?',
  detail:en?'Voice access will be removed. You can pair again later.':'הגישה לשירות הקולי תוסר. אפשר לקשר מחדש בהמשך.',
  action:en?'Unlink':'ניתוק',trigger,valid})&&valid()){
  closePhoneLink();GenieHost.forget();phonePair(en?'Access removed from this phone.':'הגישה הוסרה מהטלפון הזה.')
 }
};
