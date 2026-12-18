function showIncoming(info){
 if(screen==='calling'&&lastCall?.phase==='incoming'&&lastCall.id===info.id)return;
 lastCall=info;
 show('calling');
 const ring=node('div','waPortrait waRinging',Array.from(info.name||'W')[0]);
 ring.setAttribute('aria-hidden','true');page.append(ring);
 title(info.name||'WhatsApp',info.group?'Incoming WhatsApp group call':'Incoming WhatsApp voice call');
 page.querySelector('h1').dir='auto';
 const controls=node('div','waControls waIncoming');
 async function respond(op){
  if(lastCall?.id!==info.id||lastCall.phase!=='incoming')return;
  for(const el of controls.children)el.disabled=true;
  const r=await ask(op,{id:info.id,jid:info.jid,name:info.name});
  if(lastCall?.id!==info.id)return;
  if(!r.error)syncCall(r.call);
  else{
   for(const el of controls.children)el.disabled=false;
   if(r.error!=='cancelled')warn(r.error==='microphone'?'Allow microphone access to answer.':'Couldn’t connect to that call.')
  }
  schedule(90)
 }
 const decline=button('Decline',()=>respond('reject'),'waEnd');
 const answer=button('Answer',()=>respond('answer'),'waAnswer');
 decline.prepend(iconEl('waPhone'));answer.prepend(iconEl('waPhone'));
 controls.append(decline,answer);page.append(controls)
}
