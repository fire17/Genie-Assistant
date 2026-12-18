// Downloads are always user initiated. Never render a document as HTML,
// run a remote URL, or put the decrypted bytes in browser storage.
window.waDocument=(()=>{
 let pending;
 function current(token){
  const job=pending;
  return !!(job&&job.token===token&&job.button.isConnected&&active?.jid===job.jid&&window.waChat.live&&!document.hidden)
 }
 function save(result){
  if(!result.filename||!result.bytes||result.bytes.length>11184812)throw Error();
  const decoded=atob(result.bytes);
  if(!decoded.length||decoded.length!==result.size||decoded.length>8388608)throw Error();
  const data=new Uint8Array(decoded.length);
  for(let i=0;i<decoded.length;i++)data[i]=decoded.charCodeAt(i);
  const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
  const a=node('a');a.href=url;a.download=result.filename;a.rel='noopener';
  a.hidden=true;glass.append(a);
  try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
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
   box.append(node('small','waDocInfo',p.docStatus==='too_large'?'מעל 8 מ״ב · פתיחה ב־WhatsApp':'הקובץ חסר בהיסטוריה'));
   if(p.docStatus==='missing'&&p.hasPeer!==false)offerRecovery(bubble,params);
   return
  }
  const actions=node('div','waDocActions'),status=node('small','waDocInfo');
  const read=btn('קריאה','',e=>run(e,true)),download=btn('שמירה','',e=>run(e,false));
  status.setAttribute('role','status');
  if(p.canRead)actions.append(read);
  actions.append(download);box.append(actions,status);
  let text;
  async function run(e,peek){
   e.stopPropagation();
   if(peek&&text){text.remove();text=null;read.textContent='קריאה';return}
   if(pending){notice('כבר מתבצעת הורדת קובץ');return}
   read.disabled=download.disabled=true;
   status.textContent='הכנת הקובץ…';
   const token=crypto.randomUUID();
   pending={token,button:download,jid:p.jid};
   try{
    const r=await ask(peek?'documentText':'document',{...params,transfer:token});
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
    else if(!peek&&window.GenieWhatsApp?.desktop){save(r);status.textContent='ההורדה הועברה לדפדפן'}
    else throw Error()
   }catch{status.textContent='הקובץ לא זמין כרגע. אפשר לנסות שוב.'}
   finally{pending=null;read.disabled=download.disabled=false}
  }
 }
 return {render,current}
})();
