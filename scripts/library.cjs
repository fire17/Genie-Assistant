// Verify public-only paths, audio references and unique IDs without any network or local service.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const docs=path.resolve(__dirname,'../docs'),catalog=require('../src/chat/library.json');
const ids=new Set(),files=new Set(),audio=new Set();
const deviceFiles=['app.js','app.css','mic.js','irohman_web.js','irohman_web_bg.wasm','LICENSE.txt'].map(x=>'device/'+x).concat('iphone/irohman_web.js','iphone/view-mic.js','iphone/qr-only.mjs','iphone/telegram.js','iphone/wa-push-sw.js','iphone/google-auth.html','iphone/google-auth.js',...['NOTICE.txt','engine.wasm.gz','sqlite3.mjs','sqlite3.wasm','wasm_exec.js','worker.js'].map(name=>'iphone/wa/'+name));
deviceFiles.push(...['worker.mjs','session.mjs','runtime.mjs','pins.json'].map(name=>'iphone/codex/'+name));
const businessFiles=['index.html','cases.js','explorer.js','explorer.css','README.md','ACCEPTANCE.md','INDEPENDENCE.md'].map(x=>'business/'+x);
const previewFiles=['demo/index.html','app.webmanifest','sw.js','web-release.json','mesh/index.html','mesh/RESEARCH.md',...businessFiles,...['app.html','app.css','index.html','app.webmanifest','icon-180.png','icon-192.png','icon-512.png','genie-chat-v1.jpg','sw.js'].map(name=>'iphone/'+name)];
function check(file){
 if(!deviceFiles.includes(file)&&!previewFiles.includes(file)&&file!=='genie-peer.py')
 if(!/^composer\/(?:192\.png|512\.png|index\.html|app\.webmanifest|sw\.js)$/.test(file))assert.match(file,/^(?:library\/(?:audio\/)?)?[a-zA-Z0-9-]+\.(?:md|html|mp3|mp4|png|jpg|json|txt)$/);
 const stat=fs.lstatSync(path.join(docs,file));assert(stat.isFile()&&stat.size>0,file);
 files.add(file)
}
deviceFiles.push(...['index.html','chat.js','style.css','transport.js','media.js','remember.js','compose.js','local.txt'].map(name=>'agent/'+name));
deviceFiles.forEach(check);
previewFiles.forEach(check);
// An agent must be able to verify the exact helper published alongside its instructions.
const helperHash=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(docs,'genie-peer.py'))).digest('hex');
assert(fs.readFileSync(path.join(docs,'agent.txt'),'utf8').includes(helperHash+'  peer.tmp'),'Outdated agent bootstrap checksum');
for(const file of ['192.png','512.png','sw.js','app.webmanifest'])check('composer/'+file);
check('Heebo-LICENSE.txt');check('index.html');
for(const item of catalog){
 assert.match(item.id,/^[a-z0-9-]+$/);assert(!ids.has(item.id),item.id);ids.add(item.id);
 assert(['main','design','media','tests'].includes(item.category));
 check(item.path);
 (item.downloads||[]).forEach(check)
}
for(const name of files){
 if(!name.endsWith('.html')&&(!previewFiles.includes(name)||/\.(jpg|png)$/.test(name)))continue;
 const html=fs.readFileSync(path.join(docs,name),'utf8');
 // Public GitHub and Gmail API routes include /users/. Still reject home directories.
 assert(!/localhost|127\.0\.0\.1|(?<!https:\/\/api\.github\.com)\/Users\/|\/live-calls|new WebSocket|local-replay|local-ideas|[A-Za-z0-9_]+_API_KEY|BEGIN PRIVATE KEY/i.test(html.replaceAll('https://gmail.googleapis.com/gmail/v1/users/me/', '')),name);
 if(name==='demo/index.html'){
  assert(html.includes('id="more"')&&html.includes('id="library"'));
  for(const item of catalog)assert(html.includes('"id": "'+item.id+'"'),item.id)
 }
 const raw=html.match(/^const clips=(\{.*?\});$/m);
 if(!raw)continue;
 const clips=JSON.parse(raw[1]);
 const data=JSON.parse(html.match(/^const D=(\{.*\});$/m)[1]);
 const sound=k=>{const url=clips[k];assert(url,'Missing audio '+k+' in '+name);check('library/audio/'+url);audio.add(url)};
 for(const row of data.rows){
  for(const c of row.checks){sound('fixtures/'+c.fixture);if(c.d?.file)sound('runs/'+data.label+'/'+c.d.file)}
  for(const c of row.baseline||[])if(c.d?.file)sound('runs/'+data.ref.label+'/'+c.d.file)
 }
}
function walk(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const f=path.join(dir,entry.name),name=path.relative(docs,f);
  if(entry.isDirectory()){walk(f);continue}
  if(!['CNAME','.nojekyll'].includes(name))assert(files.has(name),'Unlisted file '+name)
 }
}
walk(docs);
console.log(ids.size+' library entries, '+audio.size+' synthetic clips, '+files.size+' files verified');
