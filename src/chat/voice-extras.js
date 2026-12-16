// The model chooses a scope. Only a substring of the current draft can be read.
function readPassage(draft,spec,selection,previous,lastRead){
 const s=String(spec||'').trim();
 if(!draft.trim()||!s)return '';
 if(s==='@all')return draft.trim();
 if(s==='@selection')return selection?draft.slice(...selection).trim():'';
 if(s==='@again')return lastRead&&draft.includes(lastRead)?lastRead:'';
 if(s==='@recent'){
  if(previous!=null){
   const a=previous.match(/\S+/gu)||[],b=[...draft.matchAll(/\S+/gu)];
   let i=0,j=0;
   while(i<a.length&&i<b.length&&a[i]===b[i][0])i++;
   while(i+j<a.length&&i+j<b.length&&a.at(-1-j)===b.at(-1-j)[0])j++;
   if(i+j<b.length)return draft.slice(b[i].index,j?b[b.length-j].index:draft.length).trim()
  }
  return readPassage(draft,'@last:1:sentences')
 }
 const scope=s.match(/^@(first|last):(\d{1,4}):(words?|sentences?|lines?|paragraphs?)$/);
 const range=s.match(/^@range:(\d{1,4}):(\d{1,4}):(words?|sentences?|lines?|paragraphs?)$/);
 if(scope||range){
  const unit=(range?range[3]:scope[3]).replace(/s$/,'');
  let pieces;
  if(unit==='sentence'&&Intl.Segmenter)pieces=[...new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(draft)].map(x=>({index:x.index,0:x.segment})).filter(x=>x[0].trim());
  else pieces=[...draft.matchAll(unit==='word'?/\S+/gu:unit==='paragraph'?/[^\n]+(?:\n(?!\s*\n)[^\n]+)*/gu:unit==='line'?/[^\n]+/gu:/[^.!?\n]+[.!?]*/gu)].filter(x=>x[0].trim());
  if(range&&(+range[1]<1||+range[2]<+range[1]||+range[2]>pieces.length))return '';
  if(scope&&!+scope[2])return '';
  const slice=range?pieces.slice(+range[1]-1,+range[2]):scope[1]==='first'?pieces.slice(0,+scope[2]):pieces.slice(-scope[2]);
  if(!slice.length)return '';
  const end=slice.at(-1);
  return draft.slice(slice[0].index,end.index+end[0].length).trim()
 }
 if(s.startsWith('@'))return '';
 if(draft.includes(s))return s;
 // Tolerate spacing and incidental quote differences, never speak generated prose.
 const clean=s.replace(/^["“״]|["”״]$/gu,'');
 const escaped=clean.split(/\s+/).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+');
 return escaped&&draft.match(new RegExp(escaped,'iu'))?.[0]||''
}

// Whisper sometimes hears the spoken cue "write literally" as "right literally".
function literalDictation(text){
 return /^\s*(?:(?:please|genie|בבקשה|ג[׳'’]?יני)[, ]+)?(?:(?:write|right|say|type) (?:literally|exactly)\b|תכתבי? (?:בדיוק|מילה במילה)(?=[\s,.:!?]|$))/iu.test(text)
}
// Local, provisional only. Re-evaluate the current caption as Whisper supplies
// context. No part of this classifier has access to the editor or phone actions.
const previewCues=(()=>{
 const address=/(?:(?:(?:hey\s+)?(?:genie|ginie)|(?:היי? )?ג[׳'’]?יני)[, ]+)?/;
 const lead=/(?:(?:h+m+|actually|wait|no|maybe|please|instead|can you|could you|would you|and|then|now please|אה+|אמ+|רגע|אולי|בעצם|לא|בבקשה|אפשר|את יכולה|אתה יכול|ואז|ואחר כך)[, ]+){0,5}/;
 const request=/\b(?:read (?:back|it|the|my|me|this|that|aloud|everything|what|just|only|from|out|all|our|sentence|paragraph)|repeat (?:it|that|the reading)|play (?:it|that|back)|(?:turn|switch) (?:on |off )?(?:the )?(?:experimental|streaming|live)|(?:activate|deactivate|enable|disable) (?:experimental|streaming|live)|(?:stop|finish|end) (?:reading|writing|dictation)|send (?:it|this|the message))\b|ו?(?:תקריאי?|תקראי?|תקריי?|הקריאי?|תשמיעי?|תעצרי?|תפעילי?|תכבי|תכבה|תפסיקי?|תסיימי?|תשלחי? את ההודעה|תקרא לי|קרא לי|להקריא|להשמיע|להפעיל|לכבות)(?=[\s,.:!?]|$)/;
 const correction=/\b(?:no[, ]+i (?:said|meant)|i (?:actually )?meant|sorry[, ]+i meant|that(?:.s| is) (?:wrong|not what i said)|you (?:misheard|wrote)|correction)\b|(?:לא[ ,]+(?:אני )?(?:אמרתי|התכוונתי)|התכוונתי|לא לזה התכוונתי|תיקון|טעית)(?=[\s,.:!?]|$)/;
 const edit=/\b(?:change|replace|make (?:this|that|it|the)|add|edit|rewrite|rephrase|shorten|translate|remove|delete|insert|undo|redo|bold|highlight|emphasize|italicize|put (?:a|an|the)|new line|new paragraph|(?:a |an )?(?:red heart|smiley|[a-z]+ emoji))\b|ו?(?:לשנות|להוסיף|למחוק|להחליף|להדגיש|לנסח|תשנ[יה]|שני|תוסי(?:פי|ף)|הוסיפי|תחליפי?|תחליףי?|החליפי|תמחקי?|מחקי|תורידי?|תקצרי?|תאריכי|תנסחי?|תתרגמי?|תבטלי?|תדגישי?|תסמני?|בטלי|שורה חדשה|פסקה חדשה|אימוג[׳']?י|במקום|בעצם|התכוונתי)(?=[\s,.:!?]|$)/;
 const resume=/\b(?:back to (?:the )?(?:message|dictation)|continue (?:the )?(?:message|dictating)|(?:write|type|say) (?:literally|exactly))\b|ו?(?:בחזרה להודעה|חזרה להכתבה|תמשיכי? לכתוב|תכתבי? (?:בדיוק|מילה במילה))(?=[\s,.:!?]|$)/;
 return new RegExp('(?<![\\p{L}\\p{N}])'+address.source+lead.source+'(?:(?<correction>'+correction.source+')|(?<request>'+request.source+')|(?<edit>'+edit.source+')|(?<resume>'+resume.source+'))','giu')
})();
function previewParts(text){
 if(literalDictation(text))return [{content:text,kind:'message'}];
 const out=[];
 const add=(content,kind)=>{
  if(!content)return;
  if(out.at(-1)?.kind===kind)out.at(-1).content+=content;
  else out.push({content,kind})
 };
 // Protect quoted and literal speech, including an unfinished opening quote.
 // A recognizer may split one repair into two sentences. Mask only
 // the break for cue recognition and return the original caption verbatim.
 const masked=text.replace(/(?<![\p{L}\p{N}])(no|sorry|לא)[.!?](?=\s+(?:i (?:said|meant)|אמרתי|התכוונתי))/giu,(_,word)=>word+',').replace(/"[^"]*(?:"|$)|“[^”]*(?:”|$)|״[^״]*(?:״|$)/gu,s=>'_'.repeat(s.length));
 let start=0;
 for(const chunk of masked.split(/(?<=[.!?…;\n])(?=\s)/u)){
  let kind='message',offset=0;
  for(const m of chunk.matchAll(previewCues)){
   const prefix=chunk.slice(0,m.index);
   const literal=/^(?:(?:can|could|would) you |please )?(?:add .+ to (?:the |our |my )?(?:shopping |grocery )?list|read (?:a|the|my|this) (?:book|article|story)|תוסיפי .+ לרשימ|תקראי? (?:את )?הספר)/iu;
   if(literal.test(chunk.slice(m.index))||/(?:\b(?:I|we|they|to|will|you should|let.s|don.t|didn.t|can.t|a|the)|אני|הוא|היא|אל)\s+$/iu.test(prefix))continue;
   // שני means Monday after יום and can also be the verb “change”.
   if(m.groups.edit==='שני'&&/(?:יום|ביום|ליום|מיום|ויום)\s+$/u.test(prefix))continue;
   const next=m.groups.correction?'correction':m.groups.request?'request':'edit';
   const pos=m.index;
   if(m.groups.resume){
    if(/literally|exactly|בדיוק|מילה במילה/iu.test(m[0]))break;
    add(text.slice(start+offset,start+pos),kind);
    add(text.slice(start+pos,start+pos+m[0].length),'edit');
    offset=pos+m[0].length;kind='message';continue
   }
   if(next===kind)continue;
   const before=text.slice(start+offset,start+pos);
   add(before.trimEnd(),kind);
   add(before.slice(before.trimEnd().length),'message');
   offset=pos;kind=next
  }
  add(text.slice(start+offset,start+chunk.length),kind);
  start+=chunk.length
 }
 return out
}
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
