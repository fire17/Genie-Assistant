 // Editor state lives only in this sheet. The source file, name and EXIF
 // never cross the host bridge. Only the finished canvas can be submitted.
 let stickerPicker=null;
 const stickerRoute=t=>window.chatFeeds.attachmentRoute(t);
 const telegramSticker=route=>route?.startsWith('telegram:');
 const stickerAvailable=(t,route)=>!!t&&!!route&&(telegramSticker(route)||t.wa&&live);
 // Only the rendered 512px WebP enters this path. Keep a bounded list of
 // stickers created here for as long as this Telegram destination stays open.
 let ownStickers=null;
 new MutationObserver(()=>{
  if(ownStickers&&(active!==ownStickers.contact||!glass.classList.contains('thread')||
    stickerRoute(active)!==ownStickers.route))ownStickers=null
 }).observe(glass,{attributes:true,attributeFilter:['class','data-feed-route','data-telegram-media']});
 function sendTelegramSticker(event,contact,route,blob,reply){
  if(!event.isTrusted||document.hidden||!telegramSticker(route)||active!==contact||
     route!==stickerRoute(contact)||reply!==replyTarget||blob?.type!=='image/webp')return {error:'cancelled'};
  return window.chatFeeds.telegramSendAttachment(contact,route,blob,
   {kind:'sticker',mime:'image/webp',filename:'sticker.webp',width:512,height:512,text:''},{reply})
 }
 function directSticker(contact,route,src){
  const match=/^data:(image\/(webp|png|jpeg|gif));base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if(!match)return {error:'format'};
  const bytes=Uint8Array.from(atob(match[3]),c=>c.charCodeAt(0));
  return window.genieFriends.sendAttachment(contact,route,new Blob([bytes],{type:match[1]}),
   {kind:'sticker',filename:'sticker.'+match[2]})
 }
 function pickStickerPhoto(contact){
  if(!contact||voiceNote||!chatInfo.hidden)return;
  const route=stickerRoute(contact);
  if(!stickerAvailable(contact,route))return;
  const input=node('input');
  stickerPicker?.remove();stickerPicker=input;
  input.type='file';input.accept='image/jpeg,image/png,image/webp';input.hidden=true;
  input.oncancel=()=>{input.remove();if(stickerPicker===input)stickerPicker=null};
  input.onchange=()=>{
   const file=input.files?.[0],ok=stickerPicker===input;input.oncancel();
   if(ok&&file&&stickerAvailable(contact,route)&&contact===active&&!voiceNote&&chatInfo.hidden&&stickerRoute(contact)===route)makeSticker(contact,file,route)
  };
  glass.append(input);input.click()
 }
 // A flood fill removes the connected patch the person tapped. Matching
 // colours on the other side of a different-coloured outline stay intact.
 function removeStickerColor(src,point,tolerance){
  const surface=node('canvas'),w=surface.width=src.width,h=surface.height=src.height;
  const image=src.getContext('2d').getImageData(0,0,w,h),px=image.data;
  const start=point*4,r=px[start],g=px[start+1],b=px[start+2];
  if(!px[start+3])return src;
  const queue=new Uint32Array(w*h),seen=new Uint8Array(w*h);
  let tail=0;
  function test(n){
   if(seen[n])return;
   seen[n]=1;
   const offset=n*4;
   if(!px[offset+3])return;
   const delta=Math.max(Math.abs(px[offset]-r),Math.abs(px[offset+1]-g),Math.abs(px[offset+2]-b));
   if(delta>tolerance)return;
   px[offset+3]=0;queue[tail++]=n
  }
  test(point);
  for(let i=0;i<tail;i++){
   const n=queue[i],x=n%w;
   if(x)test(n-1);if(x+1<w)test(n+1);
   if(n>=w)test(n-w);if(n+w<w*h)test(n+w)
  }
  surface.getContext('2d').putImageData(image,0,0);return surface
 }
 async function stickerWebP(canvas,valid){
  for(const quality of [.94,.82,.67,.51,.34,.2]){
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
   if(!valid()||!blob||blob.type!=='image/webp')break;
   if(blob.size>68*1024)continue;
   return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=reject;reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob)
   })
  }
  throw Error('webp')
 }
 async function makeSticker(contact,file,route){
  hideEmojis();draft.blur();stopNotePlayback();
  const l=(he,en)=>stage.dir==='ltr'?en:he;
  const title=l('יצירת מדבקה','Create sticker'),reply=replyTarget;
  const head=node('div','infoBar makeHead'),editor=node('div','infoBody scroll makeBody'),controls=node('fieldset','makeControls');
  const canvas=node('canvas'),source=node('canvas'),shape=node('div','makeShape');
  const status=node('div','makeState',l('מכינים את התמונה…','Preparing photo…'));
  status.setAttribute('role','status');
  const telegram=telegramSticker(route);
  const valid=()=>stickerAvailable(contact,route)&&active===contact&&chatInfo.contains(editor)&&!chatInfo.hidden;
  let ready=null,revision=0,timer;
  const submit=button(l('שליחת מדבקה','Send sticker'),send,'makeSend');
  if(route==='whatsapp')bindWhatsAppTap?.(submit,()=>valid()&&{op:'beginUpload',kind:'sticker',jid:contact.jid});
  const back=dockBtn('next',l('ביטול','Cancel'),closeChatInfo,'infoBack');
  const reset=button(l('איפוס','Reset'),defaults,'makeReset');
  head.append(back,node('h2','',title),reset);
  canvas.width=canvas.height=512;
  const view=node('div','makeCanvas');view.append(canvas);
  canvas.setAttribute('aria-label',l('תצוגה מקדימה','Sticker preview'));
  const ctx=canvas.getContext('2d'),src=source.getContext('2d',{willReadFrequently:true});
  let masked=source,mode=0,sample=null,sampling=false,busy=false,fit;
  function slider(label,min,max,value,change){
   const row=node('label','makeSlider'),input=node('input'),counter=node('output');
   input.type='range';input.min=min;input.max=max;input.value=value;
   input.setAttribute('aria-label',label);
   const sync=()=>{counter.textContent=input.value+'%'};
   input.oninput=()=>{sync();change()};sync();
   row.append(node('span','',label),input,counter);return {row,input,sync}
  }
  const pad=slider(l('שוליים','Padding'),0,25,6,draw);
  const tolerance=slider(l('טווח צבע','Tolerance'),1,50,12,mask);
  const cut=button('',()=>{
   if(sampling||sample!==null){sample=null;sampling=false;mask()}
   else{sampling=true;draw()}
  },'makeCut');
  for(const [i,name] of [l('מקור','Fit'),l('פינות מעוגלות','Rounded'),l('עיגול','Circle')].entries())
   shape.append(button(name,()=>{mode=i;draw()},''));
  function defaults(){
   pad.input.value=6;tolerance.input.value=12;pad.sync();tolerance.sync();
   mode=0;sample=null;sampling=false;mask()
  }
  function mask(){
   masked=sample===null?source:removeStickerColor(source,sample,Math.round(+tolerance.input.value*2.55));
   draw()
  }
  function draw(){
   const size=Math.round(512*(1-2*pad.input.value/100));
   const factor=size/(mode===2?Math.min(source.width,source.height):Math.max(source.width,source.height));
   const w=factor*source.width,h=factor*source.height,x=(512-w)/2,y=(512-h)/2;
   fit={factor,x,y};
   ctx.clearRect(0,0,512,512);ctx.save();ctx.imageSmoothingQuality='high';
   if(mode===2){ctx.beginPath();ctx.arc(256,256,size/2,0,Math.PI*2);ctx.clip()}
   if(mode===1){
    const r=Math.min(w,h)*.16;
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.clip()
   }
   ctx.drawImage(masked,x,y,w,h);ctx.restore();
   for(const [i,b] of [...shape.children].entries())b.setAttribute('aria-pressed',String(i===mode));
   tolerance.row.hidden=sample===null;
   cut.setAttribute('aria-pressed',String(sampling||sample!==null));
   cut.textContent=sample!==null?l('החזרת הרקע','Restore background'):sampling?l('ביטול בחירה','Cancel selection'):l('הסרת צבע רקע','Remove a background color');
   view.classList.toggle('sampling',sampling);
   status.textContent=sampling?l('נגיעה בצבע הרקע בתמונה תסיר אותו','Tap a background color in the preview to erase it.'):sample!==null?l('אפשר לדייק את הבחירה בעזרת טווח הצבע','Adjust tolerance to refine the cutout.'):'';
   submit.disabled=sampling||telegram;
   if(telegram){
    const token=++revision;ready=null;clearTimeout(timer);
    if(!sampling)timer=setTimeout(()=>{
     if(token!==revision||!valid())return;
     canvas.toBlob(blob=>{
      if(token!==revision||!valid())return;
      if(!blob?.size||blob.size>512*1024||blob.type!=='image/webp'){
       status.textContent=l('לא ניתן ליצור מדבקה','Could not create sticker');return
      }
      ready=blob;submit.disabled=false
     },'image/webp',.92)
    },80)
   }
  }
  canvas.onclick=e=>{
   if(!sampling||busy)return;
   const rect=canvas.getBoundingClientRect(),cx=(e.clientX-rect.left)*512/rect.width,cy=(e.clientY-rect.top)*512/rect.height;
   const x=Math.floor((cx-fit.x)/fit.factor),y=Math.floor((cy-fit.y)/fit.factor);
   if(x<0||x>=source.width||y<0||y>=source.height||!ctx.getImageData(cx,cy,1,1).data[3])return;
   sample=x+y*source.width;sampling=false;mask()
  };
  function lock(on){controls.disabled=reset.disabled=submit.disabled=on}
  async function send(event){
   if(busy||sending||!valid()||submit.disabled)return;
   if(telegram&&(!event.isTrusted||!ready))return;
   busy=true;lock(true);
   try{
    const rgba=ctx.getImageData(0,0,512,512).data;
    if(!rgba.some((v,i)=>i%4===3&&v)){status.textContent=l('המדבקה ריקה. אפשר להחזיר את הרקע','Empty sticker. Restore the background.');return}
    if(telegram){
     status.textContent=l('שליחה בטלגרם…','Sending via Telegram…');
     const result=await window.outgoingUI.sticker(contact,route,canvas,()=>sendTelegramSticker(event,contact,route,ready,reply),editor);
     if(!valid())return;
     if(!result?.sent||!result.id){
      status.textContent=result?.error==='cancelled'?l('השליחה בוטלה','Send cancelled'):
       l('אין אישור שליחה. כדאי לבדוק בשיחה לפני ניסיון נוסף','Send unconfirmed. Check the chat before retrying.');return
     }
     if(stickerRoute(contact)===route){
      if(ownStickers?.contact!==contact||ownStickers.route!==route)ownStickers={contact,route,items:[]};
      ownStickers.items.unshift(ready);ownStickers.items.splice(12)
     }
     closeChatInfo();return
    }
    status.textContent=l('מכינים את המדבקה…','Preparing sticker…');
    const transfer=route==='whatsapp'?beginUpload(contact,'sticker'):null;
    const sticker=await stickerWebP(canvas,valid);
    if(!valid()||document.hidden)return;
    if(stickerRoute(contact)!==route){status.textContent=l('ערוץ השליחה השתנה','Sending platform changed');return}
    const result=await window.outgoingUI.sticker(contact,route,canvas,()=>route==='whatsapp'?
     ask('sendMadeSticker',{jid:contact.jid,...(transfer?{transfer}:{}),name:String(contact.name).slice(0,250),sticker,text:reply?.id||''}):
     directSticker(contact,route,'data:image/webp;base64,'+sticker),editor);
    if(result.error){
     if(valid())status.textContent=result.error==='cancelled'?'':result.error==='uncertain'||result.error==='timeout'?
      l('אין אישור שליחה. כדאי לבדוק בשיחה לפני ניסיון נוסף','Send unconfirmed. Check the chat before retrying.'):
      l('לא ניתן לשלוח את המדבקה. אפשר לנסות שוב','Sticker could not be sent. Please try again.');
     return
    }
    if(!live)return;
    if(valid()){
     closeChatInfo();
     if(reply===replyTarget&&reply?.id)setReply();
     if(contact.historical&&result.cached)messages(contact,'open');
     if(!result.cached)notice(l('נשלח. שמירת העותק המקומי נכשלה','Sent. Local copy unavailable'))
    }
    if(route==='whatsapp'){version=-1;schedule(50)}
   }catch{
    if(valid())status.textContent=l('לא ניתן להמיר את התמונה למדבקה. אפשר לנסות תמונה אחרת','Could not convert this photo to WebP. Try a different image.')
   }finally{busy=false;if(valid())lock(false)}
  }
  const dest=node('div','makeDest');
  dest.append(telegram?window.chatFeeds.icon('telegram'):avatar(contact),node('strong','',telegram?'Telegram · '+contact.name:contact.name));
  submit.prepend(iconEl('dispatch'));
  controls.append(shape,pad.row,cut,tolerance.row);editor.append(dest,view,controls,status,submit);
  chatInfo.restoreTo=by('happy');chatInfo.back=closeChatInfo;chatInfo.replaceChildren(head,editor);chatInfo.hidden=false;chatInfo.setAttribute('aria-label',title);
  by('room').inert=by('inbox').inert=true;back.focus({preventScroll:true});lock(true);tolerance.row.hidden=true;
  let bitmap;
  try{
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size)throw Error();
   bitmap=await createImageBitmap(file);
   if(!valid())return;
   const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));
   source.width=Math.max(1,Math.round(bitmap.width*scale));source.height=Math.max(1,Math.round(bitmap.height*scale));
   src.imageSmoothingQuality='high';src.drawImage(bitmap,0,0,source.width,source.height);
   lock(false);defaults()
  }catch{
   if(!valid())return;
   view.hidden=controls.hidden=submit.hidden=reset.hidden=true;
   status.textContent=l('לא ניתן לקרוא את התמונה. בחרו תמונת JPEG, PNG או WebP','Choose a readable JPEG, PNG or WebP photo.')
  }finally{bitmap?.close()}
 }
