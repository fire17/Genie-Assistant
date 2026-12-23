// Keep the demo's dates stable across reloads with the corresponding chat session.
const callEpoch=(()=>{
 const key='nima.calls.start.v1';
 try{
  const previous=Number(sessionStorage.getItem(key));
  if(previous>0&&previous<=nowDate&&sessionStorage.getItem(sessionKey))return previous;
  sessionStorage.setItem(key,String(nowDate))
 }catch{}
 return nowDate
})();
const callLabels={incoming:'שיחה נכנסת',outgoing:'שיחה יוצאת',missed:'שיחה שלא נענתה'};
const callHistory=[
 ['genie','outgoing',3,18,'מצב שקט'],['maya','missed',6,0],
 ['concierge','outgoing',13,51,'שינוי ההזמנה'],['daniel','outgoing',42,187],
 ['tamar','incoming',102,507],['studio','outgoing',1456,216,'רקעים לטלפון'],
 ['maya','outgoing',1480,1062],['yonatan','missed',1620,0],
 ['planner','outgoing',1860,93,'הטיול לצפון'],['ella','incoming',1920,274],
 ['dad','missed',2480,0],['noa','incoming',3050,82],['daniel','outgoing',3210,34]
].map(([id,direction,minutes,secs,topic],index)=>({id,direction,at:callEpoch-minutes*60000,secs,topic,index,callEvent:true}));
const callTime=secs=>Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
let callAudience='all';

// Call markers are views over the log. They never replace a post, unread count or inbox preview.
function roomTimeline(contact){
 return contact.posts.concat(callHistory.filter(event=>event.id===contact.id)).sort((a,b)=>a.at-b.at)
}
function addCallEvent(entry,selected,target=stream){
 const date=dayLabel(entry.at),label=callLabels[entry.direction];
 if(target.lastElementChild?.dataset.date!==date)target.append(node('div','day',date));
 const marker=btn(null,'callEvent '+entry.direction+(selected?' selected':''),()=>openChatInfo(entry));
 marker.dataset.date=date;marker.dataset.event=entry.index;
 marker.append(iconEl(entry.direction),node('span','',entry.topic?'שיחה · '+entry.topic:label));
 if(entry.secs)marker.append(node('bdi','',callTime(entry.secs)));
 marker.append(node('time','',displayTime(entry.at)));
 target.append(marker);return marker
}

function callRow(entry,person,handlers){
 const row=node('div','callRow');
 const time=displayTime(entry.at),day=dayLabel(entry.at),label=callLabels[entry.direction];
 const details=btn(null,'recent '+entry.direction,()=>{
  if(handlers)return handlers.details();
  if(detail===null)scrollPlaces.calls=page.querySelector('.pageList').scrollTop;
  detail=entry.index;renderDock()
 });
 details.setAttribute('aria-label','פרטי שיחה עם '+person.name+' · '+day+' '+time+' · '+label);
 const meta=node('span','about'),direction=node('small');
 direction.append(iconEl(entry.direction),node('span','',entry.topic||label));
 if(entry.secs)direction.append('·',node('bdi','',callTime(entry.secs)));
 meta.append(node('strong','',person.name),direction);
 const when=node('time','',time);
 if(day!==inboxLabel('היום','Today'))when.append(node('small','',day));
 details.append(avatar(person),meta,when);
 const open=dockBtn('bubble','פתיחת השיחה עם '+person.name+' בצ׳אט · '+day+' '+time,()=>handlers?handlers.chat():jumpChat(person.id,entry),'callToChat');
 open.title='פתיחה בצ׳אט';row.append(details,open);return row
}
function phoneControl(heading){
 callRec.attach(heading);
 if(typeof window.GenieHost?.openCalls!=='function')return;
 const b=btn(null,'phoneDialer',()=>GenieHost.openCalls());
 b.append(iconEl('waPhone'),node('span','',inboxLabel('טלפון','Phone')));
 b.setAttribute('aria-label',inboxLabel('טלפון · חיוג וניהול ברירת מחדל','Phone · Dial and manage default'));
 heading.append(b)
}
function renderCalls(){
 if(detail?.callRec){callRec.render();return}
 if(window.waChat?.live){
  window.waChat.callsPanel();return
 }
 // A disconnected Android phone still owns its local recording library.
 // Never mix demo people and calls into the native call log.
 if(typeof window.GenieHost?.callRec==='function'){
  detail=null;
  phoneControl(pageTitle(inboxLabel('שיחות','Calls')));
  const list=pageList();callRec.mount(list);
  list.append(node('p','logEmpty',inboxLabel('שיחות WhatsApp יופיעו כאן לאחר החיבור.','WhatsApp calls will appear here after linking.')));
  return
 }
 if(detail!==null){
  const entry=callHistory[detail],person=chats.find(c=>c.id===entry.id);
  pageTitle('פרטי שיחה');
  const list=pageList(),card=node('div','callDetail'),status=node('p','callStatus '+entry.direction);
  const date=new Date(entry.at).toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long'});
  status.append(iconEl(entry.direction),node('span','',callLabels[entry.direction]));
  if(entry.secs)status.append(node('bdi','',callTime(entry.secs)));
  const open=btn('פתיחה בצ׳אט','contactAction',()=>jumpChat(person.id,entry));open.prepend(iconEl('bubble'));
  card.append(avatar(person),node('h3','',person.name));
  if(entry.topic)card.append(node('strong','callTopic',entry.topic));
  card.append(node('p','',date+' · '+displayTime(entry.at)),status,open);list.append(card);
  const others=callHistory.filter(other=>other.id===person.id&&entry!==other);
  if(others.length){
   list.append(sectionTitle('עוד שיחות עם '+person.name));
   for(const other of others)list.append(callRow(other,person))
  }
  return
 }
 phoneControl(pageTitle(inboxLabel('שיחות','Calls')));
 const choices=dockChoices('calls',{all:'הכול',people:'אנשים',agents:'סוכנים',missed:'לא נענו'},
  'סינון יומן השיחות','filters callFilters',()=>callAudience,(value,manual)=>{
   if(manual){callAudience=value;scrollPlaces.calls=0;renderDock();return}
   paintRows(value,0)
  });
 page.append(choices);
 const list=pageList();
 function paintRows(value,top){
  const fragment=document.createDocumentFragment(),cutoff=Date.now()-86400000;
  const visible=[];
  let group;
  for(const entry of callHistory){
   if(value==='missed'&&entry.direction!=='missed')continue;
   const person=chats.find(c=>c.id===entry.id);
   if(!person||(value==='agents'&&!person.agent)||(value==='people'&&person.agent))continue;
   const title=entry.at>cutoff?'שיחות אחרונות':'שיחות קודמות';
   if(group!==title){fragment.append(sectionTitle(title));group=title}
   const tile=callRow(entry,person);tile.setAttribute('data-rt-tile','');
   visible.push(entry);fragment.append(tile)
  }
  if(!group)fragment.append(node('div','empty','אין שיחות להצגה'));
  // A local selection may re-use an already mounted archive. It must
  // never start a new archive request or remount the phone controls.
  const archive=list.querySelector(':scope > .realCalls');
  if(archive){
   archive.hidden=!['all','agents'].includes(value);
   for(const child of [...list.children])if(child!==archive)child.remove();
   list.append(fragment)
  }else list.replaceChildren(fragment);
  callAudience=value;scrollPlaces.calls=top;
  pageCollections.calls.publish(list,visible);
  list.scrollTop=top
 }
 paintRows(callAudience,scrollPlaces.calls||0);
 showRecordings(list)
}

// The bridge serves only completed local sessions. Audio is read on demand.
const recordingUrls=new Set();
function releaseCallAudio(){
 callRec.release();
 for(const el of page.querySelectorAll('.realCalls audio')){el.pause();el.removeAttribute('src')}
 for(const url of recordingUrls)URL.revokeObjectURL(url);
 recordingUrls.clear()
}
async function fromArchive(path='',audio=false){
 const r=await fetch('/live-calls'+path,{cache:'no-store',headers:{'X-Genie-Archive':'1'}});
 if(!r.ok)throw Error('archive unavailable');
 return audio?r.blob():r.json()
}
async function showRecordings(list){
 if(location.protocol==='file:'||!['all','agents'].includes(callAudience))return;
 const slot=node('div','realCalls');
 list.prepend(slot);
 try{
  const saved=await fromArchive();
  if(!slot.isConnected||!saved.length)return;
  slot.append(sectionTitle('שיחות חיות עם ג׳יני · '+saved.length));
  for(const s of saved){
   const card=node('details','realCall'),top=node('summary');
   const stamp=new Date(s.started).toLocaleString('he-IL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
   const label=node('div','about');
   label.append(node('strong','',stamp),node('small','',s.incomplete?'שמירה חלקית':s.issues?'נדרשת בדיקה':'הקלטה ותמלול'));
   top.append(avatar(chats.find(t=>t.id==='genie')),label,node('bdi','',callTime(Math.round(s.duration/1000))),iconEl('next'));
   const body=node('div','realBody');
   card.append(top,body);slot.append(card);
   card.ontoggle=async()=>{
    if(!card.open){body.querySelectorAll('audio').forEach(a=>a.pause());return}
    if(body.childElementCount)return;
    const controls=node('div','realTracks');body.append(controls);
    for(const track of s.tracks){
     const play=btn(track==='user'?'הקול שלך':'ג׳יני','',async()=>{
      play.disabled=true;
      try{
       const blob=await fromArchive('/'+s.id+'/'+track+'.wav',true);
       if(!play.isConnected)return;
       const url=URL.createObjectURL(blob);recordingUrls.add(url);
       const player=new Audio(url);player.controls=true;player.setAttribute('aria-label',play.textContent);player.dir='ltr';
       player.onplay=()=>slot.querySelectorAll('audio').forEach(a=>{if(a!==player)a.pause()});
       body.querySelector('audio')?.remove();controls.after(player);
       player.onended=()=>play.disabled=false;
       if(card.open)await player.play()
      }catch{notice('לא ניתן להשמיע כרגע')}finally{play.disabled=false}
     });
     play.prepend(iconEl('notePlay'));controls.append(play)
    }
    try{
     const log=await fromArchive('/'+s.id+'/events');
     for(const event of log){
      const text=event.text||event.summary;
      if(!text)continue;
      const block=node('div','realTurn'),content=node('p','',text);content.dir='auto';
      const speaker=event.type==='user'?'אתם':event.type==='genie'?'ג׳יני':'פעולה';
      block.append(node('small','',speaker+' · '+callTime(Math.floor(event.ms/1000))),content);
      body.append(block)
     }
     if(!body.querySelector('.realTurn')||log.some(e=>e.type==='transcription_failed'))body.append(node('small','','התמלול חסר או חלקי. אפשר להאזין להקלטה.'))
    }catch{body.append(node('small','','לא ניתן להציג את התמלול.'))}
   }
  }
 }catch{slot.append(node('small','','ארכיון השיחות לא זמין כרגע.'))}
}
