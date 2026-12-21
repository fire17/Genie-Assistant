// Two isolated app documents. Only the native bridges are synthetic here.
// FriendNativeTest exercises actual Iroh and SQL. Never contact a real number.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const url='https://appassets.androidplatform.net/index.html';
const identity=jid=>createHash('sha256').update('genie.chat.v1|'+jid).digest('hex');
const make=(n,name)=>({
 self:n+'@s.whatsapp.net',lid:n+'@lid',key:String(n).at(-1).repeat(64),name,wa:[],text:[],grants:new Set(),
 rev:1,attempts:[],requests:[],files:new Map(),staged:new Map(),mediaAttempts:[]
});
const a=make(15550100001,'Alpha'),b=make(15550100002,'Beta');
const sides=[a,b],errors=[];
let index=0;
const append=(side,text)=>side.wa.unshift({id:String(++index),kind:'text',at:Date.now(),text,mine:false});
const receive=(side,q)=>{
 const other=side.other;
 if(/^(upload|openAudio|openVisual|document|createPoll|votePoll|send(Sticker|MadeSticker|Contact|Place))/.test(q.op))assert.fail('Direct media leaked to WhatsApp: '+q.op);
 if(q.op==='addressBook')return {contacts:[{name:'Delta',jid:'15550100003@s.whatsapp.net'}],self:side.self};
 if(q.op==='stickers')return {items:[{id:'synthetic',jid:side.jid}]};
 if(q.op==='preview'&&q.id==='synthetic')return {bytes:side.sticker,mime:'image/webp',source:'sticker'};
 if(q.op==='state')return {linked:true,phase:'online',rev:side.rev,account:identity(side.self),accountLid:identity(side.lid)};
 if(q.op==='list')return {chats:[{jid:side.jid,name:other.name,...side.wa[0]},{jid:'123456789@g.us',group:true,name:'Group'}]};
 if(q.op==='thread')return {messages:q.jid===side.jid?side.wa:[]};
 if(q.op==='friendSignals'){
  assert.equal(q.jid,side.jid);assert.equal(q.revision,identity(side.self));
  return {messages:side.wa.filter(p=>!p.mine)}
 }
 if(q.op==='send'){
  assert.equal(q.jid,side.jid);
  if(side.cancel)return {error:'cancelled'};
  const msg={at:Date.now(),kind:'text',text:q.text,id:String(++index)};
  side.wa.unshift({...msg,mine:true});other.wa.unshift({...msg,mine:false});side.rev++;other.rev++;
  return {...msg,cached:true}
 }
 return {}
};
// Separate device-local tokens. Simulate a lost receipt *after* the peer has
// received the file, so retrying with a new ID would duplicate the attachment.
function transfer(s,q){
 const {op,peer,id,account,...media}=q;
 if(op==='mediaPlay'){
  const message=s.text.find(m=>m.media?.token===q.token);
  assert(message?.media.once);
  if(message.mine||message.media.played)return {error:'played'};
  assert(s.sealed?.token===q.token&&!s.playbackToken);
  const token=s.playbackToken=identity(s.self+'|play|'+message.id);
  s.files.set(token,s.sealed.file);s.sealed=null;
  message.media.played=true;
  return {ok:true,token}
 }
 if(op==='mediaEnd'){
  assert.equal(q.token,s.playbackToken);
  assert(s.files.delete(q.token));
  return {ok:true}
 }
 assert.match(id,/^[a-f0-9]{32}$/);
 if(op==='mediaCancel'){s.staged.delete(id);return {ok:true}}
 if(op==='mediaStart'){
  assert.match(media.kind,/^(photo|video|audio|file|sticker)$/);
  assert(!media.flag);
  if(media.once)assert(media.kind==='audio'&&!media.fileAudio);
  assert(media.size>0&&media.mime&&media.filename);
  s.staged.set(id,{media,parts:[],offset:0});
  return {ok:true}
 }
 const part=s.staged.get(id);assert(part);
 if(op==='mediaPart'){
  assert.equal(part.offset,q.offset);
  const bytes=Buffer.from(q.bytes,'base64');
  assert.equal(bytes.toString('base64'),q.bytes);
  assert(bytes.length>0&&bytes.length<=192*1024);
  part.parts.push(bytes);part.offset+=bytes.length;
  return {ok:true,offset:part.offset}
 }
 assert.equal(op,'mediaSend');
 const bytes=Buffer.concat(part.parts),meta=part.media;
 assert.equal(bytes.length,meta.size);
 s.staged.delete(id);s.mediaAttempts.push(id);
 if(!s.other.grants.has(s.key))return {error:'offline'};
 for(const side of [s.other,s]){
  if(side===s&&s.loseMediaAck)return {error:'offline'};
  if(side.text.some(m=>m.id===id))continue;
  const token=identity(side.self+'|'+id),file={bytes,mime:meta.mime};
  const media={...meta,token};
  // A one-listen message's thread token may request a playback session.
  // It must never work directly as a resource URL on either device.
  if(!meta.once)side.files.set(token,file);
  else if(side===s)media.played=true;
  else side.sealed={token,file};
  side.text.push({id,mine:side===s,at:Date.now(),text:meta.caption||meta.filename,media})
 }
 return {ok:true}
}
function direct(s,q){
 s.requests.push(q.op);
 assert.equal(q.account,identity(s.self));
 const d=s.other;
 if(q.op==='start'){s.grants=new Set(q.peers.filter(k=>s.grants.has(k)));return {key:s.key}}
 if(q.op==='list'){
  const {text,mine,at=0,media}=s.text.at(-1)||{};
  return {peers:[...s.grants].map(peer=>({peer,unread:0,at,text,mine,kind:media?.kind,seconds:media?.seconds,fileAudio:media?.fileAudio,once:media?.once}))}
 }
 if(q.op==='stop')return {ok:true};
 assert.equal(q.peer,d.key);
 if(q.op==='allow')s.grants.add(q.peer);
 else if(q.op==='revoke')s.grants.delete(q.peer);
 else if(!s.grants.has(q.peer))return {error:'denied'};
 else if(q.op==='thread')return {messages:s.text};
 else if(q.op.startsWith('media'))return transfer(s,q);
 else if(q.op==='send'){
  s.attempts.push(q.id);assert.match(q.id,/^[a-f0-9]{32}$/);
  if(!d.grants.has(s.key))return {error:'offline'};
  const msg={id:q.id,text:q.text,at:Date.now()};
  if(!d.text.some(m=>m.id===q.id))d.text.push({...msg,mine:false});
  if(s.loseAck)return {error:'offline'};
  s.text.push({...msg,mine:true})
 }
 return {ok:true}
}
const fixture=file=>path.join(__dirname,'../src/chat',file);
const poster=fs.readFileSync(fixture('media/poster.jpg'));
function serve(r,s,html){
 const req=r.request();
 if(req.url()===url)return r.fulfill({contentType:'text/html',body:html});
 const match=req.url().match(/^https:\/\/appassets\.androidplatform\.net\/genie-direct\/([a-f0-9]{64})(\/preview)?$/);
 if(!match)return r.abort();
 const file=s.grants.has(s.other.key)&&s.files.get(match[1]);
 if(!file){errors.push('Invalid local Direct media URL');return r.abort()}
 const preview=match[2]&&file.mime==='video/mp4';
 const body=preview?poster:file.bytes;
 const range=req.headers().range?.match(/^bytes=(\d+)-(\d*)/);
 const start=Number(range?.[1]||0),end=Math.min(Number(range?.[2]||body.length-1),body.length-1);
 const headers={'accept-ranges':'bytes','cache-control':'no-store'};
 if(range)headers['content-range']='bytes '+start+'-'+end+'/'+body.length;
 return r.fulfill({body:body.subarray(start,end+1),status:range?206:200,contentType:preview?'image/jpeg':file.mime,headers})
}
async function launch(browser,html,s){
 const p=s.page=await browser.newPage({viewport:{width:s===a?360:320,height:780},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(7100);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>serve(r,s,html));
 for(const [name,fn] of Object.entries({fakeWA:receive,fakePeer:direct}))
  await p.exposeFunction(name,q=>{try{return fn(s,q)}catch(e){errors.push(e.message);return {error:'invalid'}}});
 await p.addInitScript(()=>{
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
   const ctx=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
   tone.connect(out);tone.start();await ctx.resume();return out.stream
  }});
  window.saved=[];window.opened=[];window.played=[];window.mediaResponses=0;
  document.addEventListener('playing',e=>{if(e.target.matches('audio'))played.push(e.target.src)},true);
  window.GenieHost={
   chatReady(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},story(){},storyEnabled:()=>false,
   friendRequest:(id,raw)=>{
    const request=JSON.parse(raw);
    fakePeer(request).then(r=>{
     if(request.op==='mediaSend')window.mediaResponses++;
     if(request.op==='mediaPlay'&&r.ok){
      window.releasePlay=()=>friendReply(id,JSON.stringify(r));
      return
     }
     if(request.op==='mediaEnd'&&r.ok)window.endedToken=request.token;
     friendReply(id,JSON.stringify(r))
    })
   },
   friendOpen(id,token){opened.push(token);queueMicrotask(()=>friendReply(id,JSON.stringify({ok:true,opened:true})))},
   friendSave(id,token){saved.push(token);queueMicrotask(()=>friendReply(id,JSON.stringify({ok:true,saved:true})))}
  };
  window.GenieWhatsApp={request:(id,raw)=>fakeWA(JSON.parse(raw)).then(r=>waReply(id,JSON.stringify(r)))}
 });
 await p.goto(url);
 await p.locator('#chatRows .contact').first().waitFor();
 if(s===b)await p.evaluate(()=>document.querySelector('#stage').dir='ltr')
}
const room=s=>s.page.locator('#chatRows .contact').filter({hasText:s.other.name}).tap();
async function checkRoute(p){
 const route=p.locator('.roomHead .feedRoute');
 const measure=async ime=>{
  const {rect,head,overlaps,gaps,center,hit}=await route.evaluate((button,inset)=>{
   if(inset!=null)deviceInsets(innerWidth,innerHeight,32,24,inset);
   const box=s=>document.querySelector(s).getBoundingClientRect();
   const r=button.getBoundingClientRect(),h=box('.roomHead'),line=box('#stripe');
   const y=line.top+line.height/2,scale=innerWidth/390;
   const overlaps=['#who .face','#who','#waDial','#star','#roomMore','#leaveRoom'].filter(s=>{
    const b=box(s);
    return b.left<r.right&&b.right>r.left&&b.top<r.bottom-.5&&b.bottom>r.top+.5
   });
   return {rect:r.toJSON(),head:h.toJSON(),overlaps,center:y,
    gaps:[(y-box('#history').bottom)/scale,(box('#sendForm').top-y)/scale],
    hit:button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}
  },ime);
  assert(hit&&rect.left>=head.left&&rect.right<=head.right&&rect.top>=head.top&&rect.bottom<=head.bottom);
  assert.deepEqual(overlaps,[]);
  for(const gap of gaps)assert(Math.abs(gap-21)<1.5,'Magic Line gap '+gap);
  return {center,rect}
 };
 const start=await measure(304);
 const closed=await measure(0);
 assert.deepEqual(start.rect,closed.rect);
 assert(Math.abs(closed.center-start.center-280)<1);
 for(const id of ['genie','whatsapp']){
  await route.tap();
  await p.locator('.feedItem[data-route='+id+']').tap();
  assert.equal(await p.locator('#glass').getAttribute('data-feed-route'),id);
  const dial=p.locator('#waDial');
  assert(await dial.isVisible());
  assert.equal(await dial.isDisabled(),id==='genie');
  await p.locator('#roomMore').tap();
  assert.equal(await p.locator('#menu button:has(svg.star)').isDisabled(),id==='genie');
  await p.locator('#veil').tap({position:{x:4,y:4}});
  assert.equal((await measure()).center,closed.center);
 }
}
async function panel(p){
 await p.locator('#roomMore').tap();
 await p.locator('#menu button').filter({hasText:/Genie Direct|ג׳יני ישיר/}).tap()
}
async function routeTo(p,id){
 await p.locator('.feedRoute').tap();
 await p.locator('.feedItem[data-route='+id+']').tap();
 await p.locator('#glass[data-feed-route='+id+']').waitFor()
}
async function pick(p,kind){
 let key=p.locator('#camera');
 if(kind!=='camera'){
  await p.locator('#photo').tap();
  for(const action of ['gallery','camera','doc','audio','contact','place','poll','stickers'])
   assert(await p.locator('[data-attach='+action+']').isVisible(),'Missing attachment option: '+action);
  key=p.locator('[data-attach='+kind+']')
 }
 const [chooser]=await Promise.all([p.waitForEvent('filechooser'),key.tap()]);
 assert.equal(chooser.isMultiple(),kind==='gallery');
 if(kind==='camera')assert.equal(await chooser.element().getAttribute('capture'),'environment');
 return chooser
}
async function record(p,once=false){
 await p.locator('#record').tap();await p.locator('#sendNote:enabled').waitFor();
 const key=p.locator('#hearOnce');
 await key.waitFor();
 assert.equal(await key.getAttribute('aria-pressed'),'false');
 if(once){await key.tap();assert.equal(await key.getAttribute('aria-pressed'),'true')}
 const before=await p.evaluate(()=>mediaResponses);
 await p.waitForTimeout(450);await p.locator('#sendNote').tap();
 await p.waitForFunction(n=>mediaResponses===n+1,before);
 await p.locator('#waUpload').waitFor({state:'hidden'});
 assert.equal(await p.evaluate(()=>mediaResponses),before+1)
}
async function listenOnce(){
 const A=a.page,B=b.page,direct='#history [data-feed=genie] ';
 await record(A,true);
 assert(a.text.at(-1).media.once&&a.text.at(-1).media.played);
 assert(b.text.at(-1).media.once&&!b.text.at(-1).media.played);
 await A.locator(direct+'.waOncePlayed').waitFor();
 await B.evaluate(()=>friendChanged());
 const play=B.locator(direct+'button.waOncePlay');
 await play.waitFor();
 assert(!b.requests.includes('mediaPlay'));
 // Keep the native response pending across the second tap. It must not
 // start a new session, regardless of how fast the test machine is.
 await play.dblclick();
 await B.waitForFunction(()=>!!window.releasePlay);
 await B.evaluate(()=>releasePlay());
 await B.waitForFunction(()=>window.endedToken&&played.includes(location.origin+'/genie-direct/'+endedToken));
 assert.equal(await B.evaluate(()=>endedToken),b.playbackToken);
 assert(!b.files.has(b.playbackToken));
 await B.evaluate(()=>friendChanged());
 await B.locator(direct+'.waOncePlayed').waitFor();
 await B.locator('#leaveRoom').tap();await room(b);
 await B.locator(direct+'.waOncePlayed').waitFor();
 assert.equal(await play.count(),0);
 assert.equal(await A.locator(direct+'button.waOncePlay').count(),0);
 assert.deepEqual(b.requests.filter(op=>op==='mediaPlay'||op==='mediaEnd'),['mediaPlay','mediaEnd']);
 assert(!a.requests.includes('mediaPlay'))
}
async function voteOnPoll(){
 const A=a.page,B=b.page,{id,text}=b.text.at(-1);
 assert.match(text,/^📊 When\?\n1\. Morning\n2\. Evening\n.+ · Genie$/);
 const selector='#history [data-feed=genie] .waPoll[data-direct-poll="'+id+'"]';
 const choice=(p,i)=>p.locator(selector+' .pollChoice').nth(i);
 const check=async(p,counts,voters)=>{
  await p.waitForFunction(([selector,counts,voters])=>{
   const poll=document.querySelector(selector);
   return poll&&Array.from(poll.querySelectorAll('.pollChoice b'),el=>el.textContent).join(',')===counts&&
    poll.querySelector('.pollTally').textContent.endsWith(String(voters))
  },[selector,counts,voters]);
  assert.equal(await p.locator('#history [data-feed=genie] .waPoll').count(),1)
 };
 const vote=async(p,counts,voters)=>{
  const peer=p===A?B:A;
  await p.locator(selector+' .pollSubmit').tap();
  await check(p,counts,voters);
  await peer.evaluate(()=>friendChanged());
  await check(peer,counts,voters)
 };
 await B.evaluate(()=>friendChanged());
 await check(A,'0,0',0);await check(B,'0,0',0);
 const rowCount=await B.locator('#history [data-feed=genie]').count();
 // Even from a WhatsApp-pinned composer, a Direct poll stays on Direct.
 await routeTo(B,'whatsapp');
 const original=await A.locator(selector).elementHandle();
 await choice(A,1).tap();
 await choice(B,0).tap();await vote(B,'1,0',1);
 assert(await original.evaluate(node=>node.isConnected));
 assert.equal(await choice(A,1).getAttribute('aria-pressed'),'true');
 await vote(A,'1,1',2);
 await choice(B,1).tap();await vote(B,'1,2',2);
 await choice(B,0).tap();await choice(B,1).tap();await vote(B,'0,1',1);
 assert.equal(await B.locator('#glass').getAttribute('data-feed-route'),'whatsapp');
 assert.equal(await B.locator('#history [data-feed=genie]').count(),rowCount);
 assert.equal(b.text.filter(m=>m.text?.endsWith('Genie · '+id)).length,4)
}
async function shareExtras(){
 const A=a.page,B=b.page;
 const tray=A.locator('#waUpload');
 const select=async kind=>{
  await A.locator('#photo').tap();
  // The attachment sheet enters from below the viewport. Confirm the
  // selected tile at its final bounds before sending a real touch there.
  const tile=tray.locator('[data-attach='+kind+']');
  await tile.waitFor();
  await tray.locator('.gaSheet').evaluate(pane=>Promise.all(pane.getAnimations().map(a=>a.finished)).then(()=>{}));
  await tile.tap()
 };
 a.sticker=await A.evaluate(()=>{
  const c=document.createElement('canvas');
  c.height=c.width=96;c.getContext('2d').fillRect(12,12,72,72);
  return c.toDataURL('image/webp').split(',')[1]
 });
 await select('stickers');await A.locator('.waStickerTile .waReady').tap();
 await A.locator('#emojis').waitFor({state:'hidden'});
 await B.evaluate(()=>friendChanged());
 await B.waitForFunction(()=>document.querySelector('[data-feed=genie] .waSticker img')?.naturalWidth===96);
 assert.equal(b.text.at(-1).media.kind,'sticker');
 await select('contact');
 // The address book and the sheet entrance finish independently. Tap the
 // visible Send contact action once and check the transmitted card.
 const contact=tray.locator('button.waShareRow').filter({hasText:'Delta'});
 await contact.waitFor();
 await tray.locator('.waShareContacts').evaluate(pane=>Promise.all(pane.getAnimations().map(a=>a.finished)).then(()=>{}));
 assert.match(await contact.getAttribute('aria-label'),/Delta/);
 const beforeCard=b.text.length;
 await contact.tap();await tray.waitFor({state:'hidden'});
 assert.equal(b.text.length,beforeCard+1);
 assert.equal(b.text.at(-1).text,'Delta\n+15550100003');
 await select('place');await tray.locator('input[name=lat]').fill('1.25, 2.75');
 await tray.locator('.selPrimary').tap();await tray.waitFor({state:'hidden'});
 assert.equal(b.text.at(-1).text,'https://maps.google.com/?q=1.25,2.75');
 await B.evaluate(()=>friendChanged());
 const cards=B.locator('#history [data-feed=genie] .waShared');
 await cards.filter({hasText:'Delta'}).locator('.waCardAction').waitFor();
 await cards.filter({hasText:'1.25000, 2.75000'}).locator('.waCardAction').waitFor();
 assert.equal(await cards.count(),2);
 await select('poll');
 const fields=A.locator('.pollInput');
 await fields.nth(0).fill('When?');await fields.nth(1).fill('Morning');await fields.nth(2).fill('Evening');
 await A.locator('#chatInfo .pollSubmit').tap();await A.locator('#chatInfo').waitFor({state:'hidden'});
 await voteOnPoll()
}
async function mediaScenario(){
 const A=a.page,B=b.page,photo=fixture('photos/sun.jpg'),movie=fixture('media/opal.mp4');
 const tray=A.locator('#waUpload'),send=tray.locator('.selPrimary:enabled');
 const direct='#history [data-feed=genie] ';
 const submit=async(s,kind,more=false)=>{
  const p=s.page;
  await p.locator('#waUpload .selPrimary:enabled').tap();
  if(more)await p.locator('#waUpload .waFrame[data-state=sent]').waitFor();
  else await p.locator('#waUpload').waitFor({state:'hidden'});
  return received(s,kind)
 };
 const received=async(s,kind)=>{
  const d=s.other,own=s.text.at(-1),incoming=d.text.at(-1);
  assert.equal(own.media?.kind,kind);assert.equal(own.id,incoming.id);
  assert.notEqual(own.media.token,incoming.media.token);
  assert.equal(d.text.filter(m=>m.id===own.id).length,1);
  const file=d.files.get(incoming.media.token);
  assert(file.bytes.equals(s.files.get(own.media.token).bytes));
  await d.page.evaluate(()=>friendChanged());
  return {...incoming.media,bytes:file.bytes}
 };
 await A.locator('#glass[data-feed-route=genie] #record').waitFor();
 for(const button of ['#record','#camera','#photo']){
  assert(await A.locator(button).evaluate(el=>{
   const r=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }),button+' not tappable')
 }
 // The Android picker can return after a route change. Discard that choice.
 const pending=await pick(A,'camera');
 await routeTo(A,'whatsapp');await pending.setFiles(photo);
 assert(await tray.isHidden());await routeTo(A,'genie');
 await (await pick(A,'camera')).setFiles(photo);
 await tray.locator('img').waitFor();await tray.locator('.selClose').tap();
 assert(!a.requests.includes('mediaStart'));
 await (await pick(A,'gallery')).setFiles([photo,movie]);
 const caption='צילום • photo';
 await tray.locator('textarea').fill(caption);
 a.loseMediaAck=true;await send.tap();
 await tray.locator('.waFileStatus').filter({hasText:'לא התקבל אישור מסירה'}).waitFor();
 a.loseMediaAck=false;
 // Switching frames recreates the compressed image, but its delivery ID
 // and caption must survive to prevent duplicates at the receiving phone.
 const frames=tray.locator('.waFrame');
 await frames.nth(1).tap();await send.waitFor();
 await frames.nth(0).tap();await send.waitFor();
 assert.equal(await tray.locator('textarea').inputValue(),caption);
 const image=await submit(a,'photo',true);
 assert.equal(a.mediaAttempts.length,2);assert.equal(a.mediaAttempts[0],a.mediaAttempts[1]);
 assert(a.requests.includes('mediaCancel'));
 assert.equal(image.caption,caption);assert(image.width>image.height);
 for(const p of [A,B])await p.locator(direct+'.bubble').filter({hasText:caption}).locator('.waPreview.waReady').waitFor();
 await B.locator(direct+'.waPreview').tap();
 await B.waitForFunction(()=>document.querySelector('#picture img')?.naturalWidth>100);
 await B.locator('#closePicture').tap();
 assert.equal(await tray.locator('textarea').inputValue(),'');
 const video=await submit(a,'video');
 assert(video.width&&video.height&&video.seconds&&video.bytes.equals(fs.readFileSync(movie)));
 const clip=B.locator(direct+'.waPreview.waReady').nth(1);
 await clip.waitFor();
 assert.equal(await clip.locator('.waThumb').getAttribute('src'),'/genie-direct/'+video.token+'/preview');
 await clip.tap();
 await B.waitForFunction(()=>document.querySelector('#picture video')?.duration>0);
 await B.locator('#closePicture').tap();
 // B is still sending over WhatsApp while receiving Genie media.
 assert.equal(await B.locator('#glass').getAttribute('data-feed-route'),'whatsapp');
 await routeTo(B,'genie');
 const doc={name:'test.txt',mimeType:'text/plain',buffer:Buffer.alloc(400000,65)};
 await (await pick(B,'doc')).setFiles(doc);
 const file=await submit(b,'file');
 assert.equal(file.filename,doc.name);assert(file.bytes.equals(doc.buffer));
 assert(b.requests.filter(op=>op==='mediaPart').length>=3);
 await A.locator(direct+'.waDocHead').tap();
 await A.waitForFunction(token=>opened.includes(token),file.token);
 assert.equal(await A.evaluate(()=>saved.length),0);
 await A.locator(direct+'.waDocSave').tap();
 await A.waitForFunction(token=>saved.includes(token),file.token);
 await record(A);
 const voice=await received(a,'audio');
 assert(voice.seconds>0&&!voice.fileAudio);
 const player=B.locator(direct+'.waVoiceNote .waPlayer');
 await player.locator('.waPlayedMic').waitFor();
 assert.equal(await player.locator('.waListenTime').textContent(),'0:'+String(voice.seconds).padStart(2,'0'));
 assert.equal(await player.locator('.stamp').count(),1);
 await player.locator('.waDownload').tap();
 await B.waitForFunction(token=>played.includes(location.origin+'/genie-direct/'+token),voice.token);
 await B.locator('#leaveRoom').tap();
 const preview=B.locator('#chatRows .contact').filter({hasText:a.name}).locator('.summary');
 await preview.locator('.voicePreview').waitFor();
 assert.equal(await preview.locator('small').innerText(),'Voice message (0:'+String(voice.seconds).padStart(2,'0')+')');
 await room(b);await player.locator('.waPlayedMic').waitFor();
 // A one-second silent PCM file should remain a music attachment, even
 // after recording and playing a voice note in the same conversation.
 const wav=Buffer.alloc(32044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
 wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
 wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(32000,40);
 await (await pick(A,'audio')).setFiles({name:'sample.wav',mimeType:'audio/wav',buffer:wav});
 const song=await submit(a,'audio');
 assert(song.fileAudio&&song.seconds===1&&song.bytes.equals(wav));
 await listenOnce();
 await shareExtras();
 for(const s of sides){
  assert.equal(s.wa.length,4);assert.equal(s.staged.size,0);
  assert.equal(s.text.filter(m=>m.media).length,7)
 }
}
const save=async(s,name)=>{
 if(!process.env.GENIE_UI_DIR)return;
 await s.page.screenshot({path:path.join(process.env.GENIE_UI_DIR,name+'.png')})
};
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'friends-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  a.other=b;b.other=a;a.jid=b.self;b.jid=a.lid;
  for(const s of sides){append(s,'WhatsApp history');await launch(browser,html,s)}
  const A=a.page,B=b.page;
  assert.deepEqual(a.requests,[],'no endpoint for a contact without a grant');
  await A.locator('#chatRows .contact').filter({hasText:'Group'}).tap();
  await A.locator('#roomMore').tap();assert.doesNotMatch(await A.locator('#menu').innerText(),/Genie Direct|ג׳יני ישיר/);
  await A.evaluate(()=>deviceBack());await A.locator('#leaveRoom').tap();
  await room(a);
  await A.locator('#draft').fill('unsent');
  await panel(A);await A.locator('.friendPrimary').waitFor();await save(a,'invite');
  a.cancel=true;await A.locator('.friendPrimary').tap();
  await A.waitForFunction(()=>!document.querySelector('.friendPrimary').disabled);
  assert.equal(a.wa.length,1);assert(!a.grants.size);
  a.cancel=false;await A.locator('.friendPrimary').tap();
  await A.locator('.friendQuiet').waitFor();
  await A.locator('.friendPrimary').tap();assert.equal(await A.locator('#draft').inputValue(),'unsent');
  assert.match(b.wa[0].text,/^✦ Genie Chat · Invite\nGCF1\.I\./);
  const valid=b.wa[0].text,original=a.wa[0].id;
  // A changed binding must not produce an Accept action or a grant.
  b.wa[0].text=valid.slice(0,-45)+(valid.at(-45)==='x'?'y':'x')+valid.slice(-44);
  await room(b);await B.locator('.friendCard').first().tap();
  await B.getByText('Invite via WhatsApp',{exact:true}).waitFor();
  assert.equal(b.grants.size,0);
  // Simulate simultaneous invitations. Both devices have an outstanding
  // offer before the original arrives intact. Neither gets a check yet.
  await B.locator('.friendPrimary').tap();
  await B.getByText('Invitation sent',{exact:true}).waitFor();
  await B.locator('#chatInfo .infoBar button').tap();b.wa[1].text=valid;b.rev++;
  assert.equal(await A.locator('#history .friendCheck').count(),0);
  assert.equal(await B.locator('#history .friendCheck').count(),0);
  await B.locator('#who strong').tap();
  await B.locator('.infoItem').filter({hasText:'Genie Direct'}).tap();
  await B.getByText('Accept via WhatsApp',{exact:true}).waitFor();await save(b,'accept');
  await B.locator('.friendPrimary').tap();
  await B.locator('.friendRoutes').waitFor();await save(b,'connected');
  await B.locator('#chatInfo .infoBar button').tap();
  await A.locator('.feedRoute').waitFor();assert.match(await A.locator('.feedRoute').innerText(),/WhatsApp/);
  assert(a.grants.has(b.key)&&b.grants.has(a.key));
  for(const p of [A,B]){
   await p.locator('#history .friendCheck').waitFor();
   const card=p.locator('#history .friendCard');
   assert.equal(await card.count(),1);
   assert.equal(await card.evaluate(k=>k.closest('.post').dataset.waId),original);
   assert.match(await card.innerText(),p===A?/מחוברים בג׳יני/:/Connected on Genie/);
   assert.equal(await p.locator('#history .post:visible').count(),2)
   await checkRoute(p)
  }
  assert.equal(await A.locator('#draft').inputValue(),'unsent');
  await A.locator('#draft').fill('');
  await A.locator('#history .friendCard').tap();await A.locator('.friendChoice[data-route=genie]').tap();
  await A.locator('#chatInfo .infoBar button').tap();
  await A.reload();await room(a);await A.locator('.feedRoute').filter({hasText:'Genie'}).waitFor();
  await A.locator('#history .friendCheck').waitFor();
  assert.equal(await A.locator('#history .friendCard').count(),1);
  assert.doesNotMatch(await A.locator('#history').innerText(),/GCF1/);
  a.loseAck=true;
  await A.locator('#draft').fill('לילה טוב 🌙');await A.locator('#send').tap();
  await A.locator('#notice').waitFor();
  assert.equal(await A.locator('#draft').inputValue(),'לילה טוב 🌙');
  a.loseAck=false;
  await A.locator('#send').tap();
  await A.locator('#history [data-feed=genie]').waitFor();
  await A.locator('#history [data-feed=genie] .stamp .waReceipt[data-status="3"]').waitFor();
  assert.equal(a.attempts.length,2);assert.equal(a.attempts[0],a.attempts[1]);
  assert.equal(b.text.length,1);assert.equal(a.wa.length,4);
  await B.evaluate(()=>friendChanged());await B.getByText('לילה טוב 🌙',{exact:true}).waitFor();
  assert.match(await B.locator('#history').innerText(),/WhatsApp history/);
  await save(a,'thread');await save(b,'thread-en');
  // Old grants carry only a peer key. An invite from a different device
  // beside the original must remain an independent, unchecked card.
  await A.evaluate(path=>{
   const records=JSON.parse(localStorage.getItem(path));
   delete records[0][1].approved;
   localStorage.setItem(path,JSON.stringify(records))
  },'genie.friends.v1.'+identity(a.self));
  const otherDevice=a.wa[1];
  otherDevice.text=otherDevice.text.slice(0,-112)+Buffer.alloc(84,3).toString('base64url');
  await A.reload();await room(a);
  await A.locator('#history .friendCheck').waitFor();
  assert.equal(await A.locator('#history .friendCard').count(),2);
  assert.equal(await A.locator('#history .friendCheck').evaluate(k=>k.closest('.post').dataset.waId),original);
  assert.equal(await A.locator('#history .post:visible .friendCard').count(),2);
  await B.locator('#leaveRoom').tap();
  await B.getByText('לילה טוב 🌙',{exact:true}).first().waitFor();
  assert.equal(await B.locator('#chatRows .contact').count(),2);
  assert.equal(await B.locator('#chatRows .meta [data-source=genie]').count(),1);
  await room(b);await mediaScenario();
  await panel(B);await B.locator('.friendQuiet').tap();
  await B.locator('.friendDanger').tap();await B.locator('#chatInfo').waitFor({state:'hidden'});
  assert(!b.grants.size);await B.reload();await B.evaluate(()=>document.querySelector('#stage').dir='ltr');
  await room(b);
  assert.equal(await B.locator('#history .friendCheck').count(),0);
  assert.equal(await B.locator('#history [data-feed=genie]').count(),0);
  await panel(B);
  await B.getByText('Invite via WhatsApp',{exact:true}).waitFor();
  assert(!b.grants.size);assert.equal(b.wa.length,4);assert.deepEqual(errors,[]);
  console.log('Genie Direct · private invite, PN ↔ LID approval, cancel, changed invite, crossed invitations on one card, pin, reload, lost receipt retry, route isolation, camera, mixed album, photo, video, open/save file, voice playback, audio file, listen once, sticker, contact, place, interactive poll, one timeline and disconnect passed')
 }catch(err){
  console.error(errors);
  for(const s of sides)if(s.page){
   await save(s,'error-'+s.name);
   console.error(s.name,await s.page.evaluate(()=>document.querySelector('#glass')?.innerText.slice(-400)))
  }
  throw err
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
