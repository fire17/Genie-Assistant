// Publish a separate Home Screen app without changing the native package,
// local hosts, editor PWA or the existing demo's storage and service worker.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const src=name=>fs.readFileSync(path.join(__dirname,'../src/iphone',name),'utf8');
const dir=path.join(__dirname,'../docs/iphone');
const webNotes=require('../src/chat/release-history.cjs')(JSON.parse(src('releases.json')));
const put=(name,data)=>fs.writeFileSync(path.join(dir,name),data);
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
// Both the installation link and the address copied after launch share the
// same public card. Keep it static and separate from personal chat state.
const canonical='https://assistant.akeyo.io/';
const title='Genie Chat — One inbox for people and AI';
const description='Message friends, connect your AI agents and keep notes on your phone or PC.';
const image=canonical+'iphone/genie-chat-v1.jpg';
const alt='Genie Chat’s mint and lilac speech bubble encircled by light';
const meta=`<title>${title}</title>
<link rel="canonical" href="${canonical}">
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Genie Chat">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${alt}">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Genie">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="./app.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png">
<link rel="icon" href="./icon-192.png">`;
function build(page){
 fs.mkdirSync(dir,{recursive:true});
 const index=`<!doctype html>
<html lang="en" data-iphone="install"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,height=device-height,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#15233a"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'">
${meta}
<style>body{margin:0;background:#15233a;color:white}${src('install.css')}</style></head>
<body><noscript>Enable JavaScript to start Genie.</noscript>
<script>${src('install.js')}\n${src('boot.js')}</script>
</body></html>`;
 put('index.html',index);put('app.webmanifest',src('app.webmanifest'));
 // Use Apple's installed color emoji font and leave the preview-only
 // wallpaper and sound clips out of the first download on cellular.
 const slim=page.replace(/@font-face\{\s*font-family:GenieEmoji;[^}]*\}/,'')
  .replace(/(<img id="(?:upper|lower)" alt="") src="data:image\/webp;base64,[^"]+"/g,'$1')
  .replace(/^const clips=\[.*\];$/m,'const clips=[];')
  .replace(/^[ \t]+$/gm,'');
 const client=require('./wa-client.cjs');
 let app=require('./web-pairing.cjs')(client.media(require('./iphone-chat.cjs')(slim)));
 app=require('./iphone-meta.cjs')(app);
 app=require('./iphone-google.cjs')(app);
 for(const name of ['google-auth.html','google-auth.js'])put(name,src('google/'+name));
 function patch(from,to){
  if(app.split(from).length!==2)throw Error('Expected one iPhone hook: '+from.slice(0,80));
  app=app.replace(from,()=>to)
 }
 // Only the web build adds the system share sheet to the shared selection
 // controller. Reuse its live selection checks, recipient review and grants.
 require('./iphone-share.cjs')(patch,src);
 // The linked WhatsApp worker owns the log. Keep the timeline a local view.
 const bindRoom='  chatActivity.bind(t);tagging.bind(t);';
 patch(bindRoom,bindRoom+'iphoneThreadCalls.bind(t);');
 const loadPosts=' async function messages(t,kind,loaded=null,pages=0){';
 patch(loadPosts,src('call-timeline.js')+'\n'+loadPosts);
 const done="  if(kind==='older')return batch.length;";
 patch(done,"  if(kind!=='open'&&!result.follow)iphoneThreadCalls.refresh(t);\n"+done);
 patch('</style>',src('call-timeline.css')+'\n</style>');
 // Bind the shared release UI to the installed web app. Its versions and
 // availability are independent of Android APK or Composer releases.
 patch(app.match(/^const releaseNotes=.*;$/m)?.[0]||'missing notes','const releaseNotes='+JSON.stringify(webNotes)+';');
 patch("const version=n=>'Genie '+n;","const version=n=>'Genie Web '+n;");
 patch("state.available>state.current&&","state.available>=state.current&&");
 patch('window.installGenieRelease(state.available)','window.genieWebRelease.install()');
 patch('window.readGenieRelease(read)','window.genieWebRelease.read()');
 patch("typeof window.GenieHost?.checkUpdates==='function'","!!window.genieWebRelease");
 patch('window.GenieHost.checkUpdates()','window.genieWebRelease.check()');
 patch("if(state.current>state.installed){", "if(note?.previewSetting)window.genieWaPreview?.control(hero);if(state.current>state.installed){");
 patch("button.setAttribute('aria-busy',String(busy))\n }\n function checkControl", "button.setAttribute('aria-busy',String(busy));window.genieWebRelease?.render(control)\n }\n function checkControl");
 patch("const welcome=stage.dataset.waScreen==='welcome';\n  if(gateBack", "const welcome=['welcome','webRecovery'].includes(stage.dataset.waScreen);\n  if(gateBack");
 patch("if(stage.dataset.waScreen!=='welcome')leave()", "if(!['welcome','webRecovery'].includes(stage.dataset.waScreen))leave()");
 patch("function cancelPreference(){\n  if(host.desktop)return;","function cancelPreference(){\n  if(!phoneLink.mobile())return;");
 patch("stopPair(!host.desktop&&cancelToNumber)","stopPair(phoneMode&&phoneLink.mobile()&&cancelToNumber)");
 patch('if(!recover)cancelPreference();','phoneLink.hint(page,next);if(!recover)cancelPreference();');
 patch("waiting();requestPhone(++attempt,phone)","phoneLink.prepare();waiting();requestPhone(++attempt,phone)");
 patch("window.genieWelcome.copyCode(page,field,status);",
  "phoneLink.attach(page,field,status,recoverCode);window.genieWelcome.copyCode(page,field,status);");
 patch("function show(next,announce=true){","function show(next,announce=true){if(next!=='pairing'&&next!=='code')phoneLink.cancel();");
 patch("const result=await ask('number');","const result={};");
 patch("window.waChat=(()=>{",src('phone-link.js')+"\nwindow.waChat=(()=>{");
 patch('<html lang="he" dir="rtl">','<html lang="he" dir="rtl" data-iphone="app">');
 patch('default-src \'none\';',"default-src 'none'; worker-src 'self'; manifest-src 'self';");
 // Limit the Telegram SDK to its five production data centers.
 const telegramSockets=['pluto','venus','aurora','vesta','flora'].map(dc=>'wss://'+dc+'.web.telegram.org').join(' ');
 patch("connect-src https://api.open-meteo.com","connect-src blob: https://raw.githubusercontent.com/fire17/Genie-Assistant/genie-release-media/v1/ wss://web.whatsapp.com "+telegramSockets+" https://gmail.googleapis.com https://www.googleapis.com https://api.open-meteo.com");
 patch('content="width=device-width,initial-scale=1,viewport-fit=cover"','content="width=device-width,height=device-height,initial-scale=1,viewport-fit=cover"');
 patch('<meta name="theme-color" content="#0d0d17">','<meta name="theme-color" content="#15233a">');
 app=app.replace(/<title>.*?<\/title>/,()=>meta).replace('<link rel="icon" href="data:,">','');
 patch('</style>',[src('chats.css'),src('people.css'),src('permissions.css'),src('wa-push.css'),src('workspace/workspace.css'),src('google/access.css'),src('direct.css'),src('mobile.css'),src('updates.css'),src('desktop.css'),src('welcome.css'),src('install.css'),src('liquid.css'),'</style>'].join('\n'));
 patch('</style>',[src('message-share.css'),src('press-menu.css'),src('dock-optics.css'),src('dev-view.css'),'</style>'].join('\n'));
 // Keep the complete head well inside WhatsApp's first 300 KB, even
 // after the shared interface and embedded fonts grow.
 const sheet=app.match(/<style>([\s\S]*?)<\/style>/);
 if(!sheet)throw Error('Missing Genie stylesheet');
 const format=src('push.js').match(/\/\/ BEGIN genieWaCard[\s\S]*?\/\/ END genieWaCard/);
 if(!format)throw Error('Missing WhatsApp preview formatter');
 const publicFiles=src('sw.js').match(/\/\/ BEGIN publicFiles[\s\S]*?\/\/ END publicFiles/);
 if(!publicFiles)throw Error('Missing verified public cache helper');
 const wakeAssets=Object.fromEntries(['engine.wasm.gz','sqlite3.wasm'].map(file=>
  [file,hash(fs.readFileSync(path.join(dir,'wa',file)))]));
 put('wa-push-sw.js',[src('wa-receipt.js'),format[0],publicFiles[0],src('wa-wake.js')
  .replace('/*WA_WAKE_ASSETS*/{}',JSON.stringify(wakeAssets)),src('wa-push-sw.js')].join('\n'));
 put('app.css',sheet[1].trim()+'\n');
 patch(sheet[0],'<link rel="stylesheet" href="./app.css">');
 patch("style-src 'unsafe-inline';","style-src 'self' 'unsafe-inline';");
 patch('</head>',`<script>${['install.js','boot.js','push.js','wa-receipt.js','wa-preview.js','wa-push.js','permissions.js','direct.js','directory.js'].map(src).concat(client()).join('\n;\n')}</script></head>`);
 patch('<script>\n(()=>{\nconst genieCore=',"<script>\n(()=>{\nif(window.genieInstall.shouldShow())return;\nconst genieCore=");
 patch("platform?'./irohman_web.js':location.pathname.startsWith('/demo/')?'../device/irohman_web.js':'./device/irohman_web.js'","'./irohman_web.js'");
 patch("await conn.write({kind:'welcome',v:1,", "await conn.write({kind:'welcome',v:1,...(peer.scope==='agent'&&greeting.webPush===true&&window.geniePush.supported()?{webPush:true}:{}),");
 patch("if(m.kind==='pong')continue;","if(window.geniePush.frame(peer,conn,m))continue;\n    if(m.kind==='pong')continue;");
 const committed="if(unseen)p.unread=Math.max(0,p.unread-1);\n   throw e\n  }";
 patch(committed,committed+"\n  if(unseen&&p.scope==='agent')window.geniePush.agentUnread(p,m);");
 patch("function release(peer,conn){","function release(peer,conn){\n  window.geniePush.disconnect(peer,conn);");
 patch('peers.delete(p.key);','window.geniePush.unlink(p);peers.delete(p.key);');
 patch('})();\n</script>\n</body>',`\n;${src('people.js')}\n;${src('codex.js')}\n;${src('chats.js')}\n;${src('desktop.js')}\n;${src('welcome.js')}\n;${src('dock-optics.js')}\n;${src('liquid.js')}\n;${src('dev-view.js')}\n;window.genieIphone.start();\n${src('updates.js')}\nif(window.GenieWhatsApp?.hasSession())window.waChat.start();else window.genieWelcome.start();\n})();\n</script>\n</body>`);
 app=app.replace(/^[ \t]+$/gm,'');
 app=require('./iphone-telegram.cjs')(app);
 // Page identity is separate from the worker hash. A new controller can
 // already be active while Safari is still displaying an older document.
 const pageID=hash(app+sheet[1]).slice(0,20);
 patch('/*WEB_PAGE*/',pageID);
 for(const match of app.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(match[1]);
 put('app.html',app);
 // Serve the real inbox in place. Keep the previous installed package
 // and its service worker scope valid while sharing account storage.
 const root=app.replace('data-iphone="app"','data-iphone="root"')
  .replaceAll('./irohman_web.js','./iphone/irohman_web.js')
  .replaceAll('./qr-only.mjs','./iphone/qr-only.mjs')
  .replaceAll('./view-mic.js','./iphone/view-mic.js')
  .replaceAll('./icon-','./iphone/icon-')
  .replace('href="./app.css"','href="./iphone/app.css"');
 put('../index.html',root);
 const manifest=JSON.parse(src('app.webmanifest'));
 manifest.start_url='./';
 for(const icon of manifest.icons)icon.src=icon.src.replace('./','./iphone/');
 put('../app.webmanifest',JSON.stringify(manifest,null,2)+'\n');
 const glue=fs.readFileSync(path.join(dir,'../device/irohman_web.js'),'utf8')
  .replace('export { initSync, __wbg_init as default };','export { initSync, initializeIphoneTransport as default };')
  .replace("new URL('irohman_web_bg.wasm'", "new URL('../device/irohman_web_bg.wasm'")
  .replace(/new (Request|WebSocket)\(getStringFromWasm0\(arg0, arg1\)/g,
           'new $1(relayUrl(getStringFromWasm0(arg0, arg1))');
 if(glue.split('relayUrl(').length!==4||!glue.includes('../device/irohman_web_bg.wasm')||
    !glue.includes('initializeIphoneTransport as default'))throw Error('Check WebKit transport hooks');
 put('irohman_web.js','/*\n'+fs.readFileSync(path.join(dir,'../device/LICENSE.txt'),'utf8')+'\n*/\n'+src('relay.js')+'\n'+glue);
 put('view-mic.js',src('view-mic.js'));
 const assets=['index.html','app.html','app.css','app.webmanifest','icon-180.png','icon-192.png','icon-512.png','irohman_web.js','view-mic.js','../device/irohman_web_bg.wasm'];
 function serviceWorker(base,paths,source){
  const files=Object.fromEntries(paths.map(name=>[name,hash(fs.readFileSync(path.join(dir,base,name)))]));
  const companion=['worker.js','wasm_exec.js','engine.wasm.gz','sqlite3.mjs','sqlite3.wasm'];
  const optional=Object.fromEntries(companion.map(file=>[(base?'iphone/':'')+'wa/'+file,
   hash(fs.readFileSync(path.join(dir,'wa',file)))]));
  optional[(base?'iphone/':'')+'qr-only.mjs']=hash(fs.readFileSync(path.join(dir,'qr-only.mjs')));
  optional[(base?'iphone/':'')+'telegram.js']=hash(fs.readFileSync(path.join(dir,'telegram.js')));
  const worker=src('wa-receipt.js')+'\n'+source.replace('/*WEB_PAGE*/',pageID).replace('/*WEB_RELEASE*/0',String(webNotes[0].version)).replace('/*FILES*/{}',JSON.stringify(files,null,2)).replace('/*WA*/{}',JSON.stringify(optional,null,2));
  const build=hash(worker).slice(0,20);
  put(base+'sw.js',worker.replace('/*VERSION*/',build));
  return (base?'genie-root-':'genie-iphone-')+build
 }
 const iphoneBuild=serviceWorker('',assets,src('sw.js'));
 const rootAssets=assets.filter(name=>name!=='app.html').map(name=>
  ['index.html','app.webmanifest'].includes(name)?name:path.posix.normalize('iphone/'+name));
 const rootBuild=serviceWorker('../',rootAssets,src('sw.js').replace('genie-iphone-','genie-root-')
  .replace("here('icon-192.png')","here('iphone/icon-192.png')").replaceAll("here('app.html')","here('./')"));
 // This small file is intentionally outside both workers' allowlists.
 put('../web-release.json',JSON.stringify({release:webNotes[0].version,root:rootBuild,iphone:iphoneBuild})+'\n');
}
module.exports=build;
if(require.main===module)build(fs.readFileSync(path.join(dir,'../demo/index.html'),'utf8'));
