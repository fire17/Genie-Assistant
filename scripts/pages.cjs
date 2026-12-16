// The hosted build shares the phone UI and audio samples with the local app.
// Disable local dispatch before any permission prompt or network attempt.
const fs=require('node:fs'),path=require('node:path');
module.exports=function pages(html) {
 function patch(from,to){
   if(!html.match(typeof from==='string'?/.*/:from)||typeof from==='string'&&!html.includes(from))throw Error('Missing Pages hook '+from);
   html=html.replace(from,()=>to)
 }
 patch('<head>',`<head>
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; connect-src https://api.open-meteo.com https://geocoding-api.open-meteo.com; base-uri 'none'; form-action 'none'">`);
 patch('</style>',`#wake,#reportBar,#reportPanel,#live{display:none!important}
 #demo{background:linear-gradient(115deg,#92f4ef,#cacdfd 55%,#ffdfce);color:#161935;flex:1.35}
 #demo[aria-pressed=true]{background:#ffd4d8;color:#5b1f31}
 .publicLinks{display:flex;justify-content:center;flex-wrap:wrap;gap:9px 19px;margin:16px 0 3px;font-size:14px}
 .publicLinks a{color:#bce9ed;text-decoration:underline;text-decoration-color:#bce9ed55;text-underline-offset:4px}
 .publicLinks a:focus-visible,.publicLinks a:hover{color:white}
</style>`);
 patch('<p id="hint" aria-live="polite"></p>',`<p id="hint" aria-live="polite"></p>
 <div class="publicLinks" dir="ltr"><a href="./compose.html">Compose Replay</a><a href="./Genie-Requirements.html">Requirements</a><a href="https://github.com/fire17/Genie-Assistant">GitHub</a></div>`);
 patch(/const idle='[^']*';/,"const idle='גרסת הדגמה · שיחות חיות, הפעלה קולית והכתבה דורשות חיבור למחשב.';");
 patch(/<p id="explain">.*?<\/p>/,'<p id="explain">לחיצה על פס האור מנגנת שיחה לדוגמה. לחצו עליו שוב לעצירה. אפשר לנסות את ההודעות ואת הפעולות המהירות.</p>');
 html=html.replace(/by\('explain'\)\.textContent=.*$/gm,'');
 patch('פתיחת שיחה חיה עם ג׳יני','ניגון שיחה לדוגמה');
 patch(":'APIPlan · Realtime 2.1';wakeUI()",":'Genie · Demo';wakeUI()");
 patch("toggle('live',e.detail?","toggle('demo',e.detail?");
 patch('function enableDictation(){',"function enableDictation(){return phoneToast('הכתבה חיה זמינה בגרסה המחוברת למחשב');");
 patch("if(kind==='live'&&location.protocol==='file:')return stop('local');","if(kind==='live')return phoneToast('שיחה חיה זמינה בגרסה המחוברת למחשב');");
 patch("if(location.protocol==='file:')return stop('local');","return stop('local');");
 patch("if(pushing||!syncPending||location.protocol==='file:')return;","return;");
 patch("if(posting||!queue.length)return;","return;");
 patch("if(location.protocol==='file:'||!['all','agents'].includes(callAudience))return;","return;");
 patch("fetch('/genie-policy',{cache:'no-store'})","Promise.reject(new Error('Offline preview'))");
 patch("catalog.href=location.protocol==='file:'?'../Ginie-Capabilities.html':'/capabilities'","catalog.href='./capabilities.html'");
 patch("window.open('/compose',","window.open('./compose.html',");
 patch('היסטוריית כתיבה · Compose Replay','הדגמת כתיבה · Compose Replay');
 html=html.replaceAll('ws://127.0.0.1:43723/','wss://unavailable.invalid/');
 new Function(html.split('<script>')[1].split('</script>')[0]);
 fs.writeFileSync(path.join(__dirname,'../docs/index.html'),html)
}
