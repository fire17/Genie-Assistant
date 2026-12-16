// Package the shared phone renderer and controls with a device home surface.
const fs=require('node:fs');
const read=f=>fs.readFileSync(f,'utf8');
let html=read('docs/index.html');
function patch(a,b){
 if(!(typeof a==='string'?html.includes(a):a.test(html)))throw Error('Android integration hook missing '+a);
 html=html.replace(a,()=>b);
}
patch('toggle(\'demo\',e.detail?', "toggle('live',e.detail?");
patch(/<img id="upper".*?<img id="lower"[^>]+>/,read('android/app/home.html'));
patch('</style>',read('android/app/home.css')+'\n</style>');
const hf=read('src/chat/handsfree.js');
const link=hf.slice(hf.indexOf('function link(s)'),hf.indexOf('async function toggle('))
 .replace("new WebSocket('ws://'+location.host+'/session')","deviceSocket(s)");
patch("function link(){stop('local')}",link);
patch(/async function toggle\(kind,[\s\S]*?^ \}/m,read('android/app/voice.js'));
patch("function enableDictation(){phoneToast('הכתבה חיה זמינה בגרסה המחוברת למחשב')}",
 read('src/chat/daily.js').match(/^function enableDictation\(\)\{[\s\S]*?^\}/m)[0]);
patch('})();\n</script>','\n'+read('android/app/home.js')+'\n})();\n</script>');
new Function(html.split('<script>')[1].split('</script>')[0]);
fs.writeFileSync(process.argv[2],html);
