// The hosted build shares the phone UI and audio samples with the local app.
// Disable local dispatch before any permission prompt or network attempt.
const fs=require('node:fs'),path=require('node:path');
module.exports=function pages(html) {
 function patch(from,to){
   if(typeof from==='string' ? !html.includes(from) : !from.test(html))throw Error('Missing Pages hook '+from);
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
 // Leave no loopback sockets, archive access or remote control paths in Pages.
 patch(/^function enableDictation\(\)\{[\s\S]*?^\}/m,"function enableDictation(){phoneToast('הכתבה חיה זמינה בגרסה המחוברת למחשב')}");
 patch(/^async function toggle\(kind,[\s\S]*?^\}/m,`async function toggle(kind,origin=195){
  if(voiceNote)return notice("קודם צריך לסיים את ההקלטה");
  if(kind!=='demo')return phoneToast('שיחה חיה זמינה בגרסה המחוברת למחשב');
  if(call)return stop();
  try {
   const ctx=context(),s=start('demo',ctx,origin);
   await ctx.resume();
   if(s===call)await sample(s)
  }catch{stop('audio')}
 }`);
 patch(/^async function setArmed\([\s\S]*?^\}/m,"function setArmed(){stop('local')}");
 patch(/^async function attachComposeImage\([\s\S]*?^\}/m,"async function attachComposeImage(){return false}");
 patch(/^function link\(s\)\{[\s\S]*?^\}/m,"function link(){stop('local')}");
 patch(/^function pushReports\(\)\{[\s\S]*?^\}/m,"function pushReports(){}");
 patch(/^const composeTrace=\(\(\)=>\{[\s\S]*?^\}\)\(\);/m,"const composeTrace={preview(){},voice(){},travel(){},sent(){},manual(){}};");
 patch(/^async function fromArchive\([\s\S]*?^async function showRecordings\(list\)\{[\s\S]*?^\}/m,"function showRecordings(){}");
 patch(/  fetch\('\/genie-policy',[\s\S]*?\}\)\.catch\(\(\)=>\{\}\);/,"");
 patch(/     if\(k==='tools'\)\{\n      controller=new AbortController\(\);[\s\S]*?policy=await r.json\(\);/,"     if(k==='tools'){return home('לא זמין בהדגמה')");
 patch("catalog.href=location.protocol==='file:'?'../Ginie-Capabilities.html':'/capabilities'","catalog.href='./capabilities.html'");
 patch("window.open('/compose',","window.open('./compose.html',");
 patch('היסטוריית כתיבה · Compose Replay','הדגמת כתיבה · Compose Replay');
 if(/new WebSocket|127\.0\.0\.1|localhost|fetch\(['"]\//.test(html))throw Error('Unexpected service endpoint in public preview');
 new Function(html.split('<script>')[1].split('</script>')[0]);
 fs.writeFileSync(path.join(__dirname,'../docs/index.html'),html)
}
