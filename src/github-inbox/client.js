// Runs only on a Genie web deployment with its own same-origin inbox API.
// Session cookies stay in the browser. Each request is scoped to its account.
function githubPM(notify){
 let current=null,timer,stopped=false,checking;
 const profile=()=>current;
 // A top-level redirect works without popups. Restore setup once in this
 // tab only. Returning recipients go straight to their regular inbox.
 const pending='genie.github.return',now=Date.now();
 let resume=false,interrupted=false;
 try{
  const started=Number(sessionStorage.getItem(pending));
  sessionStorage.removeItem(pending);
  resume=started>0 && now>=started && now-started<600000
 }catch{}
 function finishSetup(failed){
  if(!resume)return;
  resume=false;interrupted=failed;
  setTimeout(()=>{
   if(!document.hidden&&chatInfo.hidden&&!room&&by('inboxMore')?.getClientRects().length)githubSettings()
  },0)
 }
 async function api(op,data={}){
  const expected=current?.account;
  const res=await fetch('/genie-inbox/'+op,{
   method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,account:expected}),
   signal:AbortSignal.timeout(15000)
  });
  const result=await res.json();
  if(expected!==current?.account)throw Error('cancelled');
  if(!res.ok){
   if(res.status===401){current=null;queueMicrotask(notify)}
   throw Error(result.error||'unavailable')
  }
  return result
 }
 function schedule(){
  clearTimeout(timer);
  if(!stopped&&current&&!document.hidden)timer=setTimeout(poll,10000)
 }
 function check(){
  if(!checking)checking=api('state').then(data=>{
   current=data.enabled?data:null;
   return data
  }).finally(()=>{checking=null;schedule()});
  return checking
 }
 async function poll(){
  const last=current;
  try{
   await check();
   if(last?.account!==current?.account||last?.revision!==current?.revision)notify()
  }catch{schedule()}
 }
 const ready=check().then(()=>true,()=>false);
 document.addEventListener('visibilitychange',()=>document.hidden?clearTimeout(timer):poll());
 window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer)});
 window.addEventListener('pageshow',e=>{stopped=false;if(e.persisted)poll()});
 window.addEventListener('online',poll);
 async function request(op,q={}){
  await ready;
  try{
   if(op==='state'){if(!current)finishSetup(true);return current||{enabled:false}}
   if(!current)return {error:'cancelled'};
   if(op==='send')q={...q,nonce:crypto.randomUUID().replaceAll('-','')};
   const result=await api(op,q);
   if(op==='list'){if(result.chats.length)resume=false;else finishSetup(false)}
   if(op==='read')notify();
   return result
  }catch(e){return {error:op==='send'&&!['invalid','changed','limited','cancelled','unavailable'].includes(e.message)?'send_unconfirmed':e.message}}
 }
 async function signIn(){
  const r=await api('begin',{iphone:location.pathname==='/iphone/app.html'});
  const url=new URL(r.location);
  if(url.origin!=='https://github.com'||url.pathname!=='/login/oauth/authorize')throw Error('invalid');
  try{sessionStorage.setItem(pending,String(Date.now()))}catch{}
  location.assign(url.href)
 }
 async function logout(){
  await api('logout');current=null;clearTimeout(timer);notify()
 }
 return {ready,profile,request,signIn,logout,api,interrupted:()=>interrupted}
}
