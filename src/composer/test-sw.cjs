// Offline simulation of the generated worker with an old editor still open.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createHash}=require('node:crypto');
const read=file=>fs.readFileSync(path.join(__dirname,'../../docs/composer',file));
const scope='https://example.invalid/composer/',events={},old='genie-composer-old',other='unrelated';
let active=false,broken=true,network,version;
const cached=new Map([[old,new Map()],[other,new Map()]]);
const self={registration:{scope},addEventListener:(type,fn)=>events[type]=fn,skipWaiting(){active=true}};
const caches={
 keys:async()=>[...cached.keys()],delete:async key=>cached.delete(key),
 open:async key=>({async addAll(requests){
  version=key;
  const entries=new Map();
  for(const r of requests){
   assert(r.url.startsWith(scope));assert.equal(r.cache,'reload');assert.equal(r.redirect,'error');
   const file=r.url.slice(scope.length)||'index.html',bytes=read(file);
   assert.equal(r.integrity,'sha256-'+createHash('sha256').update(bytes).digest('base64'));
   entries.set(r.url,bytes.toString())
  }
  assert.equal(entries.size,5);
  if(broken)throw Error('incomplete');
  cached.set(key,entries)
 }}),
 match:async(url,{cacheName})=>new Response(cached.get(cacheName).get(url))
};
vm.runInNewContext(read('sw.js').toString(),{self,caches,URL,Request,AbortController,setTimeout,clearTimeout,
 fetch:(...args)=>network(...args)});
function run(type,url=scope,mode='navigate',method='GET'){
 let result;
 events[type]({request:{url,method,mode},respondWith:p=>result=p,waitUntil:p=>result=p});
 return result
}
(async()=>{
 await assert.rejects(run('install'),/incomplete/);
 assert(!active&&cached.has(old));
 broken=false;await run('install');assert(active);
 await run('activate');assert(!cached.has(old)&&cached.has(other)&&cached.has(version));
 let requests=0;
 const newer='<meta name="genie-editor" content="next"></html>';
 network=(url,init)=>{
  requests++;assert.equal(url,scope);assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');
  return new Response(newer,{headers:{'Content-Type':'text/html; charset=UTF-8'}})
 };
 assert.equal(await (await run('fetch',scope+'?ignore=1')).text(),newer);
 await run('fetch',scope+'192.png','no-cors');
 assert.equal(requests,1);
 assert.equal(run('fetch',scope+'other'),undefined);
 assert.equal(run('fetch','https://example.invalid/other/'),undefined);
 assert.equal(run('fetch',scope,'navigate','POST'),undefined);
 for(network of [()=>Promise.reject(Error('offline')),()=>new Response('outage',{status:503}),
  ()=>new Response('<html>captive portal</html>',{headers:{'Content-Type':'text/html'}})]){
  assert.equal(await (await run('fetch',scope+'index.html?launch')).text(),read('index.html').toString())
 }
 console.log('PASS Composer atomic upgrade, fresh navigation, offline fallback and scope isolation')
})().catch(e=>{console.error(e);process.exitCode=1});
