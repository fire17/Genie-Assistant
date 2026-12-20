// Recognize presentation syntax in the display layer only. No HTML interpretation,
// URL prefetch, preview request or mutation of the raw selection/copy payload.
function formatLinkedText(caption,text,mentions,preview,linksOnly=false){
 if(!mentions&&!/[~*_`>]|^[-+] |^\d+\. |https?:\/\/|www\./im.test(text))return;
 const output=document.createDocumentFragment();
 let formatted=false,card;
 const styles={'*':'strong','_':'em','~':'s','`':'code'};
 // Tokenize once, then pair delimiters at word boundaries. Keep unmatched marks.
 function lineInto(parent,line){
  const tokens=linksOnly?/https?:\/\/[^\s<>"\u0000-\u001f]+|\bwww\.[^\s<>"\u0000-\u001f]+/gi:
   /https?:\/\/[^\s<>"\u0000-\u001f]+|\bwww\.[^\s<>"\u0000-\u001f]+|`[^`\n]+`|@\d+|[*_~]/gi;
  let pos=0;const frames=[{el:parent}];
  const current=()=>frames[frames.length-1].el;
  function append(str){if(str)current().append(str)}
  for(const match of line.matchAll(tokens)){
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
   if(word.length>1){
    let original=word.replace(/[.,!?:;…،。׳״]+$/u,'');
    if(original.endsWith(')')&&!original.includes('('))original=original.slice(0,-1);
    try{
     if(/[\u202a-\u202e\u2066-\u2069\\]/.test(original))throw Error();
     const url=new URL(/^www\./i.test(original)?'https://'+original:original);
     if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname)throw Error();
     const openURL=e=>{
      e.stopPropagation();
      if(!e.isTrusted||!link.isConnected)return;
      if(typeof window.GenieWhatsApp?.openWeb==='function')window.GenieWhatsApp.openWeb(url.href);
      else if(confirm((stage.dir==='ltr'?'Open website?':'לפתוח את האתר?')+'\n'+url.host+'\n\n'+url.href))
       window.open(url.href,'_blank','noopener,noreferrer')
     };
     const link=btn(original,'waTextLink',openURL);
     link.dir='ltr';link.setAttribute('role','link');
     // The real link stays visible. Reuse its exact validation, approval and
     // long-press behavior. No remote image, preview service or redirect URL.
     if(!card&&preview?.matched===original&&(preview.title||preview.description)){
      card=btn('','waLinkCard',openURL);
      card.dir=stage.dir;card.setAttribute('role','link');
      const info=node('span','waLinkInfo');
      const domain=node('bdi','waLinkDomain',url.host);domain.dir='ltr';info.append(domain);
      for(const key of ['title','description'])if(preview[key]){
       const line=node('span',key,preview[key]);line.dir='auto';info.append(line)
      }
      if(preview.jpeg&&preview.jpeg.length<=88000&&/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(preview.jpeg)){
       const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';
       img.onerror=()=>img.remove();img.src='data:image/jpeg;base64,'+preview.jpeg;card.append(img)
      }
      card.append(info)
     }
     current().append(link);formatted=true;append(word.slice(original.length))
    }catch{append(word)}
    continue
   }
   const before=line[start-1]||' ',after=line[end]||' ';
   if(frames[frames.length-1].mark===word&&!/\s/.test(before)&&!/[\p{L}\p{N}]/u.test(after)){
    const frame=frames.pop();current().append(frame.el);formatted=true
   }else if(!/[\p{L}\p{N}]/u.test(before)&&!/\s/.test(after)&&!frames.some(f=>f.mark===word)){
    frames.push({el:node(styles[word]),mark:word})
   }else append(word)
  }
  append(line.slice(pos));
  while(frames.length>1){const frame=frames.pop();current().append(frame.mark,...frame.el.childNodes)}
 }
 let fence=false;
 const parts=linksOnly?[text]:text.split('```');
 for(let i=0;i<parts.length;i++){
  if(fence){output.append(node('code','waCode',parts[i]));fence=false;formatted=true;continue}
  if(i===parts.length-2){parts[i]+='```'+parts[i+1];parts.pop()}
  const lines=parts[i].split('\n');
  for(let j=0;j<lines.length;j++){
   if(j)output.append('\n');
   let line=lines[j],parent=output;
   if(!linksOnly&&line.startsWith('> ')){
    parent=node('span','waCite');line=line.slice(2);output.append(parent);formatted=true
   }else if(!linksOnly&&/^[-*] /.test(line)){line='• '+line.slice(2);formatted=true}
   lineInto(parent,line)
  }
  fence=true
 }
 if(formatted){caption.replaceChildren(output);caption.classList.add('waFormatted')}
 return card
}
