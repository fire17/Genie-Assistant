// Mounted inside chatFeeds so the channel keeps the normal inbox and composer.
function githubRow(body){
 const supported=github&&(!window.GenieHost||typeof window.GenieHost.openGitHubProfile==='function');
 const title=l('חיבור ל־GitHub','Connect to GitHub');
 const item=option(body,'github',title,supported?
  l('הודעות פרטיות לפי שם משתמש','Private messages by username'):
  l('יש לעדכן את אפליקציית ג׳יני','Update Genie to connect'),supported&&async function(){
   const ready=await github.ready;
   if(!body.isConnected||chatInfo.hidden)return;
   if(ready)githubSettings();else notice(l('אי אפשר לשמור במכשיר','Device storage unavailable.'))
  });
 if(supported)github.ready.then(()=>{
  const linked=github.profile();
  if(!linked||!body.isConnected)return;
  item.querySelector('bdi').textContent='GitHub';
  item.querySelector('bdi:last-child').textContent='@'+linked.login
 })
}
function githubLimit(){
 const until=new Date(github.retryAt()).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 return l('מגבלת החיפושים של GitHub בתוקף עד ','GitHub lookup limit reached. Try after ')+until
}
function githubSettings(){
 const driver=github,linked=driver.profile();
 const heading=panel(linked?'GitHub':l('חיבור ל־GitHub','Connect to GitHub'),()=>sources('github'));
 heading.dataset.githubPm='';
 const errors={
  handle:l('הזינו שם משתמש או קישור לפרופיל GitHub.','Enter a GitHub username or profile link.'),
  missing:l('לא נמצא חשבון אישי ציבורי.','Public user account not found.'),
  unlisted:l('אין קוד ג׳יני תקין בפרופיל. בקשו מאיש הקשר להתחבר לג׳יני.','No Genie contact code on this profile. Ask them to connect in Genie.'),
  changed:l('הזהות השתנתה. בדקו את איש הקשר לפני חיבור מחדש.','Identity changed. Check the contact before reconnecting.'),
  storage:l('אי אפשר לשמור במכשיר','Device storage unavailable.'),
  self:l('יש לבחור משתמש אחר','Choose someone else.')
 };
 const intro=node('div','ghIntro');
 intro.append(icon('github'),node('strong','',linked?'@'+linked.login:l('צ׳אט פרטי בג׳יני','Private chat in Genie')));
 heading.append(intro,node('p','',linked?
  l('הוסיפו זה את זה והשאירו את ג׳יני פתוח. GitHub מקבל בקשות לחיפוש ולאימות לפני שליחה. תוכן ההודעות עובר רק דרך ג׳יני.',
    'Add each other and keep Genie open. GitHub sees name lookups when adding and sending. Messages travel through Genie.'):
  l('כדי לאמת את החשבון, תוסיפו קוד מכשיר ציבורי לביו שלכם ב־GitHub. רק מי שתוסיפו יוכל לשלוח לכם הודעות.',
    'Verify your account with a public device code in your GitHub bio. Only people you add can message you.')));
 const input=node('input'),field=node('label','lookup'),status=node('p','ghStatus'),area=node('div');
 input.placeholder=linked?l('שם משתמש של איש קשר','Their GitHub username'):l('שם המשתמש שלך','Your GitHub username');
 input.dir='ltr';input.autocomplete='off';input.spellcheck=false;input.autocapitalize='none';input.maxLength=96;
 input.enterKeyHint='go';input.setAttribute('aria-label',input.placeholder);
 field.append(iconEl('search'),input);status.setAttribute('role','status');
 heading.append(field);
 const here=()=>heading.isConnected&&!chatInfo.hidden;
 let busy=false,waiting='',resumeAt=0,retryTimer,checkAfterLimit=false;
 function resume(){
  if(!here()||busy||document.hidden||Date.now()<driver.retryAt())return;
  if(checkAfterLimit){checkAfterLimit=false;submit(false);return}
  if(waiting&&Date.now()>=resumeAt){resumeAt=Date.now()+2000;submit(true)}
 }
 // Returning from GitHub can deliver several events. A closed screen,
 // edited username or a new panel cancels the pending verification.
 const cleanup=new MutationObserver(()=>{
  if(here())return;
  cleanup.disconnect();clearTimeout(retryTimer);
  document.removeEventListener('visibilitychange',resume);
  window.removeEventListener('focus',resume);window.removeEventListener('pageshow',resume)
 });
 cleanup.observe(chatInfo,{childList:true,attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',resume);
 window.addEventListener('focus',resume);window.addEventListener('pageshow',resume);
 const first=linked?l('הוספת איש קשר','Add contact'):l('יצירת קוד פרופיל','Create profile code');
 const lookup=option(heading,null,first,linked?l('פתיחת שיחה פרטית','Open a private chat'):
  l('ללא סיסמה או אסימון','No password or access token'),()=>submit(false));
 lookup.dataset.ghLookup='';
 heading.append(status,area);
 input.onkeydown=e=>{
  if(e.key==='Enter'&&e.isTrusted&&!e.isComposing){e.preventDefault();submit(false)}
 };
 input.oninput=()=>{
  waiting='';clearTimeout(retryTimer);checkAfterLimit=false;area.replaceChildren();status.textContent='';
  lookup.querySelector('bdi').textContent=first
 };
 function submit(automatic,allowRecheck=automatic){
  run(async()=>{
   if(linked){
    const jid=await driver.add(input.value,here);
    if(here())await enter(jid);
    return
   }
   const result=await driver.connect(input.value,here);
   if(!here())return;
   if(result.linked){githubSettings();return}
   if(waiting===result.marker){
    // A saved bio can take a moment to appear in the public profile.
    // Retry once per return, only on this visible setup screen.
    if(allowRecheck){
     status.textContent=l('ממתינים לעדכון הפרופיל ב־GitHub…','Waiting for GitHub to update your profile…');
     retryTimer=setTimeout(()=>{
      if(here()&&!document.hidden&&waiting===result.marker)submit(true,false)
     },3000);
     return
    }
    status.textContent=l('הקוד עדיין לא מופיע בפרופיל. לאחר השמירה נסו שוב.','Code not visible yet. Save your GitHub profile and try again.');
    return
   }
   if(automatic)throw Error('changed');
   waiting=result.marker;input.value=result.login;
   lookup.querySelector('bdi').textContent=l('אימות הפרופיל','Verify profile');
   const marker=node('input'),box=node('label','lookup');
   marker.dir='ltr';marker.value=result.marker;marker.readOnly=true;
   marker.setAttribute('aria-label',l('קוד פרופיל ציבורי','Public profile code'));
   marker.onfocus=()=>marker.select();box.append(marker);
   if(result.replace)area.append(node('p','ghWarning',l('כבר קיים קוד במכשיר אחר. החלפתו תנתק אותו מהפרופיל.',
    'This profile already has a code. Replacing it changes the device others can reach.')));
   area.append(node('p','',l('הדביקו את הקוד בשורה נפרדת בביו ושמרו. ג׳יני יבדוק את הפרופיל כשתחזרו.',
    'Paste the code on its own line in Bio and save. Genie checks your profile when you return.')),box);
   const copy=option(area,null,l('העתקה ופתיחת GitHub','Copy code and open GitHub'),'github.com/settings/profile ↗',()=>{
    if(!here()||document.hidden||busy||waiting!==result.marker)return;
    const copyFailed=()=>{
     marker.focus();marker.select();
     status.textContent=l('העתיקו את הקוד המסומן ידנית.','Copy the selected code manually.')
    };
    try{
     const copied=navigator.clipboard?.writeText(marker.value);
     if(copied)copied.catch(copyFailed);
     else copyFailed()
    }catch{copyFailed()}
    if(window.GenieHost)window.GenieHost.openGitHubProfile();
    else window.open('https://github.com/settings/profile','_blank','noopener,noreferrer')
   });
   copy.dataset.ghCopy='';
   input.blur();copy.scrollIntoView({block:'nearest'})
  })
 }
 async function run(work){
  if(busy||!here())return;
  busy=true;input.disabled=lookup.disabled=true;clearTimeout(retryTimer);checkAfterLimit=false;
  const checking=l('בודקים…','Checking…');status.textContent=checking;
  try{await work();if(status.textContent===checking)status.textContent=''}catch(e){
   if(e.message==='limited'){
    status.textContent=githubLimit();
    if(!linked&&here()){
     checkAfterLimit=true;
     status.textContent+=l(' · נבדוק אוטומטית אם המסך יישאר פתוח.',' · Genie will check again while this screen is open.');
     retryTimer=setTimeout(resume,Math.max(0,driver.retryAt()-Date.now())+100)
    }
   }else status.textContent=errors[e.message]||l('לא ניתן להתחבר כרגע. נסו שוב.','Connection unavailable. Try again.')
  }finally{busy=false;input.disabled=lookup.disabled=false}
 }
 async function enter(jid){
  await changed('github');
  const t=providers.get('github')?.rows.find(t=>t.sourceID===jid);
  if(!here())return;
  if(!t)throw Error('missing');
  closeChatInfo();openRoom(t)
 }
 if(!linked)return;
 for(const c of linked.contacts){
  const group=node('div','ghContact');
  option(group,'github','@'+c.login,l('פתיחת שיחה פרטית','Open private chat'),()=>run(()=>enter(c.jid)));
  const unlink=dockBtn('x',l('הסרת איש קשר ','Remove contact ')+'@'+c.login,e=>{
   if(e.isTrusted)run(async()=>{await driver.remove(c.jid);if(here())githubSettings()})
  });
  group.append(unlink);heading.append(group)
 }
 const disconnect=option(heading,null,l('ניתוק GitHub','Disconnect GitHub'),
  l('קבלת הודעות תיפסק. הסירו גם את הקוד מהפרופיל. ההיסטוריה נשארת במכשיר.',
    'Stops messaging and clears approvals. Remove the public code from your bio too. History stays on this device.'),
  ()=>run(async()=>{await driver.remove();if(here())githubSettings()}));
 disconnect.dataset.ghDisconnect=''
}
