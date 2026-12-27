// A short-lived index from random notification tags to *current* inbox rows.
// No account, destination or message text is put in an intent or saved here.
if(window.GenieHost?.sourceAlert)window.genieSourceAlerts=(()=>{
 const cards=new Map(),host=window.GenieHost;
 const style=()=>{try{return host.sourceAlertStyle()}catch{return -1}};
 const key=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 const fresh=at=>Number.isSafeInteger(at)&&at>=Date.now()-90000&&at<=Date.now()+30000;
 const clipped=(s,n)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
 const reading=(source,jid)=>!document.hidden&&!glass.inert&&glass.classList.contains('thread')&&
  stage.classList.contains('in-chat')&&window.chatFeeds.shows(source)&&
  window.chatFeeds.mediaRooms().some(r=>r.feed===source&&r.sourceID===jid);
 function clear(source,jid){
  for(const [token,row] of cards)if((!source||row.source===source)&&(!jid||row.jid===jid)){
   cards.delete(token);host.sourceAlert(token,'')
  }
 }
 function post(source,label,jid,account,event,at,detail){
  const mode=style();
  if(mode<0||!fresh(at)||!jid||!event)return;
  let token;
  for(const [k,row] of cards)if(row.source===source&&row.jid===jid&&row.account===account){
   if(row.event===event||row.at>at)return;
   token=k;cards.delete(k);break
  }
  if(cards.size>=5){
   const oldest=cards.keys().next().value;
   cards.delete(oldest);host.sourceAlert(oldest,'')
  }
  token??=key();
  cards.set(token,{source,jid,account,event,at});
  const data={source:label,at};
  if(mode>0&&detail){
   const {group,name,sender,kind,text,fileAudio}=detail;
   data.detail={group:!!group,name:clipped(name,120),sender:clipped(sender,120),
    kind:clipped(kind,24)||'text',text:kind==='audio'&&!fileAudio?'🎙 Voice message':clipped(text,320)}
  }
  host.sourceAlert(token,JSON.stringify(data))
 }
 function list(source,label,previous,rows,contact){
  if(!previous?.alertBaseline||source==='telegram')return;
  const prior=new Map(previous.rows.map(t=>[t.id,t]));
  // Page loads, old edits, read receipts and draft projection are not arrivals.
  // A previously unseen thread must be newer than the last successful snapshot.
  const changes=[];
  for(const t of rows){
   const p=t.preview,old=prior.get(t.id),jid=t.sourceID;
   if(!(t.unread>0)||p.mine!==false||!t.alertAllowed||reading(source,jid)||inboxArchive.archived(t)){
    clear(source,jid);continue
   }
   if(!fresh(p.at)||p.at<=(old?.preview?.at??previous.alertBaseline)||old&&old.account!==t.account)continue;
   let name=t.name;
   if(source==='genie'){
    const linked=contact(t);
    if(!linked||linked.archived||linked.muted||inboxArchive.archived(linked)){clear(source,jid);continue}
    name=linked.name
   }
   if(source==='gmail')name=t.address||name;
   changes.push({t,name})
  }
  for(const {t,name} of changes.sort((a,b)=>a.t.preview.at-b.t.preview.at).slice(-5)){
   const p=t.preview;
   post(source,label,t.sourceID,t.account,p.at,p.at,{name,group:t.group,kind:p.kind,text:p.text,fileAudio:p.fileAudio})
  }
 }
 function agent(p,event,visible){
  if(event==='removed'||!p.unread||visible||inboxArchive.archived({peer:true,key:p.key})){clear('agents',p.key);return}
  const m=p.posts.at(-1);
  if((event==='voice'||event==='text'||event==='media')&&m&&!m.mine){
   const type=m.attachment?.type?.split('/')[0];
   const kind=m.voice?'audio':event==='media'?(['image','video'].includes(type)?type:'file'):'text';
   post('agents','Genie',p.key,null,m.id,m.at,{name:p.name,kind,text:m.text})
  }
 }
 function open(token){
  const entry=cards.get(token);
  if(!entry||document.hidden||style()<0||Date.now()-entry.at>1800000)return;
  cards.delete(token);
  if(voiceNote||previewURL||dictate?.on||replyTarget||glass.dataset.picking||!chatInfo.hidden||
     ['waUpload','agentPanel','chatActions'].some(id=>by(id)?.hidden===false)||by('send').getAttribute('aria-busy')==='true')return;
  const {source,jid,account,event}=entry;
  const agent=source==='agents';
  const t=agent?window.agentPeer.contacts().find(r=>r.key===jid&&r.posts.at(-1)?.id===event):
   window.chatFeeds.alertRow(source,jid,account,event);
  if(!t||!t.unread||inboxArchive.archived(t))return;
  window.chatSelection?.close();openMessages();switchDock('chat',true);setMode('inbox');openRoom(t)
 }
 return {clear,list,agent,open,enabled:()=>style()>0,status:()=>style()>=0?'enabled':'off',
  notify(source,jid,id,valid,preview,at,account){
   if(valid())post(source,'Telegram',jid,String(account),id,at,preview?.())
  }}
})();
