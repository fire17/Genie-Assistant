// Both a Safari shortcut and a manifest-based launch open the installed app.
;(()=>{
 const html=document.documentElement;
 let locale;
 try{locale=localStorage.getItem('genie.iphone.locale')}catch{}
 const he=locale?locale==='he':/^(he|iw)\b/i.test(navigator.language);
 html.lang=he?'he':'en';html.dir=he?'rtl':'ltr';
 const root=html.dataset.iphone==='root';
 // Preserve shared links to a particular library entry or demo screen.
 if(root&&(/^#more(?:\/|$)/.test(location.hash)||/^\?view=[a-z]+$/.test(location.search))){
  location.replace('./demo/'+location.search+location.hash);return
 }
 const gate=window.genieInstall.shouldShow();
 if(gate){
  if(html.dataset.iphone==='app')location.replace('./');
  else if(root){
   html.setAttribute('data-genie-install','');
   document.addEventListener('DOMContentLoaded',window.genieInstall.show,{once:true})
  }else window.genieInstall.show();
  return
 }
 if(!root&&html.dataset.iphone!=='app'){location.replace('./app.html');return}
 if(location.search||location.hash)history.replaceState(null,'',root?'./':'./app.html');
 if('serviceWorker' in navigator){
  // Keep the exact scope of older Home Screen installs. Reuse a repaired
  // registration instead of replacing its script URL on every cold start.
  const sw=navigator.serviceWorker,scope=new URL('./',location.href);
  window.genieRegisterWeb=async revision=>{
   const url=new URL('sw.js',scope);
   if(revision)url.searchParams.set('build',revision);
   else{
    const reg=await sw.getRegistration(scope.href).catch(()=>null);
    const worker=reg?.active||reg?.installing||reg?.waiting;
    if(reg?.scope===scope.href&&worker&&new URL(worker.scriptURL).pathname===url.pathname)return reg
   }
   return sw.register(url.href,{scope:scope.href,updateViaCache:'none'})
  };
  window.genieWebRegistration=window.genieRegisterWeb().catch(()=>null);
  const refresh=()=>{if(!document.hidden)navigator.clearAppBadge?.().catch(()=>{})};
  document.addEventListener('visibilitychange',refresh);refresh()
 }
})();
