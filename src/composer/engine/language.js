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
