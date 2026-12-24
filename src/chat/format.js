// Recognize presentation syntax in the display layer only. No HTML interpretation,
// URL prefetch, preview request or mutation of the raw selection/copy payload.
// Feed the complete source to the same parser before ellipsizing the row. A
// preview is itself a tap target so it must never contain a link or a card.
function formatLinkedPreview(element,text,mentions){
 return formatLinkedText(element,text,mentions,null,false,true)===true
}
function linkedPoster(preview){
 const jpeg=preview?.jpeg;
 if(typeof jpeg!=='string'||jpeg.length>88000||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg))return;
 const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';
 img.onerror=()=>img.remove();img.src='data:image/jpeg;base64,'+jpeg;return img
}
function formatLinkedText(caption,text,mentions,preview,linksOnly=false,compact=false){
 if(!text||typeof text!=='string')return;
 if(!mentions&&!/[~*_`>]|^[ \t\u200e\u200f]*(?:-|[0-9]{1,9}\.)[ \t]/m.test(text)&&
    (compact||!/(?:https?:\/\/|www\.)/i.test(text)))return;
 const output=document.createDocumentFragment();
 let formatted=false,card;
 const styles={'*':'strong','_':'em','~':'s','**':'strong','__':'u','~~':'s'};
 // Tokenize once, then pair delimiters at word boundaries. Keep unmatched marks.
 function lineInto(parent,line){
  const tokens=linksOnly?/https?:\/\/[^\s<>"\u0000-\u001f]+|\bwww\.[^\s<>"\u0000-\u001f]+/gi:
   /https?:\/\/[^\s<>"\u0000-\u001f]+|\bwww\.[^\s<>"\u0000-\u001f]+|`[^`\n]+`|@\d+|\*+|_+|~+/gi;
  let pos=0;const frames=[{el:parent}];
  const current=()=>frames[frames.length-1].el;
  function append(str){if(str)current().append(str)}
  let match;
  while((match=tokens.exec(line))){
   const start=match.index,word=match[0],end=start+word.length;
   append(line.slice(pos,start));pos=end;
   if(word.startsWith('`')){
    current().append(node('code','',word.slice(1,-1)));formatted=true;continue
   }
   if(word[0]==='@'){
    const name=mentions?.[word];
    if(!name||/[\p{L}\p{N}_.@]/u.test(line[start-1]||'')||/[\p{L}\p{N}_]/u.test(line[end]||'')){append(word);continue}
    const chip=node('bdi','waMention',name);
    chip.dir='auto';current().append(chip);formatted=true;continue
   }
   if(/^[hw]/i.test(word)){
    let length=word.length;
    while(length&&/[.,!?:;…،。׳״]/u.test(word[length-1]))length--;
    let original=word.slice(0,length);
    if(original.endsWith(')')&&!original.includes('('))original=original.slice(0,-1);
    // Only peel off marks which close an already open surrounding style.
    // Underscores and tildes inside the path belong to the URL.
    let suffix='',matched=0;
    for(let i=frames.length-1;i>0;i--){
     suffix+=frames[i].mark;
     if(original.endsWith(suffix))matched=suffix.length
    }
    if(matched)original=original.slice(0,-matched);
    tokens.lastIndex=pos=start+original.length;
    if(compact){append(original);continue}
    try{
     if(/[\u202a-\u202e\u2066-\u2069\\]/.test(original))throw Error();
     const url=new URL(/^www\./i.test(original)?'https://'+original:original);
     if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname)throw Error();
     const openURL=async e=>{
      e.stopPropagation();
      if(!e.isTrusted||!link.isConnected)return;
      if(typeof window.GenieWhatsApp?.openWeb==='function')window.GenieWhatsApp.openWeb(url.href);
      else if(await window.genieConsent({title:stage.dir==='ltr'?'Open website?':'לפתוח את האתר?',
       detail:url.host+'\n'+url.href,dir:'ltr',trigger:e.currentTarget,
       action:stage.dir==='ltr'?'Open website':'פתיחת האתר',valid:()=>link.isConnected}))
       window.open(url.href,'_blank','noopener,noreferrer')
     };
     const link=btn(original,'waTextLink',openURL);
     link.dir='ltr';link.setAttribute('role','link');
     // The real link stays visible. Reuse its exact validation, approval and
     // long-press behavior. No remote image, preview service or redirect URL.
     const metadata=preview?.matched===original?preview:null;
     if(!card&&typeof videoLinkCard==='function'){
      // A disabled or unavailable player must never make the URL inert.
      try{card=videoLinkCard(url,metadata,openURL)}catch{}
     }
     if(!card&&metadata&&(preview.title||preview.description)){
      card=btn('','waLinkCard',openURL);
      card.dir=stage.dir;card.setAttribute('role','link');
      const info=node('span','waLinkInfo');
      const domain=node('bdi','waLinkDomain',url.host);domain.dir='ltr';info.append(domain);
      for(const key of ['title','description'])if(preview[key]){
       const line=node('span',key,preview[key]);line.dir='auto';info.append(line)
      }
      const image=linkedPoster(preview);if(image)card.append(image);
      card.append(info)
     }
     current().append(link);formatted=true
    }catch{append(original)}
    continue
   }
   const before=line[start-1]||' ',after=line[end]||' ';
   if(!styles[word]){append(word);continue}
   if(frames[frames.length-1].mark===word&&!/\s/.test(before)&&!/[\p{L}\p{N}]/u.test(after)){
    const frame=frames.pop(),styled=node(styles[word]);
    styled.append(frame.el);current().append(styled);formatted=true
   }else if(!/[\p{L}\p{N}]/u.test(before)&&!/\s/.test(after)&&!frames.some(f=>f.mark===word)){
    frames.push({el:document.createDocumentFragment(),mark:word})
   }else append(word)
  }
  append(line.slice(pos));
  while(frames.length>1){const frame=frames.pop();current().append(frame.mark,frame.el)}
 }
 // Split only paired fenced code. Quoted text, mentions and URLs inside a
 // fence are literal. A suffix on the same line cannot start a new list.
 const parts=linksOnly?[text]:text.replace(/\r\n?/g,'\n').split(/(```[\s\S]+?```)/);
 for(let i=0;i<parts.length;i++){
  if(i%2){output.append(node('code','waCode',parts[i].slice(3,-3)));formatted=true;continue}
  const lines=parts[i].split('\n');
  for(let j=0;j<lines.length;j++){
   if(j)output.append('\n');
   let line=lines[j],parent=output;
   if(!linksOnly&&(i===0||j>0)){
    const quote=line.match(/^([ \t\u200e\u200f]*)>[ \t]+(?=\S)/);
    if(quote){
     parent=node('span','waCite');parent.dir='auto';
     output.append(quote[1],parent);line=line.slice(quote[0].length);formatted=true
    }
    const list=line.match(/^([ \t\u200e\u200f]*)([-*]|[0-9]{1,9}\.)[ \t]+(?=\S)/);
    if(list){
     // Isolate the period with the digits so RTL runs do not reorder "12.".
     const numbered=list[2].endsWith('.'),marker=node('bdi','waListMark',numbered?list[2]:'•');
     marker.dir='ltr';parent.append(list[1],marker,' ');line=line.slice(list[0].length);formatted=true
    }
   }
   lineInto(parent,line)
  }
 }
 if(formatted){caption.replaceChildren(output);caption.classList.add('waFormatted')}
 if(compact){if(formatted)caption.classList.add('waFormatPreview');return formatted}
 return card
}
