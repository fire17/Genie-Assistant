// The public PWA uses Android's real Telegram UI and the exact same feed.
// Adapt its platform boundaries here. Android and the demo remain unchanged.
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
function replace(source,before,after){
 if(source.split(before).length!==2)throw Error('Check Telegram web hook: '+before);
 return source.replace(before,()=>after)
}
module.exports=function iphoneTelegram(app){
 let ui=read('android/app/telegram.js');
 const patch=(before,after)=>{ui=replace(ui,before,after)};
 patch('// Android-only Telegram adapter. The public preview never loads this code.','// Direct Telegram adapter for the installed web app.');
 patch('const vault=window.GenieTelegram;',read('src/iphone/telegram/vault.js')+'\n'+read('src/iphone/telegram/alerts.js')+'\n const vault=browserTelegramVault();');
 patch("s.request=lib.feed(reader,account,valid,t('קובץ מצורף','Attachment'));",`const alerts=telegramAlerts(reader,account,valid);
  const feed=lib.feed(alerts.reader,account,valid,t('קובץ מצורף','Attachment'));
  s.request=async(op,q)=>{
   const result=await feed(op,q);
   alerts.result(op,q,result);
   return result
  };`);
 patch("const library=()=>import('/telegram.js');","const library=()=>import('/iphone/telegram.js');");
 // A previously paired computer remains a choice on the setup form.
 // Do not let that older connection hide direct sign-in on the phone.
 patch('  if(!live&&!vault.paired()&&legacy?.paired?.())return legacy.open();','');
 patch("if(legacy?.open)action(t('חיבור דרך מחשב (אופציונלי)','Connect by computer (optional)'),",
  "if(legacy?.open)action(legacy.paired?.()?t('ניהול החיבור למחשב','Manage computer connection'):t('חיבור דרך מחשב (אופציונלי)','Connect by computer (optional)'),");
 patch("q.confirmed!==true||document.hidden||!vault.approveSend()","q.confirmed!==true||document.hidden||!vault.approveSend(op,q)");
 patch("window.chatFeeds.drop('telegram');vault.clear();\n  old?.client.destroy().catch(()=>{});\n  changed()",
  `window.chatFeeds.drop('telegram');window.geniePush?.inbox?.clear('telegram');
  old?.client.destroy().catch(()=>{});
  vault.clear().then(ok=>{vault.release();if(ok)changed()})`);
 patch('const saved=JSON.parse(vault.load()),lib=await library();',`if(!await vault.acquire())return null;
   if(restoring!==owner){if(!live&&!restoring)vault.release();return null}
   const saved=JSON.parse(await vault.load()),lib=await library();`);
 patch('if(restoring===owner&&revoked(e))forget();',`if(restoring===owner){
    if(revoked(e))forget();
    else vault.release()
   }`);
 patch('stop();vault.protect(false);',`stop();
   if(!live&&!restoring&&!vault.paired())vault.release();
   window.removeEventListener('pagehide',leave);`);
 patch('  function end(){', '  function leave(event){if(!event.persisted)end()}\n  function end(){');
 patch('vault.protect(true);loading();',`window.addEventListener('pagehide',leave);
  loading();
  if(!vault.supported())return title(t('נדרש דפדפן מעודכן','A newer browser is needed'),
   t('פתחו את ג׳יני מחוץ לגלישה פרטית בדפדפן מעודכן.','Open Genie in an up-to-date browser outside private browsing.'));
  if(!await vault.acquire())return busy();
  if(!valid()){if(!live&&!restoring)vault.release();return}
  if(vault.paired())return manage();`);
 patch('if(!vault.save(JSON.stringify({...config,session,account:me.id}))){',
  'if(!await vault.save(JSON.stringify({...config,session,account:me.id}),a.valid)){');
 patch('attempt=null;attach(lib,a.client,me.id);',`if(!a.valid())return;
    attempt=null;attach(lib,a.client,me.id);`);
 patch('const client=live?.client;\n   restoring=null;live=null;\n   const ok=vault.clear();end();window.chatFeeds.drop(\'telegram\');',
  `loading();
   if(!await vault.acquire())return busy();
   if(!valid()){if(!live&&!restoring)vault.release();return}
   const client=live?.client;
   restoring=null;live=null;
   window.chatFeeds.drop('telegram');window.geniePush?.inbox?.clear('telegram');
   const ok=await vault.clear();vault.release();end();`);
 patch('  function manage(){',`  function busy(){
   if(valid())title(t('טלגרם פתוח בחלון אחר','Telegram is open in another window'),
    t('סגרו את החלון האחר של ג׳יני ונסו שוב.','Close the other Genie window and try again.'))
  }
  function manage(){`);
 patch('  if(live||vault.paired())return manage();',`  if(live||vault.paired()){
   if(!live&&!restoring&&vault.supported()){
    loading();
    if(!await vault.acquire())return busy();
    if(!live&&!restoring)vault.release();
    if(!valid())return
   }
   manage();return
  }`);
 patch(' window.genieProviders.telegram={open,request,paired:',` // Keep access to the underlying session inside the shared feed.
 webTelegramRequest=request;
 // Same locked account as the normal composer. Keep the exact set of
 // reviewed sends in the shared app closure, never on the public driver.
 reserveBroadcastTelegram=(event,messages)=>{
  const control=event.currentTarget,session=live,expires=Date.now()+120000;
  if(!session||!event.isTrusted||event.type!=='click'||!event.eventPhase||!control?.isConnected||
     control.disabled||document.hidden||!document.hasFocus())return;
  return messages.map(({jid,address,text,account})=>{
   let unused=true;
   return ()=>{
    if(!unused||session!==live||String(session.account)!==String(account)||!control.isConnected||
       !control.disabled||control.closest('[hidden],[inert]')||document.hidden||!document.hasFocus()||
       Date.now()>=expires)return {error:'cancelled'};
    unused=false;
    return run(session,'send',{jid,address,text,confirmed:true})
   }
  })
 };
 window.addEventListener('storage',e=>{
  if(e.key==='genie.iphone.telegram.v1'&&!live&&!restoring)changed()
 });
 window.addEventListener('pageshow',e=>{if(e.persisted&&vault.paired())changed()});
 window.genieProviders.telegram={direct:true,open,
  request:op=>op==='state'?request(op):Promise.resolve({error:'scope'}),paired:`);
 app=replace(app,'let beginTelegramUpload,reserveTelegramMedia;','let beginTelegramUpload,reserveTelegramMedia,webTelegramRequest;');
 app=replace(app,"if(id!=='sms')return await driver(id).request(op,data)",`if(id==='telegram'&&webTelegramRequest)return await webTelegramRequest(op,data);
   if(id!=='sms')return await driver(id).request(op,data)`);
 return replace(app,';window.genieIphone.start();',';'+ui+'\n;window.genieIphone.start();')
};
