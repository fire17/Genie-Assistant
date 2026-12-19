// The linked transports currently send editable invitations as text.
// Nothing is written to a draft (or a calendar) just by opening this view.
window.genieShareEvent=(()=>{
 const pad=n=>String(n).padStart(2,'0');
 const day=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
 const time=d=>pad(d.getHours())+':'+pad(d.getMinutes());
 function open(t,destination){
  if(!t?.wa||t!==active||voiceNote||!chatInfo.hidden||!window.waUpload.matches(t,destination))return;
  const l=inboxLabel,title=l('הזמנה לאירוע','Event invitation');
  const head=node('div','infoBar'),body=node('div','infoBody scroll shareEvent');
  const add=btn(l('הוספה לטיוטה','Add to draft'),'eventAdd',stageInvite);
  head.append(dockBtn('next',l('חזרה','Back'),closeChatInfo,'infoBack'),node('h2','',title),add);
  const route=destination==='whatsapp'?'WhatsApp':l('ג׳יני','Genie');
  const recipient=node('div','eventRecipient');
  recipient.append(node('bdi','',t.name),node('span','',route));
  body.append(recipient,node('p','',l('ההזמנה תתווסף לטיוטה כטקסט שאפשר לערוך לפני השליחה.','You can edit the invitation as text in your draft before sending.')));
  function field(label,type='text',parent=body){
   const wrap=node('label',''),control=node(type==='textarea'?'textarea':'input');
   if(type!=='textarea')control.type=type;
   if(type==='text'||type==='textarea')control.dir='auto';
   control.autocomplete='off';wrap.append(node('span','',label),control);parent.append(wrap);
   return control
  }
  const name=field(l('שם האירוע','Event name'));
  const row=node('div','eventWhen');body.append(row);
  const date=field(l('תאריך','Date'),'date',row),clock=field(l('שעה מקומית','Local time'),'time',row);
  const next=new Date(Math.ceil((Date.now()+30*60000)/1800000)*1800000);
  date.min=day(new Date());date.value=day(next);clock.value=time(next);
  const where=field(l('מיקום (לא חובה)','Location (optional)'));
  const notes=field(l('פרטים (לא חובה)','Details (optional)'),'textarea');
  const preview=node('div','eventPreview'),status=node('div','eventWarning');
  preview.dir='auto';status.setAttribute('role','status');
  body.append(status,node('h3','',l('תצוגה מקדימה','Preview')),preview);
  function refresh(){
   const start=new Date(date.value+'T'+clock.value);
   const valid=Number.isFinite(+start)&&day(start)===date.value&&time(start)===clock.value&&+start>Date.now();
   const text=[name.value.trim()&&'📅 '+name.value.trim(),valid&&start.toLocaleString(l('he-IL','en-US'),{
    weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'
   }),where.value.trim()&&'📍 '+where.value.trim(),notes.value.trim()].filter(Boolean).join('\n');
   const combined=(draft.value?draft.value+'\n\n':'')+text;
   preview.textContent=text;
   status.textContent=!valid?l('יש לבחור תאריך ושעה בעתיד','Choose a future date and time'):
    draft.maxLength>=0&&combined.length>draft.maxLength?
     l('אין מספיק מקום בטיוטה. קצרו את ההזמנה או את הטיוטה.','Shorten the invitation or draft to fit in one message.'):'';
   add.disabled=!name.value.trim()||!!status.textContent;
   return combined
  }
  function stageInvite(){
   if(!body.isConnected||active!==t||!window.waUpload.matches(t,destination))return;
   const text=refresh();if(add.disabled)return;
   chatInfo.restoreTo=draft;closeChatInfo();
   draft.value=text;draft.setSelectionRange(text.length,text.length);
   draft.dispatchEvent(new Event('input',{bubbles:true}))
  }
  body.addEventListener('input',refresh);refresh();
  chatInfo.restoreTo=by('photo');chatInfo.back=closeChatInfo;chatInfo.setAttribute('aria-label',title);
  chatInfo.replaceChildren(head,body);chatInfo.hidden=false;by('inbox').inert=by('room').inert=true;
  name.focus({preventScroll:true})
 }
 return {open}
})();
