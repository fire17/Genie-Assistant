// Downloads are always user initiated. Never render a document as HTML,
// run a remote URL, or put the decrypted bytes in browser storage.
window.waDocument=(()=>{
 let pending;
 function current(token){
  const job=pending;
  return !!(job&&job.token===token&&job.button.isConnected&&(!job.isOpen||job.isOpen())&&active?.jid===job.jid&&window.waChat.live&&!document.hidden)
 }
 function saveDesktop(filename,handle){
  const a=node('a');a.href='/genie-document/'+handle;a.download=filename;a.rel='noopener';
  a.hidden=true;glass.append(a);
  try{a.click()}finally{a.remove()}
 }
 // Save only the verified original currently open in this chat. The
 // temporary document lease can survive the Android system picker.
 async function saveVisual(button,params,ask,isOpen,trigger){
  const tr=(en,he)=>stage.dir==='ltr'?en:he;
  if(pending)return notice(tr('Another file is being saved','כבר מתבצעת שמירה'));
  const token=crypto.randomUUID(),job=pending={button,jid:params.jid,token,isOpen};
  try{
   if(!current(token))return;
   const result=await ask('document',{...params,phase:'visual'});
   if(result.status==='busy')return notice(tr('Another file is being saved','כבר מתבצעת שמירה'));
   const {token:handle,filename,size}=result;
   if(!/^[A-Z2-7]{26,64}$/.test(handle))throw Error();
   job.handle=handle;
   if(!current(token))return;
   if(!filename||!Number.isSafeInteger(size)||size<1)throw Error();
   if(window.GenieWhatsApp?.desktop){
    if(!window.showSaveFilePicker){
     if(!await window.genieConsent({title:tr('Download this file?','להוריד את הקובץ?'),
      detail:filename,action:tr('Download','הורדה'),trigger,valid:()=>current(token)})||!current(token))return;
     saveDesktop(filename,handle);job.handle=null;
     return notice(tr('Handed off to browser downloads','ההורדה הועברה לדפדפן'))
    }
    if(!await window.GenieWhatsApp.saveVisual(filename,handle,size,()=>current(token)))return
   }else{
    const r=await ask('documentSave',{id:handle,transfer:token});
    if(r.error==='cancelled')return;
    if(!r.saved)throw Error()
   }
   if(window.waChat.live&&active?.jid===job.jid)notice(tr('Saved','הקובץ נשמר'))
  }catch(e){
   if(e?.name!=='AbortError'&&window.waChat.live&&active?.jid===job.jid)notice(tr('Could not save this file','לא ניתן לשמור את הקובץ'))
  }finally{
   if(job.handle)ask('closeDocument',{id:job.handle});
   pending=null
  }
 }
 function render(p,bubble,ask,lazyImage,offerRecovery,fitMedia){
  const tr=(en,he)=>stage.dir==='ltr'?en:he;
  const params={jid:p.jid,id:p.id,before:p.thumbRev};
  const filename=p.filename||tr('Attachment','קובץ מצורף');
  const ext=filename.match(/\.([a-z0-9]{1,10})$/i)?.[1].toUpperCase()||tr('File','קובץ');
  const size=p.size>=1048576?Number((p.size/1048576).toFixed(1))+' MB':p.size?Math.ceil(p.size/1024)+' KB':'';
  const box=node('div','waDoc'),panel=node('div','waDocPanel'),label=node('span','waDocLabel');
  const name=node('bdi','waDocName',filename),info=node('bdi','waDocMeta',[size,ext].filter(Boolean).join(' · '));
  name.dir='auto';info.dir='ltr';label.append(name,info);
  const title=btn('','waDocHead',e=>run(e,p.canRead?'peek':'open'));
  title.setAttribute('aria-label',(p.telegram?tr('Save ','שמירה '):p.canRead?tr('Read ','קריאה '):tr('Open ','פתיחה '))+filename);
  title.title=filename;
  // The same folded page is rasterized by Android and painted on the web.
  const badge=node('span','waDocType');
  badge.innerHTML='<svg viewBox="0 0 29 36" fill="currentColor"><path d="M4 0h15l10 10v22q0 4-4 4H4q-4 0-4-4V4q0-4 4-4Z"/><path fill="#829fbc" d="M19 0v7q0 3 3 3h7Z"/></svg>';
  badge.append(node('span','',ext.length<=4?ext:'FILE'));
  badge.setAttribute('aria-hidden','true');
  title.append(badge,label);
  const status=node('small','waDocInfo');status.setAttribute('role','status');
  if(p.docThumb){
   const thumb=btn('','waPreview waDocImage',e=>run(e,'open'));
   thumb.setAttribute('aria-label',title.getAttribute('aria-label'));thumb.disabled=!p.canSave;
   // Original-quality photos shared as files and first-page document previews
   // use the same bounds and scroll anchoring as ordinary media.
   if(p.width>0&&p.height>0)fitMedia(thumb,p.width,p.height);
   else{thumb.style.aspectRatio='1.5';thumb.dataset.unmeasured=''}
   box.append(thumb);lazyImage(thumb,'preview',params,p.thumbRev,false,p)
  }
  panel.append(title);box.append(panel,status);bubble.append(box);
  if(p.direct){
   const save=tr('Save ','שמירה ')+filename;
   const download=btn('','waDocSave',e=>run(e,'save'));
   download.setAttribute('aria-label',save);download.append(iconEl('waSaveVisual'));
   panel.append(download);return
  }
  if(!p.canSave){
   title.disabled=true;
   status.textContent=tr('File missing from synced history','הקובץ חסר בהיסטוריה');
   if(p.docStatus!=='too_large'&&p.hasPeer!==false)offerRecovery(bubble,params);
   return
  }
  const download=btn('','waDocSave',e=>run(e,'save'));
  download.append(iconEl('waSaveVisual'));
  download.title=tr('Save','שמירה');download.setAttribute('aria-label',download.title);
  const cancel=btn('','waDocCancel',e=>{
   e.stopPropagation();
   if(p.telegram)return window.telegramMedia.cancel(title);
   if(pending?.button!==title)return;
   const handle=pending.handle;pending.cancelled=true;pending.handle=null;cancel.disabled=true;
   if(handle)ask('closeDocument',{id:handle})
  });
  cancel.setAttribute('aria-label',tr('Cancel','ביטול'));cancel.append(iconEl('x'));
  cancel.hidden=true;panel.append(download,cancel);
  let text;
  async function run(e,action){
   e.stopPropagation();
   if(p.telegram){
    if(!e.isTrusted||title.disabled)return;
    const before=info.textContent;
    title.disabled=download.hidden=true;title.setAttribute('aria-busy','true');cancel.hidden=false;
    info.textContent=tr('Preparing file…','הכנת הקובץ…');info.dir='auto';
    try{
     await window.telegramMedia.save(title,p.telegram,null,bytes=>{
      if(p.size>0)info.textContent=Math.min(100,Math.floor(bytes*100/p.size))+'%'
     })
    }finally{
     title.disabled=download.hidden=false;cancel.hidden=true;title.removeAttribute('aria-busy');
     info.textContent=before;info.dir='ltr'
    }
    return
   }
   if(p.direct){
    if(!e.isTrusted||title.disabled)return;
    const save=panel.querySelector('.waDocSave');
    title.disabled=save.disabled=true;
    try{await window.genieFriends.saveAttachment(p.token,action==='open')}
    finally{title.disabled=save.disabled=false}
    return
   }
   const peek=action==='peek',open=action==='open'&&!window.GenieWhatsApp?.desktop;
   if(peek&&text){text.remove();text=null;title.setAttribute('aria-expanded','false');return}
   if(pending){notice(tr('Another transfer is in progress','כבר מתבצעת הורדת קובץ'));return}
   const token=crypto.randomUUID(),job=pending={token,button:title,jid:p.jid};
   const busy=()=>current(token)&&!job.cancelled;
   const preparing=tr('Preparing file','הכנת הקובץ');
   title.disabled=download.disabled=true;title.setAttribute('aria-busy','true');
   status.textContent='';info.textContent=preparing+'…';info.dir='auto';
   if(!peek){cancel.disabled=cancel.hidden=false;download.hidden=true}
   try{
    let r=await ask(peek?'documentText':'document',open?{...params,phase:'open'}:params);
    if(!peek&&r.token){
     const handle=r.token;
     if(!/^[A-Z2-7]{26,64}$/.test(handle))throw Error();
     job.handle=handle;
     let percent=0;
     while(busy()){
      r=await ask('pollDocument',{id:handle});
      if(!busy()||r.status!=='loading')break;
      if(r.size&&r.received>0)percent=Math.min(99,Math.max(percent,Math.floor(100*r.received/r.size)));
      info.textContent=preparing+' · '+percent+'%';
      await new Promise(resolve=>setTimeout(resolve,300))
     }
     if(!busy())return;
     cancel.hidden=true;download.hidden=false;
     if(r.status==='ready'){
      if(!r.filename||!Number.isSafeInteger(r.size)||r.size<=0||p.size&&p.size!==r.size)throw Error();
      if(window.GenieWhatsApp?.desktop){
       saveDesktop(r.filename,handle);job.handle=null;
       status.textContent=tr('Sent to browser downloads','ההורדה הועברה לדפדפן');return
      }
      info.textContent=open?tr('Opening…','פתיחה…'):tr('Choose a location…','בחירת מקום לשמירה…');
      r=await ask(open?'documentOpen':'documentSave',{id:handle,transfer:token});
      if(open&&r.opened){job.handle=null;return}
     }
    }
    if(!busy())return;
    if(r.status==='expired'){
     status.textContent=tr('The download link expired','הקישור פג');
     if(p.hasPeer!==false)offerRecovery(bubble,params);
    }else if(r.error==='cancelled')status.textContent='';
    else if(r.error==='noViewer')status.textContent=tr('No app can open this file. Tap the download arrow to save it.','אין יישום מתאים לפתיחה. אפשר לשמור בלחיצה על חץ ההורדה.');
    else if(r.error)throw Error();
    else if(peek&&typeof r.text==='string'){
     text=node('pre','waDocText',r.text);text.dir='auto';text.tabIndex=0;
     title.setAttribute('aria-expanded','true');status.before(text)
    }else if(r.saved)status.textContent=tr('Saved','הקובץ נשמר');
    else if(r.status==='busy')status.textContent=tr('Wait for the current download','יש להמתין לסיום ההורדה הקודמת');
    else throw Error()
   }catch{if(busy())status.textContent=tr('File unavailable. Tap to retry.','הקובץ לא זמין כרגע. אפשר לנסות שוב.')}
   finally{
    if(job.handle)ask('closeDocument',{id:job.handle});
    pending=null;title.disabled=download.disabled=download.hidden=false;cancel.hidden=true;
    title.removeAttribute('aria-busy');info.textContent=[size,ext].filter(Boolean).join(' · ');info.dir='ltr'
   }
  }
 }
 return {render,current,saveVisual}
})();
