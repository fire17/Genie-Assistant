// Capture just the panel at the instant of the tap. No desktop permission,
// recipient identity, contact photo, chat background or camera is involved.
async function attachComposeImage(id,n,png){
 for(const delay of [0,180,600,1400]){
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  const res=await fetch('/compose/image?id='+encodeURIComponent(id)+'&n='+n,{
   method:'POST',headers:{'Content-Type':'image/png','X-Compose':'1'},body:png,cache:'no-store'
  });
  if(res.ok)return true;
  if(res.status!==409)break
 }
 return false
}
async function saveComposeImage(card,link,example){
 const button=by('gcCapture');
 if(button.disabled)return;
 const id=link?.id,n=link?.n;
 const keep=!example&&((id&&n)||link instanceof Promise)&&location.protocol!=='file:';
 const title='Genie-Compose-'+(n?'step-'+n+'-':'')+Date.now()+'.png';
 try{
  const w=card.offsetWidth,h=card.offsetHeight;
  const copy=card.cloneNode(true);
  button.disabled=true;
  copy.style.cssText='inset:0;height:'+h+'px;width:'+w+'px;transform:none;clip-path:none;box-shadow:none';
  const lookup=k=>copy.querySelector('#'+k);
  lookup('gcName').remove();lookup('gcRecipient').remove();
  lookup('gcPaper').querySelector('i').remove();
  lookup('gcReplay').removeAttribute('href');
  const img=node('img');img.id='gcWave';img.src=by('gcWave').toDataURL();
  img.style.display='block';lookup('gcWave').replaceWith(img);
  const field=lookup('gcDraft'),raw=by('gcDraft');
  const paper=node('div','',raw.value||raw.placeholder);
  paper.id='gcDraft';paper.dir=raw.value?'auto':'rtl';paper.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;height:'+raw.offsetHeight+'px;';
  field.replaceWith(paper);
  // A foreignObject snapshot has no scroll offsets. Freeze the visible
  // portion of long captions, draft text and history at their current offset.
  for(const key of ['gcDraft','gcHistory','gcText','gcContent']){
   const src=by(key),dest=lookup(key);
   if(!src.scrollTop)continue;
   const body=node('div');body.style.cssText='transform:translateY(-'+src.scrollTop+'px)';
   if(key==='gcContent')body.style.cssText+=';display:flex;flex-direction:column;gap:16px;flex:none';
   body.append(...dest.childNodes);dest.append(body)
  }
  const wrap=node('div');wrap.id='stage';wrap.dir=stage.dir;
  wrap.style.cssText='width:'+w+'px;height:'+h+'px;border-radius:0;box-shadow:none;overflow:hidden;background:transparent;font-family:Heebo,sans-serif;position:relative';
  const holder=by('gcLayer').cloneNode(false);holder.style.cssText='position:static;transform:none;width:100%;height:100%';
  holder.append(copy);
  const sheet=node('style');sheet.textContent=document.querySelector('style').textContent+'\n#stage:after{display:none}*{transition:none!important;animation:none!important}';
  wrap.append(sheet,holder);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(w*2)+'" height="'+(h*2)+'" viewBox="0 0 '+w+' '+h+'"><foreignObject width="100%" height="100%">'+new XMLSerializer().serializeToString(wrap)+'</foreignObject></svg>';
  const picture=new Image();picture.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await picture.decode();
  const canvas=document.createElement('canvas');canvas.width=w*2;canvas.height=h*2;
  const c=canvas.getContext('2d');c.fillStyle='#101829';c.fillRect(0,0,w*2,h*2);c.drawImage(picture,0,0);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('Image unavailable');
  const a=node('a');a.download=title;a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  if(keep){
   if(link instanceof Promise)phoneToast('התמונה הורדה ותצורף עם סיום העיבוד');
   const step=n?{id,n}:await link;
   const ok=step&&await attachComposeImage(step.id,step.n,blob).catch(()=>false);
   phoneToast(ok?'התמונה נשמרה גם במסלול הכתיבה · שלב '+step.n:'התמונה הורדה בלבד. הצירוף למסלול נכשל.')
  }else phoneToast('תמונת המצב הורדה למכשיר')
 }catch{phoneToast('הדפדפן לא הצליח ליצור תמונה. אפשר לנסות שוב.')}
 finally{button.disabled=false}
}
