// Reuse the artwork of the shared channel strip in the native app.
const fs=require('node:fs'),path=require('node:path');
const source=path.resolve(__dirname,'../../src/chat');
const target=process.argv[2];
if(!target || !fs.statSync(target).isDirectory())throw Error('Expected the resources directory');
for(const id of ['telegram','messenger','instagram']){
  const svg=fs.readFileSync(path.join(source,id+'.svg'),'utf8');
  if(!svg.includes('<svg')||/<script|<foreignObject|href=["'](?!#)/i.test(svg))throw Error('Review channel artwork: '+id);
  fs.writeFileSync(path.join(target,id+'.svg'),svg);
}
const wa=fs.readFileSync(path.join(source,'feeds.js'),'utf8').match(/lineArt\.feedWhatsApp='([a-zA-Z0-9., \-]+)'/);
if(!wa)throw Error('Review shared WhatsApp icon');
fs.writeFileSync(path.join(target,'whatsapp.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"><path fill="#88efd1" d="'+wa[1]+'"/></svg>');
