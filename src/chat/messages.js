// Message data and attachments never go through the voice connection.
const photos=PHOTO_SOURCES;
// The paired desktop provides a private event binder once at startup.
const bindWhatsAppTap=window.GenieWhatsApp?.desktop?window.GenieWhatsApp.takeTapBinder?.():null;
const lineArt={
 poll:'M4 5v14h17M8 14v-4m5 4V5m5 9v-2',
 waVideo:'M4 5h11q1 0 1 1v12q0 1-1 1H4q-1 0-1-1V6q0-1 1-1Zm12 5 5-4v12l-5-4',
 waPhone:'M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-1.9 1.9a15 15 0 0 1-7-7L9 8Z',
 clip:'M21 11 12 20a6 6 0 0 1-8.5-8.5L13 2a4 4 0 0 1 5.7 5.7l-9.6 9.6a2 2 0 0 1-2.8-2.8l8.3-8.3',
 snap:'M5 6h2l2-3h6l2 3h2q3 0 3 3v8q0 3-3 3H5q-3 0-3-3V9q0-3 3-3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
 dispatch:'M3 3.5Q2 3 2.4 4.2L5 10.8 15 12 5 13.2l-2.6 6.6q-.4 1.2.6.7L22 12Z',
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
 notePause:'M8 5v14M16 5v14',notePlay:'M6 4l13 8-13 8Z',
 people:'M13.8 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-11.4 13c.2-4.3 3.3-6.6 7.4-6.6s7.2 2.3 7.4 6.6m-.8-16a3.8 3.8 0 0 1 0 7.1m1.5 3.1c2.5.9 3.9 3.2 4 5.8',
 agents:'M10 3.8C11 9.6 12.2 11 18 12.6 12.2 14 11 15.5 10 21.4 8.8 15.5 7.8 14 2 12.6 7.8 11 8.8 9.6 10 3.8ZM19 2v6m-3-3h6',
 next:'M9 5l7 7-7 7', arrow:'M20 12H4m7-7-7 7 7 7',
 phone:'M8 2h8q3 0 3 3v14q0 3-3 3H8q-3 0-3-3V5q0-3 3-3Zm2 17h4',
 zoom:'M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5M7 10h6m-3-3v6',
 search:'M18.5 10.5a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16.5 16.5l5 5',
 bubble:'M4 16.7C2.6 15.5 2 13.7 2 11.5 2 5.1 6.6 3 12 3s10 2.3 10 8.5S17 20 12 20c-1.5 0-2.9-.2-4-.6l-5 1.7Zm4.3-5.4h.1m3.6 0h.1m3.6 0h.1',
 write:'M13 4H6.5C4 4 3 5.3 3 7.5v10C3 20 4 21 6.5 21h10c2.2 0 3.5-1 3.5-3.5V11M19 2.8a1.8 1.8 0 0 1 2.4 2.5L12 14.8l-3.8 1L9.3 12z',
 more:'M5 12h.01M12 12h.01M19 12h.01',
 star:'M11 3.3q1-1.8 2 0l2.4 5 5.2.7q2.1.3.5 2l-3.8 3.7.9 5.2q.35 2-1.5 1l-4.7-2.5-4.7 2.5q-1.85 1-1.5-1l.9-5.2L3 11q-1.6-1.7.5-2l5.1-.7Z',
 seen:'m1.5 12.6 4.7 4.8L16.4 6.6m-6.2 8.6 2.2 2.2L22.6 6.6',local:'m4.5 12.6 4.7 4.8L19.4 6.6',
 previewFile:'M6 2h7l6 6v12q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm6 1.8V9h5.2ZM7 12v1.6h9V12Zm0 4v1.6h7V16Z',
 previewPhoto:'M4 6h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2Zm8 2a4.7 4.7 0 1 0 0 9.4A4.7 4.7 0 1 0 12 8Zm0 2a2.7 2.7 0 1 1 0 5.4A2.7 2.7 0 1 1 12 10Z',
 previewVideo:'M3 5h11q2 0 2 2v3l6-4v12l-6-4v3q0 2-2 2H3q-2 0-2-2V7q0-2 2-2Z',
 previewVoice:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0Zm-4 6h2v1a5 5 0 0 0 10 0v-1h2v1a7 7 0 0 1-6 7v3h-2v-3a7 7 0 0 1-6-7Z',
 previewMusic:'M11 3h9v4h-7v10a4.5 4.5 0 1 1-2-3.8Z',
 previewSticker:'M7 3h10q4 0 4 4v6h-4q-4 0-4 4v4H7q-4 0-4-4V7q0-4 4-4Zm8 17v-3q0-2 2-2h3Z',
 previewLocation:'M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13Zm0-16a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z',
 previewContact:'M12 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8ZM4 20v-2c0-6 16-6 16 0v2Z',
 archive:'M3.2 8h17.6v10q0 2-2 2H5.2q-2 0-2-2zM2 4h20v4H2Zm8 8h4',
 photo:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3Zm-3 13 5-5 6 6 2-2 5 5M16 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Z',
 send:'M4 11.2 20 3q1.9-1 1.3.9l-2.9 16.3q-.3 1.4-1.5.5L3.8 13q-1.2-.85.2-1.8ZM4 12h9',
 smile:'M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0ZM8.7 9h.1m6.4 0h.1M8 14c2 4 6 4 8 0',
 x:'m6 6 12 12M6 18 18 6',
 pin:'m14.2 3 7 7-2.8 1-4.1 4-.2 4.2L5 10l4.1-.2 4-4.1ZM9.5 14.5 3 21',
 mic:'M8 6a4 4 0 1 1 8 0v6a4 4 0 1 1-8 0ZM5 11v1a7 7 0 1 0 14 0v-1M12 19v3',
 plus:'M12 4v16M4 12h16',draftBack:'M4 10h10a6 6 0 0 1 6 6v2M10 4l-6 6 6 6',restore:'M5 6.5A9 9 0 1 1 3.5 15M5 2v5H1'
};
function graphic(name){
 const weight=name==='more'?3.45:name==='seen'||name==='local'?2:1.8;
 return '<svg class="'+(name==='bubble'?'msg-icon':name)+'" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="'+weight+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+lineArt[name]+'"/></svg>'
}
for(const target of document.querySelectorAll('[data-i]'))if(lineArt[target.dataset.i])target.innerHTML=graphic(target.dataset.i);
const glass=by('glass'),box=by('contacts'),who=by('who'),draft=by('draft'),search=by('searchBox'),stream=by('history');
const screenClock=()=>new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
function tick(){by('mobileTime').textContent=screenClock()}
tick();setInterval(tick,20000);
function surfaceScale(){return stage.deviceLayout?.ratio||stage.getBoundingClientRect().width/W}
function fitScreen(){
 if(stage.deviceLayout)return; // Native insets own the viewport, including intermediate rotation frames.
 const w=parseFloat(stage.style.getPropertyValue("--device-width"))||parseFloat(getComputedStyle(stage).width);
 if(w)stage.style.setProperty('--ratio',w/W);
}
fitScreen();new ResizeObserver(fitScreen).observe(stage);
function updateLine(){
 const name=call?(call.kind==='demo'?'עצירת ההדגמה':call.kind==='test'?'סיום בדיקה':'סיום שיחה'):testing?'הדגמת זיהוי מקומית':'פתיחת שיחה חיה עם ג׳יני';
 line.setAttribute('aria-label',name)
}
function setScale(near){
 if(near&&!by('utilities').hidden)hideUtilities();
 if(near&&stage.classList.contains('in-chat'))closeMessages();
 main.classList.toggle('closeup',near);
 by('near').setAttribute('aria-pressed',near);by('full').setAttribute('aria-pressed',!near);
 by('explain').textContent=near?'בתקריב, לחיצה על הפס פותחת שיחה חיה. פתיחת הודעות מחזירה למסך המלא.':'לחיצה על פס האור מתחילה שיחה. להפעלה בלי מגע, הפעילו ״הפעלה קולית״ ואמרו ״היי ג׳יני״. אם תבקשו טיימר, הוא יופיע מעל הפס.';
 layoutForViewport();fitScreen();updateLine()
}
by('near').onclick=()=>setScale(true);
by('full').onclick=()=>{setScale(false);focusPhone()};
document.querySelector('.micIndicator').onclick=()=>stop(null,true);
function focusPhone(){
 const rect=stage.getBoundingClientRect();
 if(innerWidth<=820&&(rect.top<0||rect.bottom>innerHeight))stage.scrollIntoView({block:'start',behavior:'instant'})
}

const seed=[
 ['maya','מאיה לוי',2,1,1,[
  [0,'בא לך לקפוץ לים אחרי העבודה?',-55],[1,'כן! מתי את מסיימת?',-51],[0,'בחמש וחצי, בדיוק בזמן לשקיעה',-48],
  [1,'מעולה. נפגשים באותו מקום?',-29],[0,'כן, ליד המדרגות של החוף',-26],[0,'תראה איך היה שם אתמול',-24],
  [0,'',-5,'sun'],[0,'את הקפה אני מביאה ☕',-2],[0,'ניפגש בשש ליד הים?',-1]]],
 ['family','המשפחה שלנו',4,1,0,[[0,'אמא: מתגעגעת לכולם ❤️',-64],[0,'אבא: מי מגיע בשישי?',-33],[0,'נועה: אנחנו נגיע קצת לפני כולם',-18],[0,'אמא: בשישי אצלנו, מי מביא קינוח?',-8]],'אמא, אבא, נועה ואתה'],
 ['daniel','דניאל כהן',0,1,1,[[0,'יש לך זמן מחר לעבור על המצגת?',-80],[1,'בטח, אשלח זימון לבוקר',-41],[0,'עשר נוח לך?',-29],[1,'סגור, נתראה מחר בעשר',-16]]],
 ['trip','צפון בסופ״ש',1,0,0,[[0,'תמר: המסלול עובר ליד הנחל',-91],[1,'נשמע מעולה, יש איפה לישון?',-72],[0,'יונתן: מצאתי לנו מקום מול האגם 🏔️',-37]],'תמר, יונתן, יעל, עידו ואתה'],
 ['tamar','תמר רז',0,0,0,[[1,'איך היה בהופעה?',-201],[0,'איזה ערב! שולחת לך כמה תמונות',-128],[0,'',-57,'sun']]],
 ['yonatan','יונתן ברק',0,0,0,[[0,'איפה הזמנת לנו שולחן?',-91],[1,'במסעדה הקטנה מול הפארק',-73],[0,'מעולה, שמרתי לי ביומן',-69]]],
 ['ella','יעל גולן',0,1,1,[[1,'הספקת לעבור על הצבעים?',-167],[0,'כן! אהבתי את הגרסה הכחולה',-103],[1,'שלחתי לך את הגרסה החדשה ✨',-93]]],
 ['dad','עידו שפירא',0,0,0,[[1,'רכיבה בשבת בבוקר?',-380],[0,'זורם, בוא נצא מוקדם',-179]]],
 ['noa','נועה הדר',0,0,0,[[0,'איזה יופי של תמונות!',-1520],[1,'תודה, היה ממש כיף ❤️',-1470]]],
 ['group','חמישי בפארק',0,0,0,[[0,'תמר: שמונה, ליד העץ הגדול',-1700],[1,'אחלה, אגיע עם הסל',-1600]],'תמר, מאיה, דניאל ואתה'],
 ['guy','גיא אלון',0,0,0,[[0,'מצאתי את התקליט שחיפשת',-4400],[1,'איזה כיף, תודה!',-4210]]]
];
const agentProfiles={
 genie:{name:'ג׳יני',role:'עוזרת אישית',unread:0,fav:true,posts:[
  [1,'קיבלנו חשבון של 320 שקל. כמה כל אחד משלם אם אנחנו ארבעה ומשאירים 12% טיפ?',-138],
  [0,'89.60 ש״ח לכל אחד, כולל טיפ. הכנתי גם מחשבון קטן לפעם הבאה.',-137,'bill'],
  [1,'ג׳יני, מתי מתחילה הפגישה הבאה שלי?',-32],
  [0,'בעוד חצי שעה, עם צוות העיצוב.',-32,'next'],
  [1,'תעבירי את הטלפון למצב שקט לשעה, בבקשה',-2],
  [0,'מצב שקט הופעל לשעה. הצלצול יחזור אוטומטית בסיום.',-2,'silent']]},
 concierge:{name:'הזמנות',role:'מסעדות ובילויים',unread:1,posts:[
  [1,'אפשר להזיז את ההזמנה במסעדה להערב?',-43],
  [0,'בהחלט. עדיין שולחן לארבעה? לאיזו שעה?',-42],
  [1,'כן, לשמונה וחצי. תעדכן אותי כשזה סגור.',-12],
  [0,'ביקשתי שולחן לארבעה ב־20:30 הערב. מחכה לאישור מהמסעדה.',-11,'table']]},
 studio:{name:'סטודיו',role:'תמונות וסרטונים',unread:1,fav:true,posts:[
  [1,'בא לי רקע חדש לטלפון בגוונים של אבן אופל',-47],
  [0,'איזו תחושה היית רוצה ליצור?',-46],
  [1,'אור רך, תכלת ולילך. אפשר גם גרסה עם תנועה?',-45],
  [0,'הכנתי לך רקעים והנפשה עדינה למסך הבית.',-27,'opal']]},
 planner:{name:'טיולים',role:'תכנון חופשות ומסלולים',unread:0,posts:[
  [1,'אנחנו נוסעים לצפון בסוף השבוע. תכין לי רשימת ציוד?',-102],
  [0,'יש משהו מיוחד בתכנון?',-101],
  [1,'מסלול ליד הנחל ולילה מול האגם. חשוב לי לסמן מה כבר ארזתי.',-96],
  [0,'אפליקציית האריזה לטיול בצפון מוכנה. אפשר לסמן בה כל פריט שנכנס לתיק.',-84,'trip-kit']]}
};
const nowDate=Date.now(),sessionKey='nima.messages.demo.v1';
let chats=seed.map(([id,name,unread,fav,online,posts,group])=>({id,name,unread,fav:!!fav,online,group,posts:posts.map(([mine,text,ago,photo])=>({mine,text,at:nowDate+ago*60000,photo}))}));
try{
 const state=JSON.parse(sessionStorage.getItem(sessionKey));
 if(Array.isArray(state)&&state.length&&state.every(x=>typeof x.name==='string'&&Array.isArray(x.posts)))chats=state
}catch{}
// Older sessions contain only people. Add missing agents without replacing drafts or archives.
for(const [id,{name,unread,fav,posts}] of Object.entries(agentProfiles)){
 if(!chats.some(t=>t.id===id))chats.push({id,name,unread,fav:!!fav,agent:true,
  posts:posts.map(([mine,text,ago,wishId])=>({mine,text,at:nowDate+ago*60000,wishId}))})
}
const localPhotos=new Map();
function saveChat(){
 try{
  const data=chats.map(t=>({...t,posts:t.posts.map(post=>post.upload?{...post,upload:undefined,placeholder:true}:post)}));
  sessionStorage.setItem(sessionKey,JSON.stringify(data))
 }catch{}
}
const node=(tag,cls,text)=>{
 const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n
};
function btn(text,cls,click){
 const n=node('button',cls,text);n.type='button';n.onclick=click;return n
}
function iconEl(name,cls=''){
 const n=node('span',cls);n.innerHTML=graphic(name);return n
}
// Inbox rows need only the type and label, never the underlying attachment.
const previewIcons=new Map([['file','previewFile'],['photo','previewPhoto'],['video','previewVideo'],
 ['audio','previewMusic'],['sticker','previewSticker'],['location','previewLocation'],['contact','previewContact']]);
// The player and the inbox share the same definition of a voice note.
// A typed filename (or a music attachment) is not a recording.
function isVoiceMessage(p){
 const m=p.media||p;
 return !!(p.note||p.voice||p.audio instanceof Blob||
  m.kind==='audio'&&!m.fileAudio&&!(p.wa&&p.text==='🎵 Audio'))
}
function voiceMessageLabel(seconds,once=false){
 const label=once?inboxLabel('הודעה קולית להאזנה אחת','One-time voice message'):inboxLabel('הודעה קולית','Voice message');
 return Number.isFinite(seconds)&&seconds>0&&Number.isSafeInteger(Math.ceil(seconds))?label+' ('+noteClock(Math.ceil(seconds))+')':label
}
function voicePreview(parent,p){
 const mic=iconEl('previewVoice','previewKind voicePreview');
 mic.setAttribute('aria-hidden','true');
 if(p.mine?p.receipt?.status===5:p.incomingPlayed===true)mic.dataset.played='true';
 parent.append(mic);
 const m=p.media||p;
 return voiceMessageLabel(m.seconds,m.once)
}
function linkedInboxPreview({text,kind,at,mine,receipt,seconds,fileAudio,incomingPlayed}){
 return {text:text==='Message unavailable'?'הודעה חסרה בהיסטוריה':text,kind,at,mine,receipt,seconds,fileAudio,incomingPlayed,wa:true}
}
function previewLabel(summary,last){
 if(isVoiceMessage(last))return voicePreview(summary,last);
 if(last.feed==='telegram'&&last.kind&&!last.text){
  const kind={photo:['תמונה','Photo'],sticker:['מדבקה','Sticker'],video:['סרטון','Video'],file:['מסמך','Document'],
   audio:['שמע','Audio'],poll:['סקר','Poll'],location:['מיקום','Location'],contact:['איש קשר','Contact']}[last.kind];
  if(kind)last={...last,text:inboxLabel(...kind)}
 }
 const icon=(last.wa||last.feed==='genie'||last.feed==='telegram')&&previewIcons.get(last.kind);
 if(icon){
  summary.append(iconEl(icon,'previewKind'));
  const text=last.text||'';
  if(last.kind==='audio'&&(!text||last.wa&&text==='🎵 Audio'))return inboxLabel('שמע','Audio');
  if(last.wa&&((last.kind==='photo'&&text==='📷 Photo')||(last.kind==='video'&&text==='🎥 Video')||
   (last.kind==='location'&&(text==='📍 Location'||text==='📍 Live location'))))return text.slice(text.indexOf(' ')+1)
 }else if(last.photo||last.upload||last.placeholder)summary.append(iconEl('photo'));
 return last.text
}
// Each miniature illustration carries its own gradients, even when reused in the call log.
function agentImage(ink,light,edge,art){
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'+
  '<defs><radialGradient id="orb" cx=".29" cy=".18" r=".94"><stop stop-color="'+light+'"/><stop offset=".55" stop-color="'+ink+'"/><stop offset="1" stop-color="#15142e"/></radialGradient>'+
  '<linearGradient id="opal" x1=".15" y1=".1" x2=".77" y2="1"><stop stop-color="#fff"/><stop offset=".45" stop-color="'+light+'"/><stop offset=".85" stop-color="'+edge+'"/><stop offset="1" stop-color="#fff4fc"/></linearGradient></defs>'+
  '<circle cx="32" cy="32" r="32" fill="url(#orb)"/><g stroke-linecap="round" stroke-linejoin="round" fill="url(#opal)">'+art+'</g></svg>';
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
}
const agentImages={
 genie:agentImage('#3e5aa5','#86fff4','#fbc4ee',
  '<circle cx="32" cy="32" r="24" stroke="#d8ffff" stroke-width=".8" fill="none" opacity=".43"/>'+
  '<path d="M31 11C32 26 35 29 51 32Q33 34 31 53Q29 35 12 32Q29 30 31 11Z" stroke="#fff"/><path d="M46 13q0 6 7 7-6 0-7 6-1-6-6-6 5-1 6-7ZM16 39q0 4 5 5-5 0-5 5-1-5-5-5 4-1 5-5Z" fill="#fff"/>'),
 concierge:agentImage('#a15253','#ffc9a2','#ffe6b4',
  '<circle cx="32" cy="21" r="3"/><path d="M14 39a18 16 0 0 1 36 0Z" stroke="#fffbeb"/><path d="M22 34q2-5 7-6" stroke="#fff" stroke-width="2" fill="none"/><path d="M12 43h40l-5 4H17Z" fill="#fff2d7"/>'),
 studio:agentImage('#69409c','#e7bdff','#ffab97',
  Array.from({length:7},(_,i)=>'<ellipse cx="32" cy="21" rx="8" ry="12.5" transform="rotate('+i*360/7+' 32 32)" stroke="#fff" stroke-width=".6" fill-opacity=".75"/>').join('')+'<circle cx="32" cy="32" r="5" fill="#fff5df"/>'),
 planner:agentImage('#137b83','#88ffcf','#94d1ff',
  '<circle cx="39" cy="23" r="7" fill="#fff6cc"/><path d="M7 45 24 19 36 36 43 28 57 45Z" stroke="#f4fffd"/><path d="M7 45 24 19 20 35 33 45Z" fill="#12679c" opacity=".45"/><path d="M17 46h30" stroke="#bbffef" stroke-width="1.4"/>')
};
const initials=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
function avatar(t,deferDetail=false){
 const a=node('div','face'+(t.online?' online':''));
 if(t.lab){a.classList.add('labFace');a.append(iconEl('agents'));return a}
 a.setAttribute('aria-hidden','true');
 const src=t.peer?t.avatar:t.agent?agentImages[t.id]:photos[t.id];
 if(src){const image=new Image();image.src=src;image.alt='';a.append(image)}
 else{
  const name=t.name.trim();
  a.textContent=initials?.segment(name).containing(0)?.segment||Array.from(name)[0]||'·';
  if(t.wa)window.waChat?.portrait(t,a,deferDetail);
  else if(t.telegramMedia&&t.portrait)window.telegramPortrait(t,a,deferDetail)
 }
 return a
}
// Reuse ICU formatters across the whole inbox and thread. Recreate when
// resuming so a system time zone change is reflected without a restart.
let clockFormat,zoneRevision=0;
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden){clockFormat=null;zoneRevision++}
});
function displayTime(at){
 return (clockFormat??=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit'})).format(at)
}
const inboxLabel=(he,en)=>stage.dir==='ltr'?en:he;
function dayLabel(at,today=inboxLabel('היום','Today'),yesterday=inboxLabel('אתמול','Yesterday')){
 // Match the compact local d.m labels. Older years must stay distinct:
 // adjacent messages can be exactly a year apart. Local midnight can move
 // by an hour at a daylight saving boundary.
 const date=new Date(at),now=new Date();
 const diff=Math.round((now.setHours(0,0,0,0)-date.setHours(0,0,0,0))/86400000);
 if(!diff)return today??displayTime(at);
 if(diff===1)return yesterday;
 const year=date.getFullYear();
 return date.getDate()+'.'+(date.getMonth()+1)+(year===now.getFullYear()?'':'.'+year)
}
// Preserve the leading + and reject extensions, service codes and multiple recipients.
const smsDigitsOf=value=>value.replace(/[() .\u00a0\u2007\u2009\u202f\u2010\u2011\u200e\u200f\u2066-\u2069-]/g,'');
let composeVisit=0;
let active=null,filter='all',mode='inbox',quote=null,previewURL=null,noticeTimer=null,coverTimer=null;
const menu=by('menu'),veil=by('veil');
const chatKinds=by('chatKinds'),kindKeys=['both','people','agents'];
const kindFor=t=>t.agent?'agents':'people';
const savedKind=localRead('genie.inbox',null);
let preferredKind=kindKeys.includes(savedKind)?savedKind:null;
let chatKind=preferredKind||'both',kindViews={};
const inAudience=t=>chatKind==='both'||kindFor(t)===chatKind;
const chatRows=by('chatRows');
// Only a deliberate choice replaces the saved view. Restoring a source or
// jumping to a conversation may suggest a default for a first-time user.
function defaultChatKind(kind){
 if(!preferredKind)selectChatKind(kind)
}
function selectChatKind(kind,remember=false){
 if(!kindKeys.includes(kind))return;
 if(remember){
  preferredKind=kind;
  try{localStorage.setItem('genie.inbox',JSON.stringify(kind))}catch{}
 }
 if(remember&&mode==='inbox'&&((inboxMain.active==='agents'&&kind!=='agents')||(kind==='agents'&&inboxMain.active!=='agents'&&inboxMain.active!=='main'))){
  inboxMain.select('main');return
 }
 if(chatKind===kind)return;
 kindViews[chatKind]={filter,query:search.value,top:box.scrollTop};
 chatKind=kind;
 setMode(mode,kindViews[kind])
}
const kindButtons=kindKeys.map(kind=>{
 const button=btn(null,'',()=>{hideMenu();selectChatKind(kind,true)});
 button.dataset.kind=kind;button.tabIndex=-1;
 button.setAttribute('role','menuitemradio');button.setAttribute('aria-controls','contacts');
 return button
});
function syncKindTitle(button){
 const count=button.unread;
 button.title=button.getAttribute('aria-label')+(count?' · '+count+(stage.dir==='ltr'?' unread':' לא נקראו'):'');
 if(button.dataset.kind===chatKind)chatKinds.title=button.title
}
// The Android pack installs its continuous gesture control here. Other
// hosts retain their menu while sharing selection, filters and counts.
const kindGlass=null;
function renderChatKind(){
 const en=stage.dir==='ltr';
 const labels=en?{both:'People and agents',people:'People',agents:'Agents'}:{both:'אנשים וסוכנים',people:'אנשים',agents:'סוכנים'};
 const group=en?'Chats with':'שיחות עם';
 if(kindGlass)return kindGlass.render(labels,group);
 if(menu.classList.contains('kindOptions'))menu.setAttribute('aria-label',group);
 for(const button of [...kindButtons,chatKinds]){
  const trigger=button===chatKinds,kind=trigger?chatKind:button.dataset.kind;
  if(trigger)button.dataset.kind=kind;
  else button.setAttribute('aria-checked',kind===chatKind);
  button.setAttribute('aria-label',(trigger?group+' ':'')+labels[kind]);
  if(!trigger)syncKindTitle(button);
  button.replaceChildren(...(kind==='both'?[iconEl('people'),iconEl('agents')]:[iconEl(kind),labels[kind]]))
 }
}
if(!kindGlass){
chatKinds.onclick=()=>{
 if(!menu.hidden)return hideMenu();
 menu.replaceChildren(...kindButtons);
 menu.classList.add('kindOptions');menu.setAttribute('role','menu');
 menu.setAttribute('aria-label',stage.dir==='ltr'?'Chats with':'שיחות עם');
 chatKinds.setAttribute('aria-expanded',true);menu.hidden=veil.hidden=false;
 kindButtons[kindKeys.indexOf(chatKind)].focus({preventScroll:true})
};
chatKinds.onkeydown=e=>{
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();chatKinds.click()}
};
menu.addEventListener('keydown',e=>{
 if(!menu.classList.contains('kindOptions'))return;
 if(e.key==='Tab')return hideMenu();
 const index=kindButtons.indexOf(e.target),n=kindButtons.length;
 const next={ArrowDown:(index+1)%n,ArrowUp:(index+n-1)%n,Home:0,End:n-1}[e.key];
 if(Number.isInteger(next)){e.preventDefault();kindButtons[next].focus()}
});
}
function notice(text){
 const el=by('notice');clearTimeout(noticeTimer);el.textContent=text;el.hidden=false;noticeTimer=setTimeout(()=>el.hidden=true,1850)
}
function inboxSource(all=false){
 const wa=window.waChat,feeds=window.chatFeeds,peers=window.agentPeer?.contacts()||[];
 const scope=inboxMain.lens(all);
 const rows=feeds?.rows(wa,scope)||(wa?.live?wa.rows.filter(scope.includes):[]);
 const local=chats.filter(t=>(t.agent||!wa?.live&&!feeds?.standalone)&&scope.includes(t));
 const result=[...rows,...local,...peers.filter(scope.includes)];
 const report=window.genieLab?.row();
 if(report&&mode!=='new'&&scope.includes(report))result.push(report);
 scope.finish();return savedNotes.size?result.map(draftInboxPreview):result
}
// A linked inbox search replaces the host's loaded page. Keep just the
// identities for the independent list picker until the unfiltered page returns.
let listRoster=null;
DRAFT_INBOX
INBOX_ARCHIVE
RECEIPT_PRIVACY
INBOX_SOURCES
INBOX_LAYOUT
LAB_CHAT
NAME_HINTS
// Track contacts, not a fixed pixel offset. A sync may promote one of the
// anchors itself, so follow the median movement of up to three nearby rows.
// Use layout coordinates here: the sheet may still be sliding back into view.
function inboxAnchor(rows){
 const y=box.scrollTop;
 if(y<=0||!rows.length)return;
 let lo=0,hi=rows.length;
 while(lo<hi){
  const mid=(lo+hi)>>>1;
  if(rows[mid].offsetTop<y)lo=mid+1;else hi=mid
 }
 const anchors=rows.slice(lo,lo+3).map(row=>({row,y:row.offsetTop}));
 return ()=>{
  const shifts=anchors.filter(a=>a.row.parentNode===chatRows).map(a=>a.row.offsetTop-a.y);
  if(!shifts.length)return;
  shifts.sort((a,b)=>a-b);
  // When only two remain, prefer the smaller adjustment to avoid following
  // a contact that moved all the way to the head of the inbox.
  const dy=shifts.length===2&&Math.abs(shifts[0])<Math.abs(shifts[1])?shifts[0]:shifts[shifts.length>>1];
  if(box.scrollTop!==y+dy)box.scrollTop=y+dy
 }
}
function inboxOrder(a,b){
 return Number(!!b.pinned)-Number(!!a.pinned)||(a.pinned&&b.pinned&&((b.pinRank||0)-(a.pinRank||0)))||draftInboxOrder(a,b)||(b.posts?.at(-1)?.at||0)-(a.posts?.at(-1)?.at||0)
}
// A closure created inside makeList must never retain the prior DOM.
// Live buttons would otherwise keep every row from earlier refreshes.
const inboxRowID=row=>row.dataset.contact||row.dataset.stack;
function sameInboxOrder(visible,prior){
 let i=0;
 for(const row of prior){
  if(row.classList.contains('gcTree'))continue;
  if(i>=visible.length||visible[i++].id!==inboxRowID(row))return false
 }
 return i===visible.length
}
function sameInboxPerson(row,t){
 const person=row?.chatPerson;
 if(!person||person.id!==t.id)return false;
 // WhatsApp objects belong to one linked account. Feed adapters and
 // paired agents instead emit new immutable snapshots for the same ID.
 if(t.wa)return person===(t.root||t);
 if(t.peer)return person.peer&&person.key===t.key&&person.providerRoom===t.providerRoom;
 return !!t.feed&&person.feed===t.feed&&person.sourceID===t.sourceID&&
  person.address===t.address&&person.account===t.account
}
function unchangedPreview(a,b){
 if(!a||!b||a.length!==b.length)return false;
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
 return true
}
function makeList(){
 nameHints.cancel();
 const wa=window.waChat,feeds=window.chatFeeds;
 const source=inboxSource();
 inboxMain.syncFilters(source);window.sourceStrip?.render?.();
 const list=inboxLists.get(filter),members=list?.members;
 const states=new Map(),archived=new Set();
 for(const t of source){
  const state=inboxArchive.snapshot(t);states.set(t,state);
  if(state.here)archived.add(t)
 }
 if(!wa?.live||!wa.query&&!search.value.trim())listRoster=null;
 else if(!wa.query&&!listRoster)listRoster=source.filter(t=>t.wa&&!archived.has(t))
  .map(({id,jid,name,archiveOwner})=>({id,jid,name,archiveOwner,wa:true}));
 for(const button of kindButtons){
  button.unread=source.reduce((n,t)=>n+((button.dataset.kind==='both'||kindFor(t)===button.dataset.kind)&&!archived.has(t)?t.unread:0),0);
  syncKindTitle(button)
 }
 const normalized=t=>(t??'').trim().toLocaleLowerCase().replace(/[׳’']/g,'');
 const query=normalized(search.value);
 const smsDigits=inboxMain.composeSource==='sms'&&smsDigitsOf(search.value.trim());
 const showArchive=mode==='inbox'&&filter==='all'&&!query&&inboxMain.anyArchived;
 let visible=source.filter(t=>inAudience(t)&&(mode==='new'||((mode==='archive')===archived.has(t))))
 .filter(t=>mode!=='inbox'||filter==='all'||(filter==='unread'&&t.unread)||(filter==='fav'&&t.fav)||(filter==='groups'&&t.group&&!t.broadcast)||inboxMain.matches(t,filter)||members?.has(t.id))
 .filter(t=>!query||(t.wa&&wa.query===search.value.trim())||normalized(t.name).includes(query)||(smsDigits&&t.address?.includes(smsDigits))||t.feedTerms?.some(term=>normalized(term).includes(query))||agentProfiles[t.id]?.role.includes(query)||(mode!=='new'&&t.posts.some(p=>normalized(p.text).includes(query))));
 if(mode==='new')visible.sort((a,b)=>a.name.localeCompare(b.name,inboxLabel('he','en')));
 else if(mode==='inbox'&&list?.rank)sortDraftList(visible,list);
 else visible.sort(inboxOrder);
 visible=inboxLayout.arrange(visible,states);
 // Keep decoded portraits and scroll anchors alive across sync and back.
 const prior=[...chatRows.children],current=new Map(prior.map(row=>[inboxRowID(row),row]));
 // Capture positions before a sync can insert or remove the archive row.
 const archiveChanged=by('archiveEntry').hidden===showArchive;
 const restore=!inboxLayout.changing&&(archiveChanged||!sameInboxOrder(visible,prior))?inboxAnchor(prior):null;
 inboxArchive.shortcut(showArchive);
 // Invalidate row labels on a new local day or after a possible time
 // zone change. No global cache of contacts or their timestamps.
 const today=new Date().setHours(0,0,0,0);
 const desired=[],focused=chatRows.contains(document.activeElement)?inboxRowID(document.activeElement):null;
 for(const item of visible){
  const t=item.stackLayout?item.items[0]:item;
  const match=query&&!normalized(t.name).includes(query)?t.posts.findLast(m=>normalized(m.text).includes(query)):null;
  const last=match||t.posts.at(-1),old=current.get(item.id);
  const same=item.stackLayout?old?.dataset.stack===item.id:sameInboxPerson(old,t);
  const timeAt=t.draftAt>1?t.draftAt:last?.at;
  const reuseTime=same&&old.timeAt===timeAt&&old.timeDay===today&&old.timeDir===stage.dir&&old.timeZoneRev===zoneRevision;
  const timeLabel=timeAt&&(reuseTime?old.timeLabel:dayLabel(timeAt,null));
  // Typing another letter of a contact's name doesn't change its row.
  // Keep the query for body matches, where the captured target can change.
  // Retain only the visible row's comparison fields. Avoid serializing
  // drafts, long previews or profile images into a second string.
  const archive=states.get(t);
  const key=(item.stackLayout||t.wa||t.feed||t.peer)&&[stage.dir,mode,archive.scope,archive.target,match?query:'',t.name,t.group,t.friend,t.draft,t.draftPreview,t.draftFeed,
   t.unread,t.fav,t.pinned,t.muted,t.online,t.avatar,t.portrait?.rev,last?.text,last?.kind,last?.at,last?.mine,last?.id,last?.wa,
   last?.receipt?.status,last?.feed,t.feedLabels,feeds?.unified,timeLabel,last?.seconds,last?.fileAudio,last?.once,last?.incomingPlayed,
   !!last?.voice,last?.audio instanceof Blob,last?.entities?JSON.stringify(last.entities):'',!!last?.note,!!(last?.photo||last?.upload||last?.placeholder)];
  if(item.stackLayout){
   key.push(item.open,item.pinned,item.items.length);
   for(const member of item.items)key.push(member.id,member.name,member.unread,member.avatar,member.portrait?.rev,member.online)
  }
  if(same&&unchangedPreview(key,old.signature)){
   if(!item.stackLayout){old.chatPerson=t.root||t;old.chatMatch=match;old.chatArchive=archive}
   old.timeDay=today;old.timeZoneRev=zoneRevision;desired.push(old);continue
  }
  const row=btn(null,'contact'+(t.unread?' unseen':''),()=>openRoom(row.chatPerson,row.chatMatch));
  row.chatPerson=t.root||t;row.chatMatch=match;row.chatArchive=archive;row.dataset.contact=t.id;if(t.agent)row.classList.add('agentRow');
  const label=node('div','about'),meta=node('div','meta'),summary=node('div','summary');
  meta.append(node('strong','',t.name));
  if(t.friend)meta.append(feeds.icon('genie'));
  // Only flags already rendered to the user. Provider IDs and content
  // remain with the host. A change to these flags invalidates the row key.
  if(mode!=='new'){
   row.toggleAttribute('data-markable',true);
   if(t.pinned)row.toggleAttribute('data-pinned',true);
   if(t.muted)row.toggleAttribute('data-muted',true);
   if(t.draft||t.draftPreview)row.toggleAttribute('data-draft',true)
  }
  if(mode==='new'){
   const line=inboxMain.composeSource==='sms'&&t.address&&t.address!==t.name?t.address:null;
   const detail=node('small','',line||t.feedLabels||agentProfiles[t.id]?.role||t.group||inboxLabel('הודעה פרטית','Private chat'));
   if(line)detail.dir='ltr';
   summary.append(detail)
  }
  else{
   if(archive.scope)meta.append(inboxArchive.badge(archive));
   if(t.pinned)meta.append(iconEl('selPin','selPinMark'));
   if(t.muted)meta.append(iconEl('selMute','selPinMark'));
   if(timeLabel)meta.append(node('time','',timeLabel));
   if(t.draft||t.draftPreview){
    const route=t.draftFeed||(t.wa&&!feeds.unified?'whatsapp':null);
    if(route)summary.append(feeds.icon(route));
    summary.append(node('small','',inboxLabel('טיוטה','Draft')+' · '+(t.draft||t.draftPreview)))
   }else if(last){
    if(last.feed||last.wa&&(t.feedLabels||!feeds.unified))summary.append(feeds.icon(last.feed||'whatsapp'));
    if(last.mine&&last.feed==='telegram'&&last.receipt)summary.append(window.waReceipts.mark(last));
    else if(last.mine&&!last.feed&&!t.peer&&(!last.wa||last.receipt||last.id&&last.kind!=='deleted'))summary.append(last.wa?window.waReceipts.mark(last):iconEl(last.local?'local':'seen'));
    const friend=last.wa&&window.genieFriends?.eligible(t)&&window.genieFriends.preview(last.text);
    const item=node('small','',friend||previewLabel(summary,last)||(last.wa?'WhatsApp':inboxLabel('תמונה','Photo')));item.dir='auto';
    if(!friend&&!isVoiceMessage(last)){
     if(last.feed==='telegram'){
      if(last.entities?.length)window.telegramMedia.text(last,item,item.textContent,null)
     }else if(!last.kind||['text','photo','video','file'].includes(last.kind)){
      formatLinkedPreview(item,item.textContent,last.mentions)
     }
    }
    summary.append(item)
   }else summary.append(node('small','',inboxLabel('שיחה חדשה','New chat')));
   if(t.unread)summary.append(node('span','count',t.unread));
   else if(t.fav)summary.append(iconEl('star','marker'))
  }
  label.append(meta);
  if(t.peer&&mode!=='new'&&t.feedLabels)label.append(node('small','gcIdentity',t.feedLabels));
  label.append(summary);
  if(key)Object.assign(row,{signature:key,timeLabel,timeAt,timeDay:today,timeDir:stage.dir,timeZoneRev:zoneRevision});
  row.append(t.wa&&same&&!item.stackLayout&&old.querySelector('.face')||avatar(t,desired.length>=14),label);
  if(item.stackLayout)inboxLayout.header(row,item,desired.length>=14);
  desired.push(row)
 }
 inboxLayout.members(desired);
 if(mode!=='new')window.agentPeer?.agentTrees?.(desired);
 // Retire replaced previews before ordering. A stale first child would
 // otherwise move every following contact, including the focused one.
 const keep=new Set(desired);
 for(const row of prior)if(!keep.has(row))row.remove();
 let cursor=chatRows.firstElementChild;
 for(const row of desired){
  if(row===cursor)cursor=cursor.nextElementSibling;
  else chatRows.insertBefore(row,cursor)
 }
 if(focused&&document.activeElement===document.body)desired.find(row=>inboxRowID(row)===focused)?.focus({preventScroll:true});
 if(!wa?.live&&!feeds?.standalone&&mode==='new'&&!inboxMain.composeSource&&chatKind!=='agents'&&query&&!chats.some(t=>!t.agent&&normalized(t.name)===query)){
  const name=search.value.trim().slice(0,48);
  const add=btn(null,'contact',()=>{
   const t={name,id:'local'+Date.now(),unread:0,posts:[]};chats.unshift(t);openRoom(t)
  });
  add.prepend(iconEl('plus','face'),node('strong','',inboxLabel('שיחה עם ','Chat with ')+name));chatRows.prepend(add)
 }
 if(!chatRows.children.length){
  const none=node('div','empty',null);
  none.append(iconEl(query?'search':'bubble'),node('div','',query?inboxLabel('לא נמצאו שיחות','No chats found'):mode==='archive'?inboxLabel('הארכיון ריק','Archive is empty'):filter==='unread'?inboxLabel('כל ההודעות נקראו','All messages read'):inboxLabel('אין כאן שיחות עדיין','No chats yet')));
  if(filter==='fav'&&!query)none.append(node('span','',inboxLabel('אפשר להוסיף שיחה למועדפים דרך פרטי השיחה.','Open chat info to add a conversation to favorites.')));
  if(mode==='inbox'&&!query&&filter==='all'){
   const id=inboxMain.active;
   none.append(btn(id==='main'?inboxLabel('עריכת הראשי','Edit Main'):inboxLabel('ערוצים וחיבורים','Channels and connections'),'',()=>feeds?.sources(id)));
   if(id!=='main')none.append(btn(inboxLabel('חזרה לראשי','Back to Main'),'',()=>inboxMain.select('main')))
  }else none.append(btn(inboxLabel('לכל השיחות','All chats'),'',()=>setMode('inbox')));
  chatRows.append(none)
 }
 wa?.decorate();feeds?.decorate();wa?.activity?.rows(prior,keep);
 superLists.sync(source);
 // The linked source may still have older pages. Do not report an empty
 // archive until those pages have actually been checked.
 if(mode==='archive'&&!query&&chatRows.querySelector('.waLoad')){
  const empty=chatRows.querySelector('.empty');
  if(empty)empty.replaceChildren(iconEl('archive'),node('div','',inboxLabel('אין שיחות בארכיון בעמודים שנטענו. אפשר לטעון שיחות ישנות יותר.','No archived chats loaded yet. Load older chats to check further.')))
 }
 if(query&&chatRows.querySelector('.empty')&&filter==='all'&&(!wa?.live||!inboxMain.searchesWhatsApp()||wa.query===search.value.trim())){
  nameHints.suggest((function*(){
   for(const t of source)if(inAudience(t)&&(mode==='new'||archived.has(t)===(mode==='archive')))yield t.name;
   if(chatKind==='agents'||mode==='archive')return;
   if(inboxMain.searchesWhatsApp())for(const t of listRoster||[])yield t.name;
   if(mode==='new'&&wa?.live)yield* wa.contactNames()
  })())
 }
 const ai=window.agentPeer?.providerEntry(mode==='new'&&inboxMain.allows('agents')&&!query);
 if(ai){
  const add=btn(null,'contact feedConnect',()=>window.agentPeer.connect()),copy=node('span','about');
  copy.append(node('strong','',stage.dir==='ltr'?'Connect with my agent':'חיבור לסוכן שלי'),node('small','',stage.dir==='ltr'?'Codex, Claude or another agent':'Codex, Claude או סוכן אחר'));
  add.append(iconEl('agents','face'),copy,iconEl('next','gcForward'));chatRows.querySelector('.empty')?.remove();chatRows.prepend(ai,add)
 }
 restore?.()
}
let compactSearch=false;
stage.addEventListener('deviceviewport',()=>{
 const layout=stage.deviceLayout;
 const compact=!!layout?.landscape&&layout.width<730&&innerWidth>560;
 if(compact!==compactSearch){compactSearch=compact;syncInboxSearch()}
});
function syncInboxSearch(){
 const label=inboxLabel;
 if(mode==='new'){
  search.placeholder=chatKind==='agents'?label('חיפוש לפי שם הסוכן או תחום','Search by agent name or specialty'):
   inboxMain.composeSource==='sms'?label('שם איש קשר או מספר טלפון','Contact name or phone number'):
   inboxMain.composeSource&&!inboxMain.allows('whatsapp')?label('חיפוש ב־','Search ')+window.sourceStrip.label(inboxMain.composeSource):
   window.chatFeeds?.standalone?label('שם איש קשר או מספר','Contact name or number'):
   window.waChat?.live?label('שם או מספר עם קידומת מדינה','Name or number with country code'):
   label('שם איש קשר או שם חדש','Contact name or new name')
 }else{
  search.placeholder=label(compactSearch?'חיפוש':chatKind==='agents'?'חיפוש בשיחות עם סוכנים':chatKind==='both'?'חיפוש בשיחות':'חיפוש בשיחות עם אנשים','Search')
 }
 kindGlass?.hint(mode!=='new'&&!compactSearch);
 search.setAttribute('aria-label',search.placeholder)
}
function syncDraftHint(){
 const hint=by('dictationBar').hidden?inboxLabel('הודעה','Message'):inboxLabel('מה לכתוב?','What should I write?');
 if(draft.placeholder!==hint)draft.placeholder=hint;
 if(draft.getAttribute('aria-label')!==hint)draft.setAttribute('aria-label',hint)
}
// Feedback only. No provider, assistant or device action is bound to Magic.
by('magicButton').onclick=event=>{
 const button=event.currentTarget;
 if(button.hidden||button.closest('[inert]')||glass.dataset.picking)return;
 const orb=button.querySelector('.magicOrb');
 for(const a of button.getAnimations({subtree:true}))if(a.id==='magicTap')a.cancel();
 const play=(el,frames,duration,delay=0)=>el.animate(frames,{id:'magicTap',duration,delay,easing:'ease-out'});
 if(reduced.matches){
  play(orb,[{opacity:.66},{opacity:1}],180);
  return
 }
 play(orb,[
  {transform:'scale(1)'},{transform:'scale(.85)',offset:.18},
  {transform:'scale(1.13)',offset:.42},{transform:'scale(1)'}
 ],640);
 play(orb.querySelector('svg'),[{transform:'rotate(-12deg)'},{transform:'rotate(360deg)'}],820,80);
 button.querySelectorAll('.magicBurst i').forEach((spark,i)=>{
  const angle=(i+.35)*Math.PI/4;
  const fly=(radius,scale)=>'translate('+Math.cos(angle)*radius+'px,'+Math.sin(angle)*radius*.69+'px) scale('+scale+')';
  play(spark,[
   {transform:fly(11,0),opacity:0},{transform:fly(24,1),opacity:1,offset:.25},
   {transform:fly(i%2?40:49,0),opacity:0}
  ],640+i%3*70,95+i%2*45)
 })
};
function syncInboxTitle(){
 syncDraftHint();
 const main=mode==='inbox',english=stage.dir==='ltr';
 by('boxTitle').textContent=main?(english?'Genie':'ג׳יני'):mode==='new'?inboxLabel('שיחה חדשה','New chat'):inboxLabel('ארכיון','Archive');
 chatKinds.hidden=!!inboxMain.composeSource;
 if(inboxMain.composeSource)by('boxTitle').textContent+=' · '+window.sourceStrip.label(inboxMain.composeSource);
 const magic=by('magicButton');
 magic.title=inboxLabel('קסם','Magic');magic.setAttribute('aria-label',magic.title);
 by('compose').setAttribute('aria-label',inboxLabel('שיחה חדשה','New chat'));
 by('inboxMore').setAttribute('aria-label',inboxLabel('אפשרויות','More options'));
 by('exitChat').hidden=main;
 by('exitChat').setAttribute('aria-label',english?'Back to chats':'חזרה לשיחות')
}
function focusInbox(){
 by(mode==='inbox'?'boxTitle':'exitChat').focus({preventScroll:true})
}
// Direction can be restored after startup or changed in Settings. Leave the
// current search, selection, scroll position and keyboard alone when it changes.
new MutationObserver(()=>{
 syncInboxTitle();syncInboxSearch();renderChatKind();renderInboxLists();
 if(!active)return makeList();
 // Relabel in place. Rebuilding the timeline would interrupt a playing
 // note. Keep the row dates in sync for later pagination and live appends.
 const days=new Map([['היום','Today'],['אתמול','Yesterday'],['תחילת שיחה','Start of conversation']]
  .map(([he,en])=>[inboxLabel(en,he),inboxLabel(he,en)]));
 for(const el of stream.querySelectorAll('.day:not(.waUnread),[data-date]')){
  const next=days.get(el.dataset.date??el.textContent);
  if(next){if(el.hasAttribute('data-date'))el.dataset.date=next;else el.textContent=next}
 }
 for(const el of stream.querySelectorAll('.stamp>.messageEdited'))el.textContent=inboxLabel('נערכה','Edited')
}).observe(stage,{attributes:true,attributeFilter:['dir']});
function setMode(next,view){
 composeVisit++;
 window.chatSelection?.resetSwipe();
 if(mode!==next)kindViews={};
 hideMenu();mode=next;filter=view?.filter||'all';search.value=view?.query||'';
 const agents=chatKind==='agents';
 renderChatKind();
 by('inbox').querySelector('[data-filter=groups]').hidden=agents;
 syncInboxTitle();
 by('compose').hidden=by('inbox').querySelector('.filters').hidden=mode!=='inbox';
 by('inboxMore').hidden=mode!=='inbox'&&!window.genieRealtime?.open;
 syncInboxSearch();search.maxLength=mode==='new'?48:140;
 for(const b of document.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',b.dataset.filter===filter);
 makeList();box.scrollTop=view?.top||0;
 if(mode==='new')search.focus({preventScroll:true})
}
search.oninput=()=>{if(mode==='new')composeVisit++;makeList();box.scrollTop=0};
search.onkeydown=e=>{
 if(e.key!=='Enter'||e.isComposing)return;
 e.preventDefault();
 // An empty IME action must never open the first room and mark it read.
 const value=search.value.trim();
 if(!value)return;
 if(inboxMain.composeSource==='sms'){
  const number=box.querySelector('[data-sms-number]');
  if(number)return number.click();
  // Never open a partial number, an unrelated first match or the system picker on Enter.
  const rows=box.querySelectorAll('[data-contact]');
  if(rows.length===1&&(!/[0-9]/.test(value)||rows[0].chatPerson?.address===smsDigitsOf(value)))rows[0].click();
  return
 }
 box.querySelector('.contact')?.click()
};
const inboxRail=by('inbox').querySelector('.filters'),listKey='genie.inbox.lists';
const inboxLists=new Map();
function inboxList(name,members,ordered){
 // Build the index only when opening storage or saving the editor. A list
 // order is private to this filter and never mutates a provider's pins.
 const rank=ordered?new Map(Array.from(members,(id,i)=>[id,i])):null;
 return {name,members,rank,orderedAt:Date.now()}
}
const storedLists=localRead(listKey,[]);
if(Array.isArray(storedLists))for(const entry of storedLists){
 if(entry?.id?.startsWith?.('custom-')&&typeof entry.name==='string'&&Array.isArray(entry.members))
  inboxLists.set(entry.id,inboxList(entry.name,new Set(entry.members),entry.ordered===true))
}
function clearInboxLists(){
 inboxLayout.clear();superListRules.clear();smartBroadcast.clear();
 listRoster=null;inboxLists.clear();kindViews={};filter='all';
 try{localStorage.removeItem(listKey)}catch{}
 renderInboxLists()
}
function pickInboxFilter(f){
 filter=f.dataset.filter;
 for(const b of inboxRail.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',b===f);
 f.scrollIntoView({block:'nearest',inline:'nearest'});
 makeList();box.scrollTop=0
}
// Keep capabilities on the original static controls. User lists and source
// queries have different effects even when they look identical.
const inboxFilterNames={all:['הכול','All'],unread:['לא נקראו','Unread'],fav:['מועדפים','Favorites'],groups:['קבוצות','Groups']}
for(const button of inboxRail.querySelectorAll(':scope > [data-filter]')){
 const key=button.dataset.filter;
 if(Object.hasOwn(inboxFilterNames,key))localAppActions.filter(button,'inbox',key,()=>{
  pickInboxFilter(button);
  return filter===key&&button.getAttribute('aria-pressed')==='true'
 },()=>button.parentElement===inboxRail&&button.dataset.filter===key&&mode==='inbox','filter',inboxFilterNames[key])
}
function renderInboxLists(){
 const en=stage.dir==='ltr';
 inboxRail.setAttribute('aria-label',en?'Filter chats':'סינון שיחות');
 inboxRail.querySelectorAll('.customFilter,.listAdd,.sourceFilter').forEach(b=>b.remove());
 inboxRail.querySelectorAll('[data-filter]').forEach(b=>{
  const names=inboxFilterNames[b.dataset.filter];
  if(Array.isArray(names)&&b.textContent!==names[en?1:0])b.textContent=names[en?1:0];
  b.onclick=()=>pickInboxFilter(b);b.setAttribute('aria-pressed',b.dataset.filter===filter)
 });
 for(const [id,list] of inboxLists){
  const b=btn(list.name,'customFilter',()=>filter===id?editInboxList(b,id):pickInboxFilter(b));
  b.dataset.filter=id;b.setAttribute('aria-pressed',id===filter);
  b.oncontextmenu=e=>{e.preventDefault();editInboxList(b,id)};
  inboxRail.append(b)
 }
 const add=btn('','listAdd',()=>editInboxList(add));
 add.append(iconEl('plus'));add.setAttribute('aria-label',en?'New list':'רשימה חדשה');inboxRail.append(add)
}
function editInboxList(trigger,id){
 const l=(he,en)=>stage.dir==='ltr'?en:he,list=inboxLists.get(id),selected=new Set(list?.members);
 let ordered=!!list?.rank,finishOrder,orderAnchor;
 const title=list?l('עריכת רשימה','Edit list'):l('רשימה חדשה','New list');
 const head=node('div','infoBar listHeader'),body=node('div','listBody'),rows=node('div','listRows scroll');
 const name=node('input'),find=node('input'),hint=node('small'),error=node('small','listError');
 name.value=list?.name||'';name.placeholder=l('לדוגמה, עבודה או משפחה','Example, Work or Family');
 find.type='search';find.placeholder=l('חיפוש אנשים, קבוצות וסוכנים','Search people, groups and agents');
 for(const input of [name,find]){
  input.autocomplete='off';
  const direction=()=>input.dir=input.value?'auto':stage.dir;
  direction();input.addEventListener('input',direction)
 }
 find.setAttribute('aria-label',find.placeholder);
 const label=node('label','',l('שם הרשימה','List name'));label.append(name);
 error.setAttribute('role','alert');
 const save=btn('','listSave',()=>commit(false));
 head.append(dockBtn('x',l('סגירה','Close'),closeChatInfo),node('h2','',title));
 if(list)head.append(dockBtn('trash',l('מחיקת רשימה','Delete list'),()=>commit(true)));
 const available=new Map();
 for(const t of listRoster||[])available.set(t.id,t);
 for(const t of inboxSource(true))available.set(t.id,t);
 const choices=[...available.values()].filter(t=>!inboxArchive.archived(t)).sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id)));
 function targetKind(){
  if(chatKind==='both')return chatKind;
  const kinds=new Set();
  for(const key of selected)if(available.has(key))kinds.add(kindFor(available.get(key)));
  return kinds.size>1?'both':kinds.values().next().value||chatKind
 }
 const arrange=btn('','listArrange',openOrder);
 function submitState(){
  arrange.disabled=selected.size<2&&!ordered;
  const arrangeLabel=ordered?l('הסדר שלי','My order'):l('סידור שיחות','Arrange chats');
  if(arrange.textContent!==arrangeLabel)arrange.replaceChildren(iconEl('pin'),document.createTextNode(arrangeLabel));
  const kind=targetKind();
  const open=kind===chatKind?'':kind==='agents'?l(' · הצגה בסוכנים',' · Open in Agents'):
   kind==='people'?l(' · הצגה באנשים',' · Open in People'):l(' · הצגה ביחד',' · Open in Both');
  save.textContent=(list?l('שמירה','Save'):l('יצירת רשימה','Create list'))+' · '+selected.size+open;
  save.disabled=!name.value.trim()||!selected.size
 }
 function refresh(){
  rows.replaceChildren();
  const q=find.value.trim().toLocaleLowerCase();
  const matches=choices.filter(t=>t.name.toLocaleLowerCase().includes(q));
  let next=0;
  function more(){
   for(const t of matches.slice(next,next+40)){
    const item=btn('','listMember',()=>{
     if(selected.has(t.id))selected.delete(t.id);else selected.add(t.id);
     item.setAttribute('aria-pressed',selected.has(t.id));submitState()
    });
    item.setAttribute('aria-pressed',selected.has(t.id));
    item.append(avatar(t),node('bdi','',t.name),iconEl('local'));rows.append(item)
   }
   next+=40
  }
  more();rows.scrollTop=0;
  if(!matches.length)rows.append(node('p','',l('לא נמצאו שיחות','No chats found')));
  rows.onscroll=()=>{if(next<matches.length&&rows.scrollTop+rows.clientHeight>rows.scrollHeight-180)more()}
 }
 function openOrder(){
  // Edits remain local to the draft. Keep unloaded or archived IDs in
  // their original slots, and never let the search narrow membership.
  const keys=[...selected],slots=[];
  for(let i=0;i<keys.length;i++){
   const t=available.get(keys[i]);
   if(t&&!inboxArchive.archived(t))slots.push(i)
  }
  const items=slots.map(i=>available.get(keys[i]));
  if(!ordered)items.sort(inboxOrder);
  const order=node('div','listOrder scroll'),edit=node('div','listOrderEdit');
  const orderTitle=l('סידור שיחות','Arrange chats');
  const heading=head.querySelector('h2');
  heading.textContent=orderTitle;chatInfo.setAttribute('aria-label',orderTitle);
  const help=node('small','',l('לחצו על מספר כדי לבחור מיקום ברשימה או על הסיכה כדי להעביר לראש. הנעיצות בוואטסאפ לא ישתנו.','Tap a number to choose a position in the list or the pin to move to the top. WhatsApp pins stay as they are.'));
  const lookup=node('input');
  lookup.type='search';lookup.autocomplete='off';lookup.dir=stage.dir;
  lookup.placeholder=l('חיפוש ברשימה','Search this list');lookup.setAttribute('aria-label',lookup.placeholder);
  lookup.oninput=()=>{lookup.dir=lookup.value?'auto':stage.dir;draw()};
  lookup.onkeydown=e=>{
   if(e.key!=='Enter'||e.isComposing)return;
   e.preventDefault();order.querySelector('.listPickRank')?.focus()
  };
  const announce=node('span','listAnnouncement');announce.setAttribute('role','status');
  const done=btn(l('חזרה לבחירה','Back to chats'),'listArrange',finish);
  const reset=btn(l('סדר התיבה','Use inbox order'),'listArrange',()=>{
   ordered=false;orderAnchor=null;items.sort(inboxOrder);draw();done.focus({preventScroll:true})
  });
  edit.append(done,reset);
  const previous=rows.scrollTop;
  function finish(){
   if(ordered){
    slots.forEach((slot,i)=>{keys[slot]=items[i].id});
    selected.clear();for(const key of keys)selected.add(key)
   }
   finishOrder=null;chatInfo.back=closeChatInfo;
   heading.textContent=title;chatInfo.setAttribute('aria-label',title);
   body.replaceChildren(label,hint,arrange,find,rows,error,save);
   rows.scrollTop=previous;submitState();arrange.focus({preventScroll:true})
  }
  function back(){
   if(!lookup.value)return finish();
   // Clearing a filter after a move should reveal the chat among its new
   // neighbors, without summoning the keyboard again on device Back.
   const row=document.activeElement?.closest('.listPosition');
   lookup.value='';lookup.dir=stage.dir;
   const target=draw(row?Number(row.dataset.rank):null);
   (target?.firstChild||done).focus({preventScroll:true});
   target?.scrollIntoView({block:'nearest'})
  }
  function chooseRank(row){
   const i=Number(row.dataset.rank),scroll=order.scrollTop;
   const title=l('העברה למיקום','Move to position'),bar=node('div','infoBar listHeader');
   const form=node('form','listBody listMove'),label=node('label'),field=node('input');
   const invalid=node('small','listError'),submit=node('button','listSave',l('העברה','Move'));
   function restore(){
    chatInfo.back=back;chatInfo.setAttribute('aria-label',orderTitle);
    chatInfo.replaceChildren(head,body);order.scrollTop=scroll;
    row.querySelector('.listPickRank').focus({preventScroll:true})
   }
   bar.append(dockBtn('x',l('ביטול','Cancel'),restore),node('h2','',title));
   field.autocomplete='off';field.inputMode='numeric';field.enterKeyHint='done';field.dir='ltr';field.value=i+1;
   label.append(node('bdi','',items[i].name),l('מיקום מתוך ','Position out of ')+items.length,field);
   invalid.setAttribute('role','alert');
   form.append(label,invalid,submit);
   form.onsubmit=e=>{
    e.preventDefault();
    const value=field.value.trim(),to=Number(value)-1;
    if(!/^[0-9]+$/.test(value)||to<0||to>=items.length){
     invalid.textContent=l('יש להזין מספר שלם בין 1 ל־','Enter a whole number between 1 and ')+items.length;
     field.setAttribute('aria-invalid','true');field.focus();field.select();return
    }
    restore();move(i,to,0)
   };
   field.oninput=()=>{field.removeAttribute('aria-invalid');invalid.textContent=''};
   chatInfo.back=restore;chatInfo.setAttribute('aria-label',title);
   chatInfo.replaceChildren(bar,form);field.focus();field.select()
  }
  // Search narrows only the rendered rows. Positions always index the
  // full available list, even when the user sees a single match.
  let first=0,next=0,matches=null;
  // Keep only a local draft anchor. Membership may change between visits
  // to Arrange. Prefer the same chat, otherwise resume at its nearest slot.
  order.addEventListener('focusin',e=>{
   const rank=Number(e.target.closest('.listPosition')?.dataset.rank);
   if(items[rank])orderAnchor={id:items[rank].id,rank}
  });
  function focusRank(row){
   row.firstChild.focus({preventScroll:true});row.scrollIntoView({block:'nearest'})
  }
  order.onkeydown=e=>{
   if(!e.target.matches('.listPickRank')||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
   const i=Number(e.target.parentElement.dataset.rank),at=matches?matches.indexOf(i):i;
   const count=matches?matches.length:items.length;
   const to=e.key==='Home'?0:e.key==='End'?count-1:e.key==='ArrowUp'?at-1:e.key==='ArrowDown'?at+1:null;
   if(to==null)return;
   e.preventDefault();
   if(to>=0&&to<count&&to!==at)focusRank(to>=first&&to<next?order.children[to-first]:draw(matches?matches[to]:to))
  };
  function position(row,i){
   row.dataset.rank=i;
   const [pick,top,up,down]=row.children;
   top.disabled=up.disabled=i===0;
   down.disabled=i===items.length-1;
   pick.firstChild.textContent=i+1;
   pick.setAttribute('aria-label',l('שינוי מיקום','Change position')+' · '+items[i].name+' · '+(i+1)+' / '+items.length)
  }
  function move(i,to,which){
   if(to===i||to<0||to>=items.length)return;
   items.splice(to,0,...items.splice(i,1));
   ordered=true;reset.disabled=false;
   let row;
   if(matches||to<first||to>=next){
    const prior=matches&&order.children[matches.indexOf(i)-first];
    const y=prior&&prior.offsetTop-order.scrollTop;
    row=draw(to);
    if(prior)order.scrollTop=row.offsetTop-y
   }
   else{
    row=order.children[i-first];
    order.insertBefore(row,order.children[to-first+(to>i?1:0)]||null);
    for(let j=Math.min(i,to);j<=Math.max(i,to);j++)position(order.children[j-first],j)
   }
   const buttons=row.children;
   (buttons[which].disabled?buttons[which===3?2:3]:buttons[which]).focus({preventScroll:true});
   row.scrollIntoView({block:'nearest'});
   announce.textContent=items[to].name+' · '+(to+1)+' / '+items.length
  }
  function draw(target){
   const q=lookup.value.trim().toLocaleLowerCase();
   matches=q?[]:null;
   if(q)items.forEach((t,i)=>{if(t.name.toLocaleLowerCase().includes(q))matches.push(i)});
   const count=matches?matches.length:items.length,at=matches?matches.indexOf(target):target;
   // Open one page around a long jump instead of building every skipped row.
   first=next=target==null?0:Math.max(0,Math.min(at-20,count-40));
   order.replaceChildren();reset.disabled=!ordered;
   function more(before=false){
    const start=before?Math.max(0,first-40):next,stop=before?first:Math.min(next+40,count);
    const batch=document.createDocumentFragment();
    for(let j=start;j<stop;j++){
     const rank=matches?matches[j]:j,t=items[rank],row=node('div','listPosition');
     const pick=btn('','listPickRank',()=>chooseRank(row));
     pick.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Home End');
     pick.append(node('small'),node('bdi','',t.name));row.append(pick);
     const labels=[l('לראש הרשימה','Move to top'),l('הזזה למעלה','Move up'),l('הזזה למטה','Move down')];
     labels.forEach((label,n)=>{
      const button=btn('','',()=>{
       const i=Number(row.dataset.rank);
       if(!matches&&n===2&&i+1===next&&next<count)more();
       if(!matches&&n===1&&i===first&&first>0)more(true);
       move(i,n===0?0:n===1?i-1:i+1,n+1)
      });
      button.setAttribute('aria-label',label+' · '+t.name);
      button.append(iconEl(n===0?'pin':'next'));row.append(button)
     });
     batch.append(row);position(row,rank)
    }
    if(before){
     const height=order.scrollHeight;
     first=start;order.prepend(batch);order.scrollTop+=order.scrollHeight-height
    }else{next=stop;order.append(batch)}
   }
   more();order.scrollTop=0;
   if(!items.length)order.append(node('p','',l('אין כרגע שיחות זמינות לסידור','No chats available to arrange right now.')));
   else if(!count)order.append(node('p','',l('לא נמצאו שיחות','No chats found')));
   announce.textContent=q?l('תוצאות בחיפוש · ','Search results · ')+count:'';
   order.onscroll=()=>{
    if(first>0&&order.scrollTop<180)more(true);
    if(next<count&&order.scrollTop+order.clientHeight>order.scrollHeight-180)more()
   };
   if(target!=null)return order.children[at-first]
  }
  finishOrder=finish;chatInfo.back=back;
  body.replaceChildren(edit,help,lookup,order,announce,error,save);
  if(orderAnchor&&items.length){
   const rank=items.findIndex(item=>item.id===orderAnchor.id);
   focusRank(draw(rank<0?Math.min(orderAnchor.rank,items.length-1):rank))
  }else{draw();done.focus({preventScroll:true})}
 }
 function commit(remove){
  if(!remove)finishOrder?.();
  const key=id||'custom-'+Date.now(),updated=new Map(inboxLists);
  if(remove)updated.delete(key);else updated.set(key,inboxList(name.value.trim(),selected,ordered));
  try{localStorage.setItem(listKey,JSON.stringify(Array.from(updated,([id,v])=>({id,name:v.name,members:[...v.members],ordered:!!v.rank}))))}
  catch{error.textContent=l('לא ניתן לשמור במכשיר','Could not save on this device');return}
  if(remove)inboxLayout.clear(key);
  else if(list&&(ordered!==!!list.rank||ordered&&JSON.stringify([...list.members])!==JSON.stringify([...selected])))inboxLayout.clear(key,true);
  if(remove){
   inboxLists.delete(key);
   for(const view of Object.values(kindViews))if(view.filter===key)view.filter='all'
  }else inboxLists.set(key,updated.get(key));
  closeChatInfo();
  // This list is a temporary destination. Only the audience picker changes
  // the user's remembered preference. Cancel keeps the original search.
  if(!remove){selectChatKind(targetKind());search.value=''}
  renderInboxLists();
  const target=remove?'all':key;
  const button=[...inboxRail.children].find(b=>b.dataset.filter===target);
  pickInboxFilter(button);button.focus({preventScroll:true})
 }
 hint.textContent=l('הרשימה תופיע כמסנן בראש השיחות במכשיר הזה','Your list will appear as a chat filter on this device.');
 name.oninput=submitState;find.oninput=refresh;submitState();refresh();
 body.append(label,hint,arrange,find,rows,error,save);
 chatInfo.restoreTo=trigger;chatInfo.back=closeChatInfo;chatInfo.setAttribute('aria-label',title);
 chatInfo.replaceChildren(head,body);chatInfo.hidden=false;by('inbox').inert=by('room').inert=true;
 name.focus({preventScroll:true})
}
renderInboxLists();
// Scope the preference to inbox search. A preview changes the live field
// without replacing its input, submitting a query or changing language.
const searchLookKey='genie.search.inbox.look';
const searchSurface=search.closest('.lookup');
function applySearchLook(value){
 if(value==='soft'||value==='deep')searchSurface.dataset.searchLook=value;
 else delete searchSurface.dataset.searchLook
}
applySearchLook(localRead(searchLookKey,'auto'));
function searchAppearanceItem(){
 const l=inboxLabel,title=l('עיצוב החיפוש','Search appearance'),more=by('inboxMore');
 const entry=btn(title,'searchLookEntry',()=>{
  hideMenu();
  const picker=node('div','searchLookPicker'),header=node('div','searchLookHead');
  const done=btn(l('סיום','Done'),'',hideMenu);
  header.append(node('strong','',title),done);picker.append(header);
  const group=node('div','searchLookOptions');
  group.setAttribute('role','group');group.setAttribute('aria-label',title);
  function sync(){
   for(const key of group.children)key.setAttribute('aria-pressed',String(key.dataset.look===(searchSurface.dataset.searchLook||'auto')))
  }
  for(const [look,name] of [['soft',l('רך','Soft')],['deep',l('עמוק','Deep')],['auto',l('אוטומטי','Auto')]]){
   const choice=btn(null,'searchLookChoice',()=>{
    applySearchLook(look);sync();
    try{localStorage.setItem(searchLookKey,JSON.stringify(look))}
    catch{notice(l('השינוי תקף עד לסגירה','Changed for this session only'))}
   });
   choice.dataset.look=look;
   choice.append(node('span','searchLookName',name));
   if(look==='auto'){
    choice.append(node('span','searchLookExplain',l('משתנה בזמן הקלדה','Changes while typing')))
   }else{
    const sample=node('span','searchLookSample');
    sample.setAttribute('aria-hidden','true');sample.dataset.searchLook=look;
    sample.append(iconEl('search'),node('span','',l('חיפוש בשיחות','Search chats')));
    choice.append(sample)
   }
   choice.append(iconEl('local','searchLookMark'));group.append(choice)
  }
  sync();picker.append(group);
  popMenu(more,[picker]);
  group.querySelector('[aria-pressed=true]').focus({preventScroll:true})
 });
 entry.prepend(iconEl('search'));return entry
}
function hideMenu(){
 if(menu.querySelector('.searchLookPicker')){
  menu.replaceChildren();by('inboxMore').focus({preventScroll:true})
 }
 stream.querySelector('.workBadge[aria-expanded]')?.removeAttribute('aria-expanded');
 if(menu.classList.contains('kindOptions')){
  menu.classList.remove('kindOptions');menu.removeAttribute('role');menu.removeAttribute('aria-label');menu.replaceChildren();
  chatKinds.setAttribute('aria-expanded',false);chatKinds.focus({preventScroll:true})
 }
 menu.hidden=veil.hidden=true;by('inboxMore').setAttribute('aria-expanded',false);by('roomMore').setAttribute('aria-expanded',false);
}
function popMenu(trigger,actions){
 if(!menu.hidden)return hideMenu();
 menu.replaceChildren();trigger.setAttribute('aria-expanded',true);
 for(const entry of actions){
  if(entry instanceof HTMLElement){menu.append(entry);continue}
  const [symbol,text,action,reason]=entry;
  const n=btn(text,'',()=>{hideMenu();reason?notice(reason):action()});
  if(reason)chatControls.explain(n,reason);
  if(symbol==='seen'){n.dataset.markListed='';n.disabled=receiptPrivacy.protectedMode()}
  n.prepend(iconEl(symbol));menu.append(n)
 }
 menu.hidden=veil.hidden=false;menu.scrollTop=0
}
veil.onclick=hideMenu;
by('compose').onclick=()=>setMode('new');
function markReadItem(){
 const agentsOnly=window.chatFeeds?.standalone;
 // Snapshot only the displayed audience and filter when opening the menu.
 // A refresh behind it must not silently include newer replies or other rows.
 const listed=new Map();
 for(const row of chatRows.children){
  const t=row.chatPerson;
  if(row.hidden||!t?.unread||row.chatArchive?.here||!inAudience(t)||agentsOnly&&!t.agent)continue;
  const last=t.posts.at(-1);
  listed.set(t.id,{unread:t.unread,tail:last?.id,at:last?.at,readThrough:t.readThrough})
 }
 if(agentsOnly&&!listed.size)return [];
 const label=agentsOnly?inboxLabel('סימון שיחות הסוכנים כנקראו','Mark agent chats as read'):
  search.value.trim()||filter!=='all'?inboxLabel('סימון השיחות המוצגות כנקראו','Mark listed chats as read'):
  inboxLabel('סימון הכול כנקרא','Mark all as read');
 return [['seen',label,async()=>{
  if(receiptPrivacy.protectedMode())return notice(receiptPrivacy.description());
  const refs=[],wa=[];
  for(const row of chatRows.children){
   const t=row.chatPerson,snapshot=listed.get(t?.id);
   if(row.hidden||!snapshot||!t.unread||row.chatArchive?.here||!inAudience(t))continue;
   const last=t.posts.at(-1);
   if(!t.providerRoom&&(snapshot.unread!==t.unread||snapshot.tail!==last?.id||snapshot.at!==last?.at))continue;
   if(t.peer)refs.push({...snapshot,id:t.id,key:t.key,providerRoom:t.providerRoom});
   else if(t.wa&&window.waChat.live)wa.push(t);
   else if(chats.includes(t))t.unread=0
  }
  const read=window.agentPeer?.markRead?.(refs);
  for(const t of wa){t.unread=0;window.waChat.change(t,'seen',false)}
  makeList();saveChat();
  if(await read===false)notice(inboxLabel('לא כל השיחות סומנו כנקראו','Some chats could not be marked as read'));
  else notice(inboxLabel('השיחות סומנו כנקראו','Chats marked as read'))
 }]]
}
function unifiedSwitch(){
 const feeds=window.chatFeeds;
 const toggle=btn(inboxLabel('שיחות מאוחדות','Unified chats'),'unifiedSwitch',()=>{
  feeds.setUnified(!feeds.unified);
  toggle.setAttribute('aria-checked',String(feeds.unified))
 });
 toggle.setAttribute('role','switch');
 toggle.setAttribute('aria-checked',String(feeds.unified));
 toggle.prepend(iconEl('people'));toggle.append(node('span','switchTrack'));
 return toggle
}
function inboxSettings(){runQuick({kind:'settings'})}
const realtimeOption=()=>['agents',inboxLabel('מצב זמן אמת','Realtime'),()=>window.genieRealtime.open()];
by('inboxMore').onclick=()=>popMenu(by('inboxMore'),mode!=='inbox'?[realtimeOption()]:[
 unifiedSwitch(),
 ...(superLists.canOpen()?[['layer','SuperLists',()=>superLists.open(by('inboxMore'))]]:[]),
 ...receiptPrivacy.controls(),
 ['settings',inboxLabel('הגדרות ג׳יני','Settings'),inboxSettings],
 ...(window.GenieWhatsApp?.notificationOptions?[['waAlert',inboxLabel('סגנון וצלילי התראות','Notification style and sounds'),()=>window.GenieWhatsApp.notificationOptions(stage.dir==='ltr')]]:[]),
 searchAppearanceItem(),
 ...(kindGlass?[['people',inboxLabel('בורר שיחות','Chat selector'),kindGlass.settings]]:[]),
 ...(window.genieBeta?[['people',inboxLabel('הפרופיל שלי','My profile'),()=>window.genieBeta.profiles()],['layer',inboxLabel('תוכנית בטא','Beta program'),()=>window.genieBeta.open()]]:[]),
 ...(window.genieLab?[['agents',inboxLabel('מעבדת ג׳יני','Genie Lab'),()=>window.genieLab.open()]]:[]),
 ['photo',mediaStorage.name(),mediaStorage.open],
 ...window.waChat.menuItems(false),
 ['bubble',stage.dir==='ltr'?'Message sources':'מקורות הודעות',()=>window.chatFeeds.sources()],
 ...markReadItem(),
 ['archive',inboxLabel('ארכיון','Archive'),()=>setMode('archive')],
 realtimeOption(),
 ['agents',inboxLabel('גרסאות ועדכונים','Releases'),()=>window.genieReleases.open()],
 ['phone',inboxLabel('חזרה למסך הבית','Back to home screen'),closeMessages]]);
function feedOptions(){
 const l=inboxLabel;
 popMenu(by('roomMore'),[
  ...(window.chatFeeds.telegramLibrary(active)?[
   ['search',l('חיפוש בשיחה','Search in chat'),()=>window.waChat.findLibrary(active,'all',false,null,true)],
   ['photo',l('מדיה וקבצים','Media and files'),()=>window.waChat.findLibrary(active,'media',false,null,true)]
  ]:[]),
  ['bubble',l('בחירת ערוץ','Choose platform'),()=>window.chatFeeds.choose()],
  ...mediaStorage.roomOptions(),favoriteOption(),...window.genieRealtime.fieldOptions(),...inboxArchive.roomOptions(active)
 ])
}
by('roomMore').onclick=()=>active?.feed||window.chatFeeds?.telegramLibrary(active)?feedOptions():popMenu(by('roomMore'),[
 ...(window.genieFriends?.eligible(active)?[['agents',window.genieFriends.title(),()=>window.genieFriends.open(active)]]:[]),
 ...(active?.wa&&!window.chatFeeds?.external()?[
  ['poll',inboxLabel('סקר חדש','New poll'),()=>window.waChat.createPoll(active)],
  ['search',inboxLabel('חיפוש בשיחה','Search in chat'),()=>window.waChat.findLibrary(active)],
  ['findDate',inboxLabel('מעבר לתאריך','Jump to date'),()=>window.waChat.dates.open()],
  ['photo',inboxLabel('מדיה וקבצים','Media and files'),()=>window.waChat.findLibrary(active,'media')]
 ]:[]),
 ...mediaStorage.roomOptions(),favoriteOption(),...window.genieRealtime.fieldOptions(),
 ...(window.chatFeeds?.external()?[]:[['agents',inboxLabel('כתיבה קולית חכמה','Smart dictation'),()=>startDictation(active,'',true)]]),
 ...(receiptPrivacy.protectedMode()?[]:[['bubble',inboxLabel('סימון כלא נקרא','Mark as unread'),()=>{active.unread=1;window.waChat.change(active,'seen',true);leaveRoom()}]]),
 ...inboxArchive.roomOptions(active)
]);
function favoriteOption(){
 return ['star',favoriteLabel(),toggleFavorite,window.chatFeeds?.external()&&inboxLabel('מועדפים אינם זמינים בערוץ הזה','Favorites are unavailable on this platform')]
}
function favoriteLabel(){
 return active.fav?inboxLabel('הסרה מהמועדפים','Remove from favorites'):inboxLabel('הוספה למועדפים','Add to favorites')
}
function updateFav(){
 by('star').innerHTML=graphic('star');by('star').setAttribute('aria-pressed',!!active.fav);
 by('star').setAttribute('aria-label',favoriteLabel())
}
async function toggleFavorite(){
 const t=active;if(!t||window.chatFeeds?.external())return;
 const flag=!t.fav;
 if(t.wa){
  const r=await window.waChat.action(t,'fav',{flag});
  if(t!==active||!window.waChat.live)return;
  if(r.error)return notice(inboxLabel('השינוי לא נשמר','Could not update favorites'))
 }
 t.fav=flag;updateFav();if(!t.wa)saveChat();
 notice(flag?inboxLabel('השיחה נוספה למועדפים','Added to favorites'):inboxLabel('השיחה הוסרה מהמועדפים','Removed from favorites'))
}
by('star').onclick=toggleFavorite;
let replyTarget=null;
function setReply(text='',target=null){
 replyTarget=target;quote=text;by('quoteBox').hidden=!text&&!previewURL;
 const label=by('quoteBox').querySelector('span');
 label.classList.remove('waFormatted','waFormatPreview');
 label.textContent=[previewURL?'צורפה תמונה':'',quote].filter(Boolean).join(' · ');
 if(target?.wa)formatLinkedPreview(label,label.textContent,target.mentions);
 updateDraft()
}
function clearAttachment(){
 if(previewURL)URL.revokeObjectURL(previewURL);
 previewURL=null;by('attach').value='';setReply()
}
by('cancelReply').onclick=clearAttachment;
const wishLinks=new WeakMap();
function refreshWishLink(post){
 const link=wishLinks.get(post);if(!link)return;
 const labels={bill:'למחשבון',table:workFor('table')?.done?'אישרת את השינוי':'מעקב אחר ההזמנה',opal:'לרקעים ולהנפשה','trip-kit':'לרשימת הציוד'};
 const fallback=post.wishId&&workFor(post.wishId)?.task?'פרטי המשימה':'למשאלה';
 link.dataset.action=post.wishId?'open':'save';
 link.dataset.wishLink=post.wishId||'';
 link.replaceChildren(iconEl(post.wishId?'agents':'plus'),
  node('span','',post.wishId?labels[post.wishId]||fallback:'שמירה למעקב'));
 if(post.wishId)link.append(iconEl('next'))
}
// One foreground decision, scoped to the initiating chat. The native modal
// owns tab order and makes the underlying conversation inert while open.
window.genieConsent=({title,detail,action,trigger,dir='auto',valid=()=>true})=>new Promise(resolve=>{
 const owner=active,jid=owner?.jid,route=glass.dataset.feedRoute;
 const dialog=node('dialog'),heading=node('h2','',title),body=node('p','',detail),row=node('div');
 let done=false;
 const current=()=>!document.hidden&&active===owner&&active?.jid===jid&&glass.dataset.feedRoute===route&&
  (!trigger||trigger.isConnected&&!trigger.closest('[hidden],[inert]'))&&valid();
 if(by('genieConsent')||!dialog.showModal||!current())return resolve(false);
 dialog.id='genieConsent';dialog.dir=stage.dir;dialog.lang=stage.dir==='ltr'?'en':'he';
 dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-modal','true');
 dialog.setAttribute('aria-labelledby',heading.id='consentTitle');
 dialog.setAttribute('aria-describedby',body.id='consentDetail');body.dir=dir;
 const cancel=btn(stage.dir==='ltr'?'Cancel':'ביטול','consentCancel',dismiss);
 const approve=btn(action,'consentGo',e=>{if(e.isTrusted)finish(current())});
 cancel.autofocus=true;
 row.append(cancel,approve);dialog.append(heading,body,row);
 const watch=new MutationObserver(()=>{if(!dialog.isConnected||!current())dismiss()});
 function finish(ok){
  if(done)return;
  done=true;watch.disconnect();
  window.removeEventListener('keydown',escape,true);
  window.removeEventListener('pagehide',dismiss);
  window.removeEventListener('popstate',dismiss);
  document.removeEventListener('visibilitychange',dismiss);
  dialog.close();dialog.remove();resolve(ok);
  if(!trigger)return;
  const restore=()=>{
   if(trigger.isConnected&&active===owner&&!document.hidden&&!by('genieConsent'))trigger.focus({preventScroll:true})
  };
  // The viewer re-enables Save in its own cleanup, after the decision resolves.
  if(trigger.disabled)requestAnimationFrame(()=>{if(document.activeElement===document.body)restore()});
  else restore()
 }
 function dismiss(){finish(false)}
 function escape(e){if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();dismiss()}}
 dialog.oncancel=e=>{e.preventDefault();dismiss()};
 dialog.onclose=dismiss;
 dialog.onclick=e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()
 };
 document.body.append(dialog);
 try{dialog.showModal()}catch{return dismiss()}
 window.addEventListener('keydown',escape,true);
 window.addEventListener('pagehide',dismiss);
 window.addEventListener('popstate',dismiss);
 document.addEventListener('visibilitychange',dismiss);
 watch.observe(document.body,{childList:true});
 watch.observe(stage,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','inert','data-feed-route']})
});
window.genieConsent.back=()=>{
 const d=by('genieConsent');if(!d)return false;
 d.querySelector('.consentCancel').click();return true
};
LINKED_FORMATTER
// A playback job or selection can outlive a row. Never let a long-lived
// post keep a detached subtree alive just to speed up receipt changes.
const mountedWhatsAppRows=new WeakMap();
function messageReactions(bubble,post){
 const reactions=btn('','waReactions',e=>{
  e.stopPropagation();window.chatSelection.reactionDetails(bubble)
 });
 reactions.setAttribute('aria-label',stage.dir==='ltr'?'See reactions':'הצגת תגובות');
 reactions.setAttribute('aria-haspopup','dialog');
 const grouped=new Map();
 let total=0;
 for(const r of post.reactions){
  const emoji=window.genieEmoji.canonical(r.emoji)||r.emoji;
  total+=r.count;
  grouped.set(emoji,(grouped.get(emoji)||0)+r.count)
 }
 // Three individual counts can overflow the chip on short group replies.
 const compact=grouped.size>3||grouped.size===3&&total>3;
 for(const [emoji,count] of grouped){
  if(reactions.childElementCount===3)break;
  const item=node('span',emoji===(window.genieEmoji.canonical(post.ownReaction)||post.ownReaction)?'myReaction':'');
  item.append(node('bdi','',emoji));
  if(!compact&&count>1)item.append(String(count));
  reactions.append(item)
 }
 if(compact)reactions.append(node('bdi','waReactionCount',String(total)));
 bubble.append(reactions)
}
function addPost(post,target=stream,replacing=false){
 const previous=target.lastElementChild?.dataset.date,date=dayLabel(post.at);
 if(!replacing&&date!==previous)target.append(node('div','day',date));
 const row=node('div','post '+(post.mine?'mine':'received'));row.dataset.date=date;
 row.chatPost=post;
 if(post.wa&&typeof WeakRef==='function')mountedWhatsAppRows.set(post,new WeakRef(row));
 if(post.wa&&post.kind==='notice'){
  row.className='post waHistoryNotice';row.dataset.waId=post.id;
  const label=node('span','',post.text);label.dir='auto';
  row.append(label,node('time','',displayTime(post.at)));
  target.append(row);return row
 }
 const bubble=node('div','bubble');bubble.tabIndex=0;bubble.setAttribute('aria-haspopup','dialog');
 const telegram=post.feed==='telegram';
 const directCard=post.feed==='genie'&&!post.media&&!post.poll&&window.genieFriends?.shared(post.text);
 if(post.wa){row.dataset.waId=post.id;window.waChat.media(post,bubble)}
 else if(directCard)window.waChat.media({shared:directCard,jid:active.jid,direct:true},bubble);
 else if(post.feed==='genie'&&post.media){
  window.waChat.media({...post.media,id:'direct:'+post.media.token,direct:true,mine:post.mine,contactJid:active?.jid},bubble)
 }
 else if(telegram)window.telegramMedia.render(post,bubble);
 else if(post.feed&&post.sender&&!post.mine){
  const name=node('bdi','waSender',post.sender);name.dir='auto';bubble.append(name)
 }
 if(post.wa&&(post.reply||post.replyBlocked)){
  const player=bubble.lastElementChild;
  window.waChat.quotes.render(post,bubble);
  // The quote introduces the reply, including when its body is audio.
  if(player?.classList.contains('waPlayer'))bubble.insertBefore(bubble.lastElementChild,player)
 }
 else if(post.reply&&!telegram){
  const snippet=node('div','snippet',post.reply);snippet.dir='auto';
  formatLinkedPreview(snippet,post.reply);bubble.append(snippet)
 }
 const url=photos[post.photo]||localPhotos.get(post.upload);
 if(url){
  const imgBtn=btn(null,'picture',e=>{
   e.stopPropagation();by('picture').querySelector('img').src=url;by('picture').hidden=false;
   by('closePicture').focus({preventScroll:true})
  });
  const img=new Image();img.src=url;img.alt='פתיחת תמונה';img.width=256;img.height=164;
  if(post.upload)img.onload=()=>{
   if(!stream.contains(img))return;
   const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<2;
   img.style.height='auto';
   if(pinned&&!stream.querySelector('[data-jump]'))stream.scrollTop=stream.scrollHeight
  };
  imgBtn.append(img);bubble.append(imgBtn)
 }else if(post.placeholder)bubble.append(node('div','caption','התמונה לא נשמרה לאחר הרענון'));
 if(post.note)renderNote(post,bubble);
 const body=directCard?'':post.wa?post.caption??(post.kind==='audio'?'':post.text):post.media?post.media.caption:post.text;
 if(body&&!(post.wa&&window.genieFriends?.render(post,bubble))){const caption=node('div','caption',body);caption.dir='auto';
  const count=!post.photo&&!post.upload&&(!post.kind||post.kind==='text')&&window.genieEmoji?.emojiCount(body);
  if(count&&!(telegram&&post.entities?.length))caption.classList.add('onlyEmoji'+count);
  else if(telegram)window.telegramMedia.text(post,caption,body,bubble);
  else if(!post.kind||post.kind==='text'||post.caption||post.media?.caption){
   const preview=formatLinkedText(caption,body,post.mentions,post.linkPreview);
   if(preview)bubble.append(preview)
  }
  // Plain text reserves room for its receipt at the end of the last line.
  const first=bubble.firstElementChild;
  const lead=first?.classList.contains('waSender')?first.nextElementSibling:first;
  if(!count&&(!lead||!lead.nextElementSibling&&lead.matches('.waQuote,.snippet')))bubble.classList.add('inlineStamp');
  bubble.append(caption)}
 if((post.wa||post.feed==='genie')&&post.poll)window.waChat.renderPoll(post,bubble);
 if(post.wishId||(active?.agent&&post.mine&&post.local&&post.text)){
  const link=btn(null,'wishLink',e=>{
   e.stopPropagation();
   if(post.wishId)openWishFromChat(post.wishId);
   else saveChatAsWish(active,post)
  });
  wishLinks.set(post,link);refreshWishLink(post);bubble.append(link)
 }
 const stamp=node('span','stamp');
 stamp.append(node('time','',displayTime(post.at)));
 if(post.feed||post.wa&&window.chatFeeds?.mixed())stamp.prepend(window.chatFeeds.icon(post.feed||'whatsapp'));
 if(post.outgoingState)stamp.append(window.outgoingUI.status(post.outgoingState));
 else if(post.feed==='genie'&&post.mine){
  const receipt=window.waReceipts.mark({receipt:{status:3}});
  if(stage.dir==='ltr')receipt.setAttribute('aria-label','Delivered');
  stamp.append(receipt)
 }
 else if(post.feed&&post.mine)stamp.append(telegram&&post.receipt?window.waReceipts.mark(post):window.outgoingUI.status('sent'));
 else if(!post.feed&&post.mine&&post.kind!=='deleted')stamp.append(post.wa?window.waReceipts.mark(post):iconEl(post.local?'local':'seen'));
 // Keep captions and their receipts together. Bare photos and videos carry
 // the same live timestamp, source and receipt over the bottom of the frame.
 const mediaMeta=(post.wa||post.media)&&!body&&bubble.querySelector('.waMediaMeta');
 const player=!body&&bubble.classList.contains('waVoiceNote')&&bubble.querySelector('.waPlayer');
 (player||mediaMeta||bubble).append(stamp);
 if(post.wa&&post.quickReplies)window.waChat.renderQuickReplies(post,bubble);
 if(post.feed){
  row.dataset.feed=post.feed;bubble.removeAttribute('aria-haspopup');
  if(!telegram){bubble.removeAttribute('tabindex');row.append(bubble);target.append(row);return row}
 }
 if(post.star)stamp.prepend(iconEl('star','messageStar'));
 if(post.wa||telegram||post.reactions?.length||post.edited){
  if(post.edited)stamp.prepend(node('small','messageEdited',inboxLabel('נערכה','Edited')));
  if(post.reactions?.length)messageReactions(bubble,post);
  if(post.wa||telegram){row.append(bubble);target.append(row);if(post.wa)window.waChat.workBadge(row);return row}
 }
 bubble.title='לחיצה לתגובה';bubble.tabIndex=0;
 bubble.onclick=()=>{setReply(post.note?voiceMessageLabel(post.seconds,post.once):post.text||inboxLabel('תמונה','Photo'));draft.focus({preventScroll:true})};
 bubble.onkeydown=e=>{if(e.target===bubble&&(e.key==='Enter'||e.key===' ')){e.preventDefault();bubble.click()}};
 row.append(bubble);target.append(row);return row
}
let retireHistory,inboxFindReturn;
// A jump to the latest messages replaces the timeline, never its editor.
function replaceRoomTimeline(t,match=null){
 const fragment=document.createDocumentFragment();let scrollTo;
 for(const msg of roomTimeline(t)){const item=msg.callEvent?addCallEvent(msg,msg===match,fragment):addPost(msg,fragment);if(msg===match)scrollTo=item}
 window.groupAlbums(fragment);
 stream.replaceChildren(fragment);
 window.waChat?.bind(t);
 if(!t.feed&&!t.posts.length)stream.append(node('div','day',inboxLabel('תחילת שיחה','Start of conversation')));
 return scrollTo
}
function openRoom(t,match=null,loaded=false){
 if(t.lab)return window.genieLab.open();
 window.chatSelection?.resetSwipe();
 if(t.peer)return window.agentPeer.open(t,!t.providerRoom&&mode!=='new'&&match?.id?{id:match.id,term:search.value.trim()}:null);
 if(t.wa&&!loaded)return window.waChat.open(t);
 if(active&&active!==t)leaveRoom();
 if(!inAudience(t))defaultChatKind(kindFor(t));
 clearTimeout(retireHistory);hideMenu();active=t;if(!t.feed&&!t.wa&&!receiptPrivacy.incognito())t.unread=0;
 who.replaceChildren(avatar(t));const name=node('div');
 const subtitle=t.feed?t.feedLabels:t.wa?t.group||'WhatsApp':t.agent?agentProfiles[t.id].role+' · הדגמה':t.group||(t.online?t.id==='daniel'?'מחובר כעת':'מחוברת כעת':'הודעה פרטית');
 name.append(node('strong','',t.name),node('small','',subtitle));who.append(name);updateFav();
 const scrollTo=replaceRoomTimeline(t,match);
 if(mode==='new')setMode('inbox');
 by('inbox').inert=true;by('room').inert=false;glass.classList.add('thread');
 syncThread();
 draft.value=window.chatFeeds?.initialDraft(t)??(window.waChat?.pendingText(t)?'':t.draft??'');clearAttachment();restoreNote(t);
 if(scrollTo){
  window.revealAlbumItem(scrollTo);
  scrollTo.dataset.jump='';
  stream.scrollTop=scrollTo.offsetTop-stream.clientHeight*.38
 }
 else stream.scrollTop=stream.scrollHeight;
 by('leaveRoom').focus({preventScroll:true});if(!t.wa)saveChat()
}
function leaveRoom(){
 window.genieRealtime?.leaveField();
 inboxFindReturn=null;
 window.chatSelection?.close();dismissChatExtras();
 if(!by("dictationBar").hidden)endDictation();
 if(!active)return;
 storeDraft(true);
 const linkedRoom=active.wa||active.feed;
 if(active.feed){stream.replaceChildren();who.replaceChildren();draft.value=''}
 if(active.wa){
  // Retain a lightweight inbox preview, never a gallery, reply tree or
  // search window. The next open reads the authorized local database.
  const last=active.historical?active.inboxPreview:active.posts.at(-1);
  active.inboxPreview=last&&linkedInboxPreview(last);
  active.posts=active.inboxPreview?[active.inboxPreview]:[];
  active.historical=false;
  retireHistory=setTimeout(()=>{if(!active){stream.replaceChildren();who.replaceChildren()}},360)
 }
 const previous=active;
 active=null;window.waChat?.bind(null);receiptPrivacy.leave(previous);hideMenu();hideEmojis();clearAttachment();by('picture').hidden=true;
 by('room').inert=true;by('inbox').inert=false;glass.classList.remove('thread');
 makeList();if(!linkedRoom)saveChat();
 if(!glass.inert)focusInbox()
}
function backFromRoom(){
 if(backFromNote())return;
 const resume=inboxFindReturn;
 leaveRoom();
 if(resume)window.waChat?.findLibrary(null,resume.category,false,resume)
}
// The textarea owns wrapping. The thread's ResizeObserver already preserves
// a pinned bottom edge when the composer changes height.
const autoDraft=CSS.supports('field-sizing','content');
let draftHeight=23,draftHeld=false;
if(autoDraft){
 draft.style.setProperty('field-sizing','content');
 new ResizeObserver(([entry])=>{
  if(!stage.imeSliding&&entry.contentRect.height)draftHeight=entry.contentRect.height
 }).observe(draft)
}
function sizeMessageDraft(){
 if(stage.imeSliding){
  // Native controls are still moving at their original size. Keep the
  // latest text, then apply any new line count at the settled viewport.
  if(!draftHeld&&autoDraft)draft.style.height=draftHeight+'px';
  draftHeld=true;return
 }
 if(autoDraft){
  if(draftHeld)draft.style.removeProperty('height')
 }else{
  // Older WebViews need manual sizing. At one row, overflow is measurable
  // directly. Only taller fields need resetting to measure shrinkage.
  if(draftHeight>23)draft.style.height='auto';
  draftHeight=Math.max(23,Math.min(115,draft.scrollHeight));
  if(draftHeight>23)draft.style.height=draftHeight+'px'
 }
 draftHeld=false
}
stage.addEventListener('deviceviewport',()=>{if(draftHeld)sizeMessageDraft()},true);
function storeDraft(flush=false){
 if(!active||window.chatFeeds?.keepDraft(active)||window.waChat?.holdSubmittedDraft(active,flush))return;
 if(!active.wa&&active.draft!==draft.value)active.draftAt=draft.value?Date.now():0;
 active.draft=draft.value;window.waChat?.rememberDraft(active,flush)
}
function updateDraft(){
 chatControls.syncRoom();
 sizeMessageDraft();
 storeDraft()
}
draft.oninput=updateDraft;
// Keep the editing session through the Send → microphone swap. Do this
// during the press, never by stealing focus back after a network reply.
function keepTypingOnSend(button,field){
 function preserve(e){
  if(e.isPrimary!==false&&e.button===0&&
    (document.activeElement===field||field.hasAttribute('data-platform-paint')))e.preventDefault()
 }
 button.addEventListener('pointerdown',preserve);
 button.addEventListener('mousedown',preserve)
}
keepTypingOnSend(by('send'),draft);
draft.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat&&!by('send').disabled)by('sendForm').requestSubmit()}};
by('sendForm').onsubmit=e=>{
 e.preventDefault();const text=draft.value.trim();if(!active||draft.readOnly||(!text&&!previewURL))return;
 if(window.chatFeeds?.submit(active,text,replyTarget))return;
 if(active.wa)return window.waChat.send(active,text,replyTarget);
 composeTrace.sent(active,text);
 const wasDictated=active.voiceDraft||!by('dictationBar').hidden;active.voiceDraft=false;
 const msg={text,at:Date.now(),mine:true,local:true,reply:quote};
 if(!by('dictationBar').hidden)endDictation();
 if(previewURL){msg.upload=crypto.randomUUID();localPhotos.set(msg.upload,previewURL);previewURL=null}
 active.posts.push(msg);active.archived=false;active.draft='';active.draftAt=0;active.draftSentAt=msg.at;chats.splice(chats.indexOf(active),1);chats.unshift(active);
 stream.querySelector('[data-jump]')?.removeAttribute('data-jump');
 draft.value='';clearAttachment();hideEmojis();const el=addPost(msg);saveChat();stream.scrollTop=stream.scrollHeight;
 window.outgoingUI.pop(el);
 if(!draft.hasAttribute('data-platform-paint'))draft.focus({preventScroll:true});
 // Genie can open the same tools from typed requests. Never interpret dictated drafts or replies to other people.
 if(active.id==='genie'&&text&&!msg.upload&&!msg.reply&&!wasDictated){
  const parsed=geniePrefs.matches(text)?{kind:'settings',text}:parseQuick(text);
  if(parsed.kind)runQuick(parsed)
 }
};
by('photo').onclick=()=>{if(active&&!active.feed&&!active.wa)by('attach').click()};
by('camera').onclick=()=>{if(active&&!active.feed&&!active.wa)by('capturePhoto').click()};
by('attach').onchange=by('capturePhoto').onchange=e=>{
 const img=e.target.files[0];e.target.value='';if(!img||!active||active.feed||active.wa)return;
 if(!/^image\/(jpeg|png|gif|webp)$/.test(img.type)||img.size>12*1024*1024){notice('אפשר לצרף תמונה עד 12 מ״ב');return}
 if(previewURL)URL.revokeObjectURL(previewURL);
 previewURL=URL.createObjectURL(img);setReply(quote)
};
by('picture').onclick=()=>by('picture').hidden=true;
EMOJI_PICKER
SELECTION_ACTIONS
DOCK_LOGIC
function goBack(){
 if(typeof closeConversationZoom==='function'&&closeConversationZoom())return;
 if(window.genieRealtime?.back())return;
 if(window.sourceStrip?.back())return;
 if(window.genieConsent.back()||window.genieLab?.back())return;
 if(window.agentPeer?.back())return;
 if(window.genieCamera?.back())return;
 if(window.waUpload?.back())return;
 if(window.chatSelection?.back()||window.genieEmoji?.back())return;
 if(!by('picture').hidden){by('picture').hidden=true;return}
 if(!chatInfo.hidden)return chatInfo.back();
 if(voiceNote)return backFromRoom();
 if(!by("utilities").hidden&&by("floatPill").hidden)return quickBack();
 if(!by("dictationBar").hidden)return endDictation();
 if(!menu.hidden)return hideMenu();
 if(!active&&kindGlass?.back())return;
 if(!by('emojis').hidden)return hideEmojis();
 if(window.waChat?.cancelInboxOpen?.())return;
 if(dockBack())return;
 if(active&&window.waChat?.quotes.restore())return;
 if(active)return backFromRoom();
 if(mode!=='inbox')return setMode('inbox');
 closeMessages()
}
by('leaveRoom').onclick=backFromRoom;
by('exitChat').onclick=goBack;
// Home exits the whole presentation. Back still unwinds one level.
const homeKey=by('gesture');
function syncHomeKey(){
 homeKey.disabled=!(stage.classList.contains('in-chat')||stage.dataset.open==='true'||
   !by('floatLayer').hidden||!by('gcLayer').hidden||!by('clockAlert').hidden||!by('phoneToast').hidden)
}
const homeState=new MutationObserver(syncHomeKey);
homeState.observe(stage,{attributes:true,attributeFilter:['class','data-open']});
for(const id of ['floatLayer','gcLayer','clockAlert','phoneToast'])
 homeState.observe(by(id),{attributes:true,attributeFilter:['hidden']});
function prepareHome(){
 // Stopping a draft or a voice note must never send it.
 if(active){storeDraft(true);if(!active.wa&&!active.feed)saveChat()}
 parkNote();stopNotePlayback();releaseCallAudio();
 if(call||silent)stop();
 document.activeElement?.blur()
}
function returnToLine(){
 if(stage.hasAttribute('data-home-fold'))return;
 stage.setAttribute('data-home-fold','');
 prepareHome();
 const effects=[];
 const finish=()=>{
  if(!stage.hasAttribute('data-home-fold'))return;
  hideUtilities();closeMessages();
  by('phoneToast').hidden=true;
  // Hide ringing UI without approving an action or completing a reminder.
  for(const entry of remindersQueue.splice(0))entry.silence?.();
  by('clockAlert').hidden=true;stage.removeAttribute('data-ringing');
  for(const a of effects)a.cancel();
  void glass.offsetWidth;
  stage.removeAttribute('data-home-fold');syncHomeKey();
  line.focus({preventScroll:true})
 };
 if(reduced.matches||!stage.animate)return finish();
 const screen=stage.getBoundingClientRect(),position=getComputedStyle(stage).getPropertyValue('--pos').trim();
 const center=screen.top+screen.height*(position.endsWith('%')?parseFloat(position)/100:.8305085);
 const timing={duration:295,easing:'cubic-bezier(.32,0,.18,1)',fill:'forwards'};
 // The dock's positioning wrapper has zero height. Clip the visible
 // children individually so compact and expanded cards both reach the line.
 for(const el of [glass,...by('floatLayer').children,by('gcLayer'),by('phoneToast'),by('clockAlert')]){
  if(el.hidden||el===glass&&!stage.classList.contains('in-chat'))continue;
  const r=el.getBoundingClientRect();
  if(!r.height||getComputedStyle(el).visibility==='hidden')continue;
  const y=Math.max(0,Math.min(100,100*(center-r.top)/r.height));
  const shift=(center-(r.top+r.height*y/100))*el.offsetHeight/r.height;
  // The expanded sheet already uses translate to center itself.
  // Compose the travel with that offset so the first frame stays put.
  if(Math.abs(shift)>.01)effects.push(el.animate([{translate:'0 0'},{translate:'0 '+shift+'px'}],
   {...timing,composite:'add'}));
  effects.push(el.animate([{clipPath:'inset(0% 0 0% 0)',opacity:1},
    {clipPath:'inset('+y+'% 0 '+(100-y)+'% 0)',opacity:0}],timing))
 }
 if(!effects.length)return finish();
 Promise.allSettled(effects.map(a=>a.finished)).then(finish)
}
homeKey.onclick=returnToLine;
function syncPhone(open){
 glass.inert=!open;by('home').inert=open;
 by('openApp').setAttribute('aria-expanded',open);
 by('openApp').querySelector('b').textContent=open?'חזרה למסך הבית':'פתיחת הודעות';
 syncHomeKey();
 by('explain').textContent=open?'הפס נשאר זמין בכל לשונית. לחיצה עליו פותחת שיחה קולית עם נימה.':'לחיצה על פס האור מתחילה שיחה. להפעלה בלי מגע, הפעילו ״הפעלה קולית״ ואמרו ״היי ג׳יני״. אם תבקשו טיימר, הוא יופיע מעל הפס.';
 updateLine()
}
function openMessages(){
 if(!by('utilities').hidden)leaveWidgetInPlace();
 if(stage.classList.contains('in-chat'))return;
 if(!panel.hidden)setPanel(false);
 if(main.classList.contains('closeup'))setScale(false);
 clearTimeout(coverTimer);
 focusPhone();
 stage.classList.add('in-chat');
 syncPhone(true);switchDock('chat',true);
 focusInbox()
}
function closeMessages(){
 window.genieLab?.close();
 window.chatSelection?.close();
 releaseCallAudio();dismissChatExtras();
 if(!by("utilities").hidden)leaveWidgetInPlace();
 if(!by("dictationBar").hidden)endDictation();
 if(!stage.classList.contains('in-chat'))return;
 clearTimeout(coverTimer);stage.classList.remove('in-chat');
 syncPhone(false);hideMenu();by('picture').hidden=by('notice').hidden=true;
 line.focus({preventScroll:true});
 coverTimer=setTimeout(()=>{if(!stage.classList.contains('in-chat')){leaveRoom();setMode('inbox');switchDock('chat',true)}},reduced.matches?0:280)
}
by('openApp').onclick=()=>stage.classList.contains('in-chat')?returnToLine():openMessages();
by('appChat').onclick=by('appMessages').onclick=openMessages;
const request=new URLSearchParams(location.search);
if(request.has('phone')){main.classList.add('focused');fitScreen()}else if(request.has('dock'))setScale(true);
setMode('inbox');
if(request.has('messages'))requestAnimationFrame(()=>requestAnimationFrame(()=>{
 openMessages();const id=request.get('messages');if(id)jumpChat(id)
}));
