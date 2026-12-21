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
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
   let last=Date.now();
   const refresh=()=>{
    if(document.hidden)return;
    navigator.clearAppBadge?.().catch(()=>{});
    if(Date.now()-last>60000){last=Date.now();reg.update().catch(()=>{})}
   };
   document.addEventListener('visibilitychange',refresh);refresh()
  }).catch(()=>{})
 }
})();
