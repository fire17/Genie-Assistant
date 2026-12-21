function githubRow(body){
 const item=option(body,'github',l('חיבור ל־GitHub','Connect to GitHub'),l('הודעות פרטיות לפי שם משתמש','Private messages by username'),
  async()=>{
   await github.ready;
   if(body.isConnected&&!chatInfo.hidden)githubSettings()
  });
 github.ready.then(()=>{
  const me=github.profile();
  if(!me||!item.isConnected)return;
  item.querySelector('bdi').textContent='GitHub';
  item.querySelector('bdi:last-child').textContent='@'+me.login
 })
}
function githubLimit(){return l('יותר מדי בקשות. נסו שוב בעוד זמן קצר.','Too many requests. Try again shortly.')}
function githubSettings(){
 const me=github.profile();
 const heading=panel(me?'GitHub':l('חיבור ל־GitHub','Connect to GitHub'),()=>sources('github'));
 heading.dataset.githubPm='';
 const here=()=>heading.isConnected&&!chatInfo.hidden;
 const intro=node('div','ghIntro'),status=node('p','ghStatus');
 status.setAttribute('role','status');
 intro.append(icon('github'),node('strong','',me?'@'+me.login:l('הודעות פרטיות בג׳יני','Private messages in Genie')));
 heading.append(intro,node('p','',me?
  l('שלחו הודעה גם למי שעדיין לא הצטרף. ההודעות יחכו כאן עד לכניסה עם חשבון GitHub.',
   'Message anyone by GitHub username. Their messages will be here when they first sign in.'):
  l('היכנסו כדי לקבל את כל ההודעות שנשלחו לחשבון שלכם. אין צורך לשנות את הפרופיל.',
   'Sign in to receive messages sent to your account. Your GitHub profile stays unchanged.')));
 const errors={
  handle:l('הזינו שם משתמש או קישור לפרופיל GitHub.','Enter a GitHub username or profile URL.'),
  self:l('בחרו משתמש אחר.','Choose another account.'),
  limited:githubLimit(),
  missing:l('לא נמצא חשבון אישי בשם זה.','No personal GitHub account found.'),
  changed:l('שם המשתמש השתנה. בדקו את הפרופיל.','Username changed. Check the profile.'),
  cancelled:l('החשבון השתנה. פתחו שוב את GitHub.','Account changed. Reopen GitHub.'),
 };
 let busy=false;
 async function run(action){
  if(!here()||busy)return;
  busy=true;status.textContent=l('רק רגע…','One moment…');
  try{await action();status.textContent=''}
  catch(e){status.textContent=errors[e.message]||l('לא ניתן להתחבר. נסו שוב.','Couldn’t connect. Try again.')}
  finally{busy=false}
 }
 const privacy=node('p','',l('ההודעות מוצפנות באחסון ונגישות למפעיל השרת. הן מופיעות רק בג׳יני.',
 'Messages stay in Genie. They are encrypted in storage and accessible to the server operator.'));
 if(!me){
  const connect=option(heading,'github',l('כניסה עם GitHub','Sign in with GitHub'),
   l('גישה לזהות הציבורית בלבד','Public identity only'),()=>run(github.signIn));
  connect.dataset.ghSignin='';
  if(github.interrupted())status.textContent=l('הכניסה לא הושלמה. נסו שוב.','Sign-in was interrupted. Please try again.');
  heading.append(status,privacy);return
 }
 async function enter(jid){
  await changed('github');
  const t=providers.get('github')?.rows.find(t=>t.sourceID===jid&&t.account===me.account);
  if(!here())return;
  if(!t)throw Error('missing');
  closeChatInfo();openRoom(t)
 }
 const input=node('input'),field=node('label','lookup');
 input.placeholder=l('שם משתמש ב־GitHub','GitHub username');
 input.setAttribute('aria-label',input.placeholder);input.dir='ltr';input.spellcheck=false;
 input.autocapitalize='none';input.autocomplete='off';input.maxLength=96;input.enterKeyHint='go';
 field.append(iconEl('search'),input);heading.append(field);
 const lookup=()=>run(async()=>{
  const login=input.value.trim().replace(/^https?:\/\/(?:www\.)?github\.com\/([a-z\d-]+)\/?$/i,'$1').replace(/^@/,'');
  const {jid}=await github.api('lookup',{login});
  if(here())await enter(jid)
 });
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();lookup()}};
 const start=option(heading,null,l('פתיחת שיחה','Start chat'),l('אפשר לכתוב גם לפני ההצטרפות','They can join later'),lookup);
 start.dataset.ghLookup='';
 const rows=node('div');
 heading.append(status,privacy,rows);
 const logout=option(heading,null,l('ניתוק GitHub','Disconnect GitHub'),
  l('ההודעות יישמרו לכניסה הבאה','Your history stays in this Genie inbox'),
  ()=>run(async()=>{await github.logout();if(here())githubSettings()}));
 logout.dataset.ghDisconnect='';
 github.api('list').then(({chats,blocked})=>{
  if(!here())return;
  for(const c of [...chats,...blocked]){
   const hidden=!c.canSend && c.blocked===true,group=node('div','ghContact');
   const action=hidden?l('ביטול חסימה','Unblock'):l('חסימה','Block');
   const toggle=()=>run(async()=>{
    await github.api('block',{jid:c.jid,blocked:!hidden});
    await changed('github');if(here())githubSettings()
   });
   option(group,'github',c.address,hidden?action:l('פתיחת שיחה פרטית','Open private chat'),hidden?toggle:()=>run(()=>enter(c.jid)));
   if(!hidden)group.append(btn(action,'chip',toggle));
   rows.append(group)
  }
 }).catch(()=>{if(here())status.textContent=l('לא ניתן לטעון שיחות.','Couldn’t load conversations.')})
}
