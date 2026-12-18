// One deterministic build, with different transport capabilities per host.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,20);
const core=read('engine/writer.js')+'\n'+read('engine/language.js');
const mode=process.argv[2]||'public';
if(!['public','mac','local'].includes(mode))throw Error('Choose public, mac or local');
const dir=mode==='public'?path.resolve(__dirname,'../../docs/composer'):path.resolve(process.argv[3]);
const transport={local:'browser',mac:'mac',public:'device'}[mode];
let script=[require('../core/embed.cjs'),core,mode==='public'?read('engine/device-edit.js'):'',read('app/ui.js'),read('app/'+transport+'.js'),mode==='public'?'':read('engine/compose-trace.js'),read('app/session.js')].join('\n');
if(mode==='public'&&/WebSocket|localhost|127\.0\.0\.1|\/compose\/event|fetch\(/.test(script))throw Error('Unexpected service access in static Composer');
new Function(script);
const links='<link rel="manifest" href="./app.webmanifest"><link rel="apple-touch-icon" href="./192.png"><link rel="icon" href="./192.png">';
const html=read('app/view.html').replace('APP_MODE',mode).replace('COMPOSER_STYLE',()=>read('app/style.css'))
 .replace('NETWORK',mode==='local'?"'self' ws: wss:":mode==='mac'?"'none'":"'self'")
 .replace('INSTALL_LINKS',mode==='mac'?'':links)
 .replace('COMPOSER_CODE',()=>"'use strict';\n"+script)
 .replace('<title>', '<meta name="genie-editor" content="'+digest(core)+'"><title>');
fs.mkdirSync(dir,{recursive:true});
const write=(file,value)=>fs.writeFileSync(path.join(dir,file),value);
if(mode!=='mac'){
 const icons=[192,512].map(n=>({src:'./'+n+'.png',sizes:n+'x'+n,type:'image/png'}));
 const manifest=JSON.stringify({name:'Genie Composer',short_name:'Composer',id:'./',start_url:'./',scope:'./',display:'standalone',background_color:'#101828',theme_color:'#101828',icons},null,2)+'\n';
 write('app.webmanifest',manifest);
 const assets={'./':html,'./index.html':html,'./app.webmanifest':manifest};
 for(const {src} of icons){assets[src]=fs.readFileSync(path.join(__dirname,src));write(src,assets[src])}
 if(mode==='public'){
  const worker=read('app/sw.js');
  const files=JSON.stringify(Object.fromEntries(Object.entries(assets).map(([file,value])=>
   [file,'sha256-'+createHash('sha256').update(value).digest('base64')])));
  write('sw.js',"const version='genie-composer-"+digest(worker+files)+"';\nconst files="+files+";\n"+worker)
 }
}
write('index.html',html);
console.log(mode,'shared editor',digest(core),Buffer.byteLength(html),'bytes')
