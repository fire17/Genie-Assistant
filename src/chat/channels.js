 Object.assign(lineArt,{
  waChannels:'M9 9a4 4 0 0 0 0 6M15 9a4 4 0 0 1 0 6M6 6a8 8 0 0 0 0 12M18 6a8 8 0 0 1 0 12M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  waChNext:'M9 5l7 7-7 7',
  waChVerify:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6',
  waChReload:'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
  waChViews:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'
 });
 function openChannels(){
  if(!live||voiceNote)return;
  hideMenu();hideEmojis();stopNotePlayback();
  const en=stage.dir==='ltr',l=(he,eng)=>en?eng:he,locale=en?'en':'he';
  const numbers=new Intl.NumberFormat(locale,{notation:'compact',maximumFractionDigits:1});
  const dates=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric'});
  const title=l('ערוצים','Channels'),channelName=c=>c.name||l('ערוץ','Channel');
  const head=node('div','infoBar chHeader'),heading=node('h2'),body=node('div','infoBody scroll chBody');
  const lookup=node('label','lookup chLookup'),field=node('input');
  const footer=node('div','chState');footer.setAttribute('role','status');
  const back=dockBtn('next',l('חזרה','Back'),goBack,'infoBack');
  const refresh=dockBtn('waChReload',l('רענון','Refresh'),()=>load(),'chRefresh');
  let seq=0,list=[],channel=null,top=0,fromRow=null,items=new Set(),loaded=false;
  const switcher=button(l('סטטוס','Status'),()=>{++seq;closeChatInfo();openStatus()},'updateSwitch');
  switcher.prepend(iconEl('statusFeed'));
  head.append(back,heading,switcher,refresh);
  field.type='search';field.placeholder=l('חיפוש בערוצים','Search channels');field.dir='auto';
  field.setAttribute('aria-label',field.placeholder);field.oninput=renderList;
  lookup.append(iconEl('search'),field);
  if(chatInfo.hidden)chatInfo.restoreTo=by('inboxMore');
  chatInfo.replaceChildren(head,lookup,body);chatInfo.hidden=false;chatInfo.back=goBack;
  by('room').inert=by('inbox').inert=true;
  function goBack(){
   ++seq;
   if(!channel)return closeChatInfo();
   channel=null;setHead();renderList();
   body.scrollTop=top;
   const row=Array.from(body.querySelectorAll('.chRow')).find(b=>b.channelId===fromRow);
   (row||back).focus({preventScroll:true})
  }
  function setHead(){
   switcher.hidden=!!channel;lookup.hidden=!!channel;refresh.disabled=false;body.removeAttribute('aria-busy');
   heading.textContent=channel?channelName(channel):title;heading.dir='auto';
   chatInfo.setAttribute('aria-label',heading.textContent)
  }
  function portrait(c){
   const avatar=node('span','chAvatar');
   avatar.setAttribute('aria-hidden','true');
   avatar.dataset.tone=Array.from(c.jid).reduce((n,v)=>(n+v.codePointAt(0))%5,0);
   const first=channelName(c).match(/[\p{L}\p{N}]/u)?.[0];
   if(first)avatar.textContent=first.toUpperCase();else avatar.append(iconEl('waChannels'));
   return avatar
  }
  function label(c){
   const line=node('span','chLabel'),name=node('strong','',channelName(c));name.dir='auto';line.append(name);
   if(c.verified){
    const check=iconEl('waChVerify');
    check.setAttribute('role','img');check.setAttribute('aria-label',l('מאומת','Verified'));check.removeAttribute('aria-hidden');
    line.append(check)
   }
   return line
  }
  function followers(c){
   return c.followers>0?numbers.format(c.followers)+' '+l('עוקבים','followers'):l('במעקב','Following')
  }
  function showState(text,action,callback){
   footer.replaceChildren();
   if(text)footer.append(node('span','',text));
   if(action)footer.append(button(action,callback,'waChip'));
   body.append(footer)
  }
  function renderList(){
   if(channel||!loaded)return;
   const q=field.value.trim().toLocaleLowerCase();
   const rows=list.filter(c=>!q||[c.name,c.description].some(t=>t?.toLocaleLowerCase().includes(q)));
   body.replaceChildren();
   if(!rows.length)return showState(q?l('לא נמצאו ערוצים','No matching channels'):l('אין עדיין ערוצים במעקב ב־WhatsApp','You’re not following any channels on WhatsApp yet.'));
   body.append(node('p','chKicker',l('במעקב','Following')+' · '+rows.length));
   for(const c of rows){
    const row=button('',()=>{
     top=body.scrollTop;fromRow=c.jid;channel=c;items.clear();
     setHead();body.replaceChildren();body.scrollTop=0;back.focus({preventScroll:true});load()
    },'chRow');
    row.channelId=c.jid;
    const copy=node('span','chSummary');
    copy.append(label(c));
    if(c.description){const summary=node('span','',c.description);summary.dir='auto';copy.append(summary)}
    copy.append(node('small','',followers(c)));
    row.append(portrait(c),copy,iconEl('waChNext'));body.append(row)
   }
  }
  function introCard(c){
   const card=node('div','chIntro'),intro=node('div');
   intro.append(label(c),node('small','',followers(c)+' · '+l('לקריאה בלבד','Read only')));
   card.append(portrait(c),intro);
   if(c.description){
    const desc=node('p','',c.description);desc.dir='auto';card.append(desc)
   }
   return card
  }
  function postCard(p){
   const card=node('article','chPost'),meta=node('div','chMeta');
   if(p.thumbnail&&/^image\/(jpeg|png|webp)$/.test(p.mime)){
    const img=node('img');img.loading='lazy';img.decoding='async';
    img.alt=p.kind==='video'?l('תצוגה מקדימה לסרטון','Video preview'):l('תמונה ממוזערת','Thumbnail');
    img.src='data:'+p.mime+';base64,'+p.thumbnail;img.onerror=()=>img.remove();card.append(img)
   }
   const caption=node('div','chCaption',p.text||l('העדכון אינו זמין','This update is unavailable'));
   caption.dir='auto';
   if(p.text)formatLinkedText(caption,p.text);else card.classList.add('chMissing');
   for(const r of p.reactions||[]){
    const pill=node('span','chReaction',r.symbol+' '+numbers.format(r.count));
    pill.dir='ltr';meta.append(pill)
   }
   if(p.views>0){
    const views=node('span','chViews',numbers.format(p.views));views.prepend(iconEl('waChViews'));
    views.setAttribute('aria-label',l('צפיות','Views')+' '+p.views);meta.append(views)
   }
   if(p.at)meta.append(node('time','',dates.format(p.at)+' · '+displayTime(p.at)));
   card.append(caption,meta);
   return card
  }
  async function load(before=''){
   const id=++seq;
   body.setAttribute('aria-busy','true');refresh.disabled=true;
   showState(l('טוען עדכונים…','Loading updates…'));
   const r=channel?await ask('channelPosts',{jid:channel.jid,before}):await ask('channels');
   if(id!==seq||!live||!chatInfo.contains(body))return;
   body.removeAttribute('aria-busy');refresh.disabled=false;footer.remove();
   if(r.error)return showState(l('לא ניתן לטעון את העדכונים כרגע','Updates couldn’t be loaded.'),l('ניסיון נוסף','Try again'),()=>load(before));
   if(!channel){list=r.channels||[];loaded=true;renderList();return}
   if(r.gone){
    list=list.filter(c=>c.jid!==channel.jid);body.replaceChildren();
    return showState(l('הערוץ כבר לא זמין','This channel is no longer available.'),title,goBack)
   }
   if(!before){
    items.clear();body.replaceChildren(introCard(channel));body.scrollTop=0
   }
   for(const p of r.posts||[]){
    if(items.has(p.id))continue;
    items.add(p.id);body.append(postCard(p))
   }
   if(!items.size)return showState(l('עדיין אין עדכונים בערוץ','No updates in this channel yet.'));
   if(r.before&&r.before!==before)showState('',l('עדכונים קודמים','Older updates'),()=>load(r.before))
  }
  setHead();load()
 }
