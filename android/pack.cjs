// Package the shared phone renderer and controls with a digital assistant and optional phone pairing.
const fs=require('node:fs');
const read=f=>fs.readFileSync(f,'utf8');
// Rebuild the same shared input for a temporary preview without rewriting the website.
let html=process.argv.includes('--preview-build')
 ? require('../scripts/pages.cjs')(require('../src/chat/build.cjs')(),{demoOnly:true})
 : read('docs/demo/index.html');
if(!html.includes(require('../src/core/embed.cjs')))throw Error('Rebuild the shared phone page before packaging Android');
function patch(a,b){
 if(!(typeof a==='string'?html.includes(a):a.test(html)))throw Error('Android integration hook missing '+a);
 html=html.replace(a,()=>b);
}
// Leave static web previews and standalone fixtures self-contained. A
// signed Android release already has a host fingerprint for immutable files.
const apkFont=process.argv.includes('--apk-font');
if(apkFont){
 const url='https://appassets.androidplatform.net/fonts/emoji.woff2';
 const encoded=fs.readFileSync('src/chat/emoji.woff2').toString('base64');
 const inline='data:font/woff2;base64,'+encoded;
 const pos=html.indexOf(inline);
 if(pos<0||html.indexOf(inline,pos+1)>=0)throw Error('Expected one current inline emoji font');
 patch(inline,url);
 patch('font-src data:;', 'font-src data: '+url+';');
}
// The Android shell can serve built-in wallpapers and demo files locally.
// Keep the signed page independent of paths outside this fixed inventory.
if(process.argv.includes('--apk-art')){
 for(const file of ['src/home.webp','src/duplex/backdrop.webp',...['opal1.jpg','opal2.jpg','opal3.jpg','poster.jpg','opal.mp4'].map(f=>'src/chat/media/'+f)]){
  const type=file.endsWith('.mp4')?'video/mp4':file.endsWith('.webp')?'image/webp':'image/jpeg';
  const inline='data:'+type+';base64,'+fs.readFileSync(file).toString('base64');
  const pos=html.indexOf(inline);
  if(pos<0||html.indexOf(inline,pos+1)>=0)throw Error('Expected one inline '+file);
  patch(inline,'https://appassets.androidplatform.net/art/'+file.split('/').pop());
 }
}
if(process.argv[3]&&!process.argv[3].startsWith('--')){
 // Preserve the native photo ID via the shared photos table.
 const uri=(file,type)=>'data:image/'+type+';base64,'+fs.readFileSync(file).toString('base64');
 patch(uri('src/chat/photos/sun.jpg','jpeg'),process.argv.includes('--apk-art')?
  'https://appassets.androidplatform.net/art/sun.png':uri(process.argv[3],'png'));
}
patch('if(call?.speaker)call.speaker.gain.setTargetAtTime(v/100,call.ctx.currentTime,.025)',
 "if(call?.direct)GenieHost.volume(v/100);else if(call?.speaker)call.speaker.gain.setTargetAtTime(v/100,call.ctx.currentTime,.025)");
patch(' c.clearRect(-1,H-311,W+2,312);', [
 ' if(nativePainting){',
 '  if(deviceLinked)GenieHost.labMeter?.(u,a);',
 "  if(floatLayer.hasAttribute('data-motion')||floatLayer.hasAttribute('data-leaving')||floatLayer.hasAttribute('data-arriving'))syncLineCover();",
 '  if(stage.hasAttribute("data-gc"))composePanel.waveFrame();',
 '  return',
 ' }',
 ' c.clearRect(-1,H-311,W+2,312);'
].join('\n'));
patch(/<button id="chatKinds" [^>]*><\/button>/,'<div class="kindSlot"><div id="chatKinds" role="group"></div></div>');
patch('const kindGlass=null;',read('android/app/inbox-glass.js')+'\nconst kindGlass=makeInboxGlass();');
patch('</style>',read('android/app/inbox-glass.css')+'\n</style>');
patch('function save(){','function save(){nativePreset();');
patch('if(call?.direct)GenieHost.volume(v/100);','nativePreset();if(call?.direct)GenieHost.volume(v/100);');
patch('toggle(\'demo\',e.detail?', "toggle('live',e.detail?");
// CSS backdrop-filter cannot sample another application's window. Keep the
// site's own backdrop inside the clipped glass, never on the live launcher.
const backdrop=html.match(/<img id="upper".*?<img id="lower"[^>]+>/)[0];
patch(backdrop,read('android/app/home.html'));
patch('<div class="refracted"', '<div class="glassSource" aria-hidden="true">'+
 backdrop.replace(/ id="(upper|lower)"/g,'')+'</div><div class="refracted"');
// Chat is the launcher. Voice commands still use the floating tool window.
patch(" if(k==='message')return composeTo(args);",` if(k==='messages'&&!inChatTask&&GenieHost.openChat){
  if(visibleTool)hideUtilities();
  if(stage.classList.contains('in-chat'))closeMessages();
  GenieHost.openChat();
  return {status:'shown',summary:'נפתח Genie Chat'}
 }
 if(inChatTask&&Object.hasOwn(dailyLabels,k)&&k!=='message')return sendChatTool(args);
 if(k==='message')return composeTo(args);`);
patch('function inboxSettings(){','function inboxSettings(){if(inChatTask)return openChatSettings();');
patch('function closeMessages(){',`function closeMessages(){
 if(inChatTask){GenieHost.leaveChatTask();return}`);
patch('</head>',`<script type="text/javascript">if(window.GenieHost?.overlay?.())document.documentElement.setAttribute('data-assistant','');else if(window.GenieHost?.chatTask?.())document.documentElement.setAttribute('data-chat-task','')</script></head>`);
patch('</style>',read('src/panels/native.css')+'\n'+read('android/app/home.css')+read('android/app/overlay.css')+'\n</style>');

patch("connect-src https://api.open-meteo.com", "connect-src 'self' wss: https: https://api.open-meteo.com");
// Read only a native, short-lived ChatPlayback lease in this WebView.
patch("const readWorkMedia=null;",
 "const readWorkMedia=(token,signal)=>fetch('/genie-audio/'+token,{signal,mode:'same-origin',cache:'no-store',credentials:'omit',redirect:'error'});");
patch('</style>',read('src/chat/lab-context.css')+'\n'+read('src/chat/beta/hub.css')+'\n</style>');
patch('// Android feedback slot',['lab-outbox','lab-capture','lab-context','lab-chat','beta/program','beta/transport','beta/access','beta/profiles','beta/workspace','beta/hub'].map(name=>read('src/chat/'+name+'.js')).join('\n'));
// Use the phone's own settings and pairing route in the expanded settings widget.
patch("function home(message=''){\n   clear();",`function home(message=''){
   clear();
   const connectPhone=btn(null,'gpSecurity',()=>{exitUtilities();closeMessages();showDevice('pair')});
   connectPhone.append(iconEl('gpLock'),node('b','','Genie Link'),node('span','',GenieHost.paired()?'Realtime 2.1':'חיבור לטלפון'),iconEl('next'));
   root.append(connectPhone);
   if(GenieHost.exactClocks&&!GenieHost.exactClocks()){
    const alarms=btn(null,'gpSecurity',e=>{if(e.isTrusted)GenieHost.alarmAccess()});
    alarms.append(iconEl('alarm'),node('b','','הרשאה לתזמון מדויק'),iconEl('next'));
    root.append(alarms)
   }`);
patch(/   const secure=btn\(null,'gpSecurity',[\s\S]*?root.append\(replay\);/, '');
const hf=read('src/chat/handsfree.js');
const link=hf.slice(hf.indexOf('function link(s)'),hf.indexOf('async function toggle('))
 .replace("new WebSocket('ws://'+location.host+'/session')","deviceSocket(s)");
patch("function link(){stop('local')}",link);
const protocol=require('./protocol.cjs');
patch('  playPCM(s,Uint8Array.from(atob(m.audio)', '  if(!m.native)playPCM(s,Uint8Array.from(atob(m.audio)');
patch('Math.max(0,(s.until-s.ctx.currentTime)*1000+65)', 'Math.max(0,s.direct?(m.remainingMs||0)+65:(s.until-s.ctx.currentTime)*1000+65)');
patch(/async function toggle\(kind,[\s\S]*?^ \}/m,protocol+'\n'+read('android/app/magic-live.js')+'\n'+read('android/app/voice.js'));
patch("function enableDictation(){phoneToast('הכתבה חיה זמינה בגרסה המחוברת למחשב')}",
 read('src/chat/daily.js').match(/^function enableDictation\(\)\{[\s\S]*?^\}/m)[0]
 .replace(' if(testing||voiceNote)', ` if(!deviceLinked&&!GenieHost.paired()){
  phoneToast('לכתיבה חכמה יש לחבר את הטלפון דרך Genie Link בהגדרות. הטיוטה נשמרה.');return
 }
 if(testing||voiceNote)`));
// A compact portrait and reviewed character travel with the signed UI.
// A personalized APK can also supply the full-size portrait locally.
function jerryAssets(){
 const {GENIE_JERRY_PORTRAIT:image,GENIE_JERRY_PROFILE:profile}=process.env;
 const approved='30ee8df40fca609d493704bc683081c5538324a3dc556a69fd2e724d5c42ed97';
 const shared={
  image:'data:image/webp;base64,'+exact('android/jerry/cat.webp','47dab0a0f0fbbe1a53cff051bfe0647146d1bf5bee2d80d5465a806d0bd149d0').toString('base64'),
  profile:exact('android/jerry/paper-cat.txt',approved).toString('utf8')
 };
 if(!image&&!profile)return shared;
 function exact(file,hash){
  const bytes=fs.readFileSync(file);
  if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Unreviewed Jerry asset');
  return bytes
 }
 const png=exact(image,'af0c4c77dfdf5aadc1754da84da5c8a82380129c3e74dd13892ae65b6dd73a29');
 const text=exact(profile,approved);
 // A private APK can receive the same signed UI updates as a public APK.
 // Keep the original assets outside the replaceable page.
 if(process.argv.includes('--apk-art')){
  const path=require('node:path'),dir=path.dirname(process.argv[2]);
  fs.writeFileSync(path.join(dir,'art/jerry.png'),png,{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(dir,'jerry-profile.txt'),text,{flag:'wx',mode:0o600});
  return shared
 }
 return {personal:true,image:'data:image/png;base64,'+png.toString('base64'),profile:text.toString('utf8')}
}
patch('</style>',read('android/app/jerry-live.css')+'\n'+read('android/app/device-dev.css')+'\n</style>');
const cat=read('android/app/jerry-live.js').replace('/*jerry-stage*/',()=>read('android/app/jerry-stage.js')).replace('/*local-cat*/{}',()=>JSON.stringify(jerryAssets()));
patch('})();\n</script>','\n'+read('android/app/pair.js')+'\n'+read('android/app/overlay.js')+'\n'+read('android/app/viewport.js')+'\n'+read('android/app/source-alerts.js')+'\n'+read('src/iphone/telegram/alerts.js')+'\n'+read('android/app/telegram.js')+'\n'+read('android/app/home.js')+'\n'+read('src/panels/scene.js')+'\nif(GenieHost.panels)window.panelClient=geniePanels({rawInbox:!!GenieHost.rawInboxGestures,bounds:!!GenieHost.panelBounds,tray:!!GenieHost.panelTray,show:json=>GenieHost.panels(json),glyphs:GenieHost.panelGlyphs?items=>GenieHost.panelGlyphs(JSON.stringify(items)):null,clear:()=>GenieHost.clearPanels(),asset:(key,data)=>GenieHost.panelArt(key,data)});'+'\n'+read('android/app/device-dev.js').replace('/*device-observation*/',()=>read('android/app/dev-observation.js'))+'\n'+cat+'\nwindow.genieReady=true;\n})();\n</script>');
new Function(html.split('<script>')[1].split('</script>')[0]);
fs.writeFileSync(process.argv[2],html);
