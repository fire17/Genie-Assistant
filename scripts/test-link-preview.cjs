// Check the published HTML as a link crawler would see it, without running JS.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const docs=path.resolve(__dirname,'../docs'),url='https://assistant.akeyo.io/';

function preview(file){
 const html=fs.readFileSync(path.join(docs,'iphone',file),'utf8');
 const end=html.indexOf('</head>');
 assert(end>0&&Buffer.byteLength(html.slice(0,end+7))<300000,'WhatsApp must see the full head in its first 300 KB');
 const head=html.split(/<\/head\s*>/i,1)[0].replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
 const tags=new Map();
 for(const [tag] of head.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)){
  const attrs={};
  for(const [,key,dq,sq,bare] of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)){
   attrs[key.toLowerCase()]=(dq??sq??bare).trim()
  }
  const key=attrs.property||attrs.name;
  if(key&&!tags.has(key))tags.set(key,attrs.content)
 }
 const fields=['og:url','og:title','og:description','og:image','og:image:alt','og:image:type','og:image:width','og:image:height','twitter:card'];
 for(const key of fields)assert(tags.get(key),file+' missing '+key);
 assert.equal(tags.get('og:url'),url);
 assert.equal(tags.get('twitter:card'),'summary_large_image');
 return Object.fromEntries(fields.map(key=>[key,tags.get(key)]))
}

function dimensions(bytes){
 if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))){
  assert.equal(bytes.toString('ascii',12,16),'IHDR');
  return ['image/png',bytes.readUInt32BE(16),bytes.readUInt32BE(20)]
 }
 assert.equal(bytes.readUInt16BE(0),0xffd8,'Expected a JPEG or PNG preview');
 // Walk JPEG segments up to the frame header, skipping EXIF and thumbnails.
 for(let pos=2;pos<bytes.length;){
  assert.equal(bytes[pos],0xff,'Invalid JPEG marker');
  while(bytes[pos]===0xff)pos++;
  const marker=bytes[pos++];
  if(marker===0xda||marker===0xd9)break;
  const size=bytes.readUInt16BE(pos);
  assert(size>=2&&pos+size<=bytes.length,'Invalid JPEG segment');
  if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){
   assert(size>=8,'Invalid JPEG frame');
   return ['image/jpeg',bytes.readUInt16BE(pos+5),bytes.readUInt16BE(pos+3)]
  }
  pos+=size
 }
 assert.fail('Missing JPEG frame')
}

const card=preview('index.html');
assert.deepEqual(preview('../index.html'),card,'Root share preview');
assert.deepEqual(preview('app.html'),card,'Both share links should produce the same preview');
const image=new URL(card['og:image']);
assert.equal(image.origin,new URL(url).origin);
assert(!image.username&&!image.password,'Preview must be public');
const file=path.resolve(docs,'.'+decodeURIComponent(image.pathname));
assert(file.startsWith(docs+path.sep));
const bytes=fs.readFileSync(file);
assert(bytes.length<600000,'WhatsApp preview should be below 600 KB');
const [type,width,height]=dimensions(bytes);
assert.deepEqual([width,height],[1200,630]);
assert.match(file,type==='image/png'?/\.png$/i:/\.jpe?g$/i);
assert.deepEqual([card['og:image:type'],card['og:image:width'],card['og:image:height']],[type,String(width),String(height)]);
console.log('Genie share previews match both pages and the packaged image');
