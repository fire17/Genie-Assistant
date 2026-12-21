// On iOS, start a clipboard write in the Continue gesture. Deliver only
// the code belonging to that attempt. No clipboard reads or pairing URLs.
const phoneLink=(()=>{
 const mobile=()=>/iPhone|iPod/i.test(navigator.userAgent)||!window.genieWide.enabled();
 const l=inboxLabel;
 let job;
 function cancel(){
  if(!job)return;
  clearTimeout(job.timer);
  job.abort();job=null
 }
 function prepare(){
  cancel();
  if(!mobile()||document.hidden||!window.ClipboardItem||!navigator.clipboard?.write)return;
  try{
   let finish,abort;
   const data=new Promise((resolve,reject)=>{finish=resolve;abort=()=>reject(new Error('Stopped'))});
   data.catch(()=>{});
   const write=navigator.clipboard.write([new ClipboardItem({'text/plain':data})]);
   const result=write.then(()=>true,()=>false);
   job={finish,abort,result,timer:setTimeout(cancel,75000)}
  }catch{}
 }
 function hint(page,next){
  if(!mobile())return;
  const lead=node('small','webHandoffHint',l(
   'בלחיצה על המשך ג׳יני ינסה להעתיק את הקוד ולפתוח את WhatsApp לאישור.',
   'On Continue, Genie will try to copy your code and open WhatsApp for approval.'));
  next.before(lead);
  const field=page.querySelector('.waNumber');
  field.inputMode='tel';
  if(navigator.userActivation?.isActive)field.focus({preventScroll:true})
 }
 function attach(page,field,status,recover){
  if(!mobile())return;
  const valid=()=>field.isConnected&&!document.hidden&&stage.dataset.waScreen==='code';
  const launch=()=>{
   if(!valid())return;
   // The same Linked Devices destination as Android's phone-code flow.
   // Leave Genie open if the phone handles this as a regular web page.
   const a=document.createElement('a');
   a.href='https://wa.me/settings/linked_devices';
   a.target='_blank';a.rel='noopener noreferrer';
   page.append(a);a.click();a.remove();
   open.textContent=l('פתיחת WhatsApp מחדש','Reopen WhatsApp')
  };
  const open=btn(l('פתיחת WhatsApp','Open WhatsApp'),'waAction webOpenWA',launch);
  page.append(open);
  const retry=btn(l('הקישור לא הצליח?','Couldn’t link?'),'waText',recover);
  open.after(retry);
  const current=job;
  if(!current||!valid())return cancel();
  clearTimeout(current.timer);
  current.finish(new Blob([field.textContent],{type:'text/plain'}));
  current.result.then(copied=>{
   if(job!==current||!valid())return;
   job=null;
   if(!copied){
    status.textContent=l('העתיקו את הקוד לפני המעבר לוואטסאפ.','Copy the code before opening WhatsApp.');
    return
   }
   status.textContent=l('הקוד הועתק. הדביקו אותו בוואטסאפ.','Code copied. Paste it in WhatsApp.');
   status.classList.add('waCopied');
   if(navigator.userActivation?.isActive)launch()
  })
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()});
 window.addEventListener('pagehide',cancel);
 return {mobile,prepare,attach,cancel,hint}
})();
