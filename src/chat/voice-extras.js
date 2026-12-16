function updatePreview(text){
 const preview=by('draftStream');
 if(!text){preview.hidden=true;if(preview.firstChild)preview.replaceChildren();return}
 if(preview.textContent===text&&!preview.hidden)return;
 const parts=previewParts(text);
 // Keep stable chunks in the DOM while the active phrase grows or changes class.
 parts.forEach(({content,kind},i)=>{
  let part=preview.children[i];
  if(part?.dataset.kind!==kind){
   const fresh=node(kind==='message'?'span':'mark','');
   fresh.dataset.kind=kind;
   if(part)part.replaceWith(fresh);else preview.append(fresh);
   part=fresh
  }
  if(part.textContent!==content)part.textContent=content
 });
 while(preview.children.length>parts.length)preview.lastElementChild.remove();
 preview.hidden=false;preview.scrollTop=preview.scrollHeight
}
function sendWritingCommand(d,message){
 if(d===dictate&&d?.on&&call?.ws?.readyState===1)call.ws.send(JSON.stringify({...message,key:d.key}))
}
function haltReading(d,cancel=true){
 const r=d?.reading;
 if(!r)return;
 d.reading=null;clearTimeout(r.timer);
 if(cancel)sendWritingCommand(d,{type:'cancel_read',id:r.id});
 const s=call;
 if(s){
  for(const src of s.sources)if(src.readId===r.id){try{src.stop()}catch{}}
  if(r.started)s.until=s.ctx.currentTime
 }
 if(d===dictate)paintVoice()
}
function speakPassage(d,text){
 if(!text||dictate!==d||!d.on||d.finishing||!d.editor.ready)return;
 haltReading(d);d.editor.lastRead=text;
 const r=d.reading={id:crypto.randomUUID(),text,started:false};
 r.timer=setTimeout(()=>{if(d.reading===r){haltReading(d);phoneToast('לא התקבל שמע. אפשר לנסות שוב.')}},21000);
 sendWritingCommand(d,{type:'read_draft',id:r.id,text});
 paintVoice()
}
function receiveReading(s,d,m){
 const r=d.reading;
 if(!r||r.id!==m.id)return;
 clearTimeout(r.timer);
 if(m.type==='read_audio'){
  playPCM(s,Uint8Array.from(atob(m.audio),c=>c.charCodeAt(0)).buffer,r.id);
  if(!r.started){r.started=true;paintVoice()}
  r.timer=setTimeout(()=>{if(d.reading===r)haltReading(d)},Math.max(21000,(s.until-s.ctx.currentTime)*1000+4000))
 }else{
  if(m.failed){haltReading(d,false);phoneToast('ההקראה נקטעה. אפשר לנסות שוב.');return}
  r.timer=setTimeout(()=>{if(d.reading===r)haltReading(d,false)},Math.max(0,(s.until-s.ctx.currentTime)*1000+65))
 }
}
function dismissStreamProposal(d){
 if(!d)return;
 clearTimeout(d.streamExpiry);d.proposal=null;
 by('streamReview').hidden=true
}
function proposeStream(d,enable){
 if(d!==dictate||!d.on||d.finishing)return;
 dismissStreamProposal(d);
 const old=geniePrefs.streaming();
 if(old===enable){phoneToast(enable?'הכתבה חיה כבר פעילה':'הכתבה חיה כבר כבויה');return}
 d.proposal={old,enable,until:performance.now()+45000,ready:performance.now()+400};
 by('streamQuestion').textContent=enable?'להפעיל הכתבה חיה?':'לכבות הכתבה חיה?';
 by('streamConfirm').textContent=enable?'הפעלה':'כיבוי';
 by('streamReview').hidden=false;
 d.streamExpiry=setTimeout(()=>{if(dictate===d){dismissStreamProposal(d);paintVoice()}},45000)
}
by('streamCancel').onclick=()=>{dismissStreamProposal(dictate);paintVoice()};
by('streamConfirm').onclick=e=>{
 const d=dictate,p=d?.proposal;
 if(!p||!e.isTrusted||!d.on||d.finishing||document.hidden||!document.hasFocus()||performance.now()<p.ready)return;
 dismissStreamProposal(d);
 if(performance.now()>p.until||p.old!==geniePrefs.streaming())return paintVoice();
 try{geniePrefs.saveStream(p.enable,'הצעה בזמן כתיבה');d.streamUnavailable=false;syncVoiceScreen();paintVoice()}
 catch{phoneToast('לא ניתן לשמור את ההגדרה')}
};
by('dictRead').onclick=()=>{
 const d=dictate;if(!d?.on)return;
 if(d.reading){haltReading(d);return}
 const part=draft.value.slice(draft.selectionStart,draft.selectionEnd).trim();
 speakPassage(d,part||draft.value.trim())
};
