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
 async function saveVisual(button,params,ask,isOpen){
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
     if(!confirm(tr('Download this file?','להוריד את הקובץ?')+'\n'+filename)||!current(token))return;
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
 function render(p,bubble,ask,lazyImage,offerRecovery){
  const params={jid:p.jid,id:p.id,before:p.thumbRev};
  if(!p.filename){
   if(p.docStatus==='unsupported')bubble.append(node('small','waDocInfo','הקובץ זמין ב־WhatsApp'));
   else if(p.hasPeer!==false)offerRecovery(bubble,params);
   return
  }
  const box=node('div','waDoc'),title=node('div','waDocHead');
  const ext=p.filename.slice(p.filename.lastIndexOf('.')+1).toUpperCase();
  const name=node('bdi','',p.filename),label=node('span','waDocLabel'),size=p.size>=1048576?(p.size/1048576).toFixed(1)+' MB':Math.ceil(p.size/1024)+' KB';
  label.append(name,node('bdi','',size));title.append(node('span','waDocType',ext),label);
  if(p.docThumb){
   const thumb=node('div','waPreview waDocImage');box.append(thumb);
   lazyImage(thumb,'preview',params,p.thumbRev)
  }
  box.append(title);bubble.append(box);
  if(!p.canSave){
   box.append(node('small','waDocInfo','הקובץ חסר בהיסטוריה'));
   if(p.docStatus==='missing'&&p.hasPeer!==false)offerRecovery(bubble,params);
   return
  }
  const actions=node('div','waDocActions'),status=node('small','waDocInfo');
  const read=btn('קריאה','',e=>run(e,true)),download=btn('שמירה','',e=>run(e,false));
  status.setAttribute('role','status');
  if(p.canRead)actions.append(read);
  const cancel=btn('ביטול','',e=>{
   e.stopPropagation();
   if(pending?.button===download&&pending.handle){
    const handle=pending.handle;pending.handle=null;cancel.disabled=true;
    ask('closeDocument',{id:handle})
   }
  });
  cancel.hidden=true;actions.append(download,cancel);box.append(actions,status);
  let text;
  async function run(e,peek){
   e.stopPropagation();
   if(peek&&text){text.remove();text=null;read.textContent='קריאה';return}
   if(pending){notice('כבר מתבצעת הורדת קובץ');return}
   read.disabled=download.disabled=true;
   status.textContent='הכנת הקובץ…';
   const token=crypto.randomUUID();
   const job=pending={token,button:download,jid:p.jid};
   try{
    let r=await ask(peek?'documentText':'document',params);
    if(!peek&&r.token){
     const handle=r.token;
     if(!/^[A-Z2-7]{26,64}$/.test(handle))throw Error();
     job.handle=handle;
     cancel.disabled=cancel.hidden=false;download.hidden=true;
     let percent=0;
     while(current(token)&&job.handle){
      r=await ask('pollDocument',{id:handle});
      if(!current(token)||!job.handle||r.status!=='loading')break;
      if(r.size&&r.received>0)percent=Math.min(99,Math.max(percent,Math.floor(100*r.received/r.size)));
      status.textContent='הכנת הקובץ · '+percent+'%';
      await new Promise(resolve=>setTimeout(resolve,350))
     }
     if(!current(token)||!job.handle){status.textContent='';return}
     cancel.hidden=true;download.hidden=false;
     if(r.status==='ready'){
      if(!r.filename||!r.size)throw Error();
      if(window.GenieWhatsApp?.desktop){
       saveDesktop(r.filename,handle);
       job.handle=null; // desktop releases the lease after the response ends
       status.textContent='ההורדה הועברה לדפדפן';return
      }
      status.textContent='בחירת מקום לשמירה…';
      r=await ask('documentSave',{id:handle,transfer:token})
     }
    }
    if(!current(token)){status.textContent='';return}
    if(r.status==='expired'){
     status.textContent='הקישור פג';
     if(p.hasPeer!==false)offerRecovery(bubble,params);
    }else if(r.error==='cancelled')status.textContent='';
    else if(r.error)throw Error();
    else if(peek&&typeof r.text==='string'){
     text=node('pre','waDocText',r.text);text.dir='auto';text.tabIndex=0;
     actions.before(text);read.textContent='סגירה';status.textContent=''
    }else if(r.saved)status.textContent='הקובץ נשמר';
    else if(r.status==='busy')status.textContent='יש להמתין לסיום ההורדה הקודמת'
    else throw Error()
   }catch{status.textContent='הקובץ לא זמין כרגע. אפשר לנסות שוב.'}
   finally{
    if(job.handle)ask('closeDocument',{id:job.handle});
    pending=null;read.disabled=download.disabled=download.hidden=false;cancel.hidden=true
   }
  }
 }
 return {render,current,saveVisual}
})();
