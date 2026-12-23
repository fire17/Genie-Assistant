// Offline browser integration. Real packaged client, WASM and QR renderer.
// Substitute a small scripted Telegram client before any network calls.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-telegram-'));
async function run(){
 const file=path.join(tmp,'real.js');
 execFileSync('bash',['android/telegram/build.sh',file],{env:{...process.env,GENIE_TELEGRAM_API_ID:'',GENIE_TELEGRAM_API_HASH:''}});
 const html=require('../src/chat/build.cjs')().replace('})();\n</script>',()=>fs.readFileSync('android/app/telegram.js','utf8')+'\n})();\n</script>');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:393,height:823},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(5500);
  const errors=[],external=[];
  let legacy=false;
  p.on('pageerror',e=>errors.push(e.message));p.on('websocket',()=>external.push('ws'));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.host!=='appassets.androidplatform.net'){external.push(u.host);return r.abort()}
   if(u.pathname==='/index.html')return r.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/real.js')return r.fulfill({contentType:'application/javascript',path:file});
   if(u.pathname==='/telegram.js')return r.fulfill({contentType:'application/javascript',body:legacy?
    `export const create=()=>({...window.client(),onRawUpdate:undefined,onHistoryRead:undefined});
     export const feed=client=>async(op,q)=>op==='thread'?
       {messages:await client.getHistory({userId:42},{limit:41,offset:{id:Number(q.before||0)}})}:{enabled:true}`:
    "export {feed,draw,app,feedCapabilities} from '/real.js'; export const create=()=>window.client()"});
   return r.abort()
  });
  await p.addInitScript(()=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true}}));
   window.GenieWhatsApp={request(id,json){
    const op=JSON.parse(json).op;
    queueMicrotask(()=>window.waReply(id,JSON.stringify(op==='state'?{linked:true,phase:'online',rev:1,account:'a'.repeat(64)}:{chats:[]})))
   }};
   window.sent=0;window.destroyedClients=0;window.approved=true;
   window.GenieTelegram={
    protect(x){window.protectedPage=x},paired(){return !!window.saved},approveSend(){return window.approved},
    save(record){window.saved=record;return true},load(){return window.saved},clear(){delete window.saved;return true}
   };
   window.reads=[];window.replies=[];window.reactions=[];window.pages=[];window.draftWrites=[];
   const me={id:41,raw:{}},lastMessage={date:new Date(),isOutgoing:false,text:'Synthetic message',id:41};
   const dialog={get raw(){return {draft:window.tgDraft}},peer:{type:'user',id:42,username:'demo',displayName:'Example',inputPeer:{userId:42}},lastMessage};
   const group={peer:{type:'chat',id:-102,chatType:'supergroup',displayName:'Team',isMember:true,inputPeer:{chatId:102}},lastMessage};
   const channel={peer:{...group.peer,id:-103,chatType:'channel',displayName:'News',inputPeer:{chatId:103}},lastMessage};
   const event=name=>({add(fn){window[name]=fn}});
   window.client=()=>({
    onEditMessage:event('edit'),onDeleteMessage:event('removePost'),onNewMessage:event('newPost'),onError:event('tgError'),
    onHistoryRead:event('historyRead'),onRawUpdate:event('rawUpdate'),
    async destroy(){window.destroyedClients++},async exportSession(){return 'offline'},async importSession(){},async logOut(){},
    async getMe(){return window.mismatch?{id:99}:me},async notifyLoggedIn(){window.restored=true},
    async sendCode(){return {phoneCodeHash:'test',type:'app'}},
    async signIn({phoneCode}){throw {text:phoneCode==='1'?'PHONE_CODE_INVALID':'SESSION_PASSWORD_NEEDED'}},
    async checkPassword({password}){if(password==='wrong')throw {text:'PASSWORD_HASH_INVALID'};return me},
    async signInQr({onUrlUpdated,abortSignal}){
     onUrlUpdated('synthetic-qr');
     return new Promise((resolve,reject)=>{
      window.finishQr=()=>reject({text:'SESSION_PASSWORD_NEEDED'});
      abortSignal.addEventListener('abort',()=>reject(Error()))
     })
    },
    async *iterDialogs(){
     for(const fields of [{id:777000},{id:42777},{isBot:true},{isSelf:true},{isDeleted:true},{type:'group'},{isMin:true}])
      yield {...dialog,peer:{...dialog.peer,...fields}};
     yield {...dialog,peer:{...dialog.peer,id:109,get inputPeer(){throw Error('Incomplete peer')}}};
     yield {...dialog,isArchived:true};yield {...dialog,unreadCount:window.tall?1:0};
     if(window.includeGroups){
      for(const fields of [{isMember:false},{raw:{deactivated:true}},{isRestricted:true}])
       yield {...group,peer:{...group.peer,id:-105,...fields}};
      yield group;yield channel
     }
    },
    async getPeerDialogs(peer){
     if(window.moved)return [];
     if(peer.chatId===102)return [{...group,peer:{...group.peer,permissions:{canSendText:!window.restrict}}}];
     if(peer.chatId===103)return [channel];
     return [{...dialog,lastReadOutgoing:window.readThrough||0}]
    },
    async getHistory(peer,{limit,offset}){
     // mtcute serializes both offset fields even on the first page.
     if(peer.chatId)return [{...lastMessage,text:'Hello',sender:{displayName:'Alex'},
      entities:[{kind:'bold',offset:0,length:3}],replyToMessage:{origin:'same_chat',id:9},
      reactions:{reactions:[{emoji:'👍',count:2,order:0}]},editDate:new Date()}];
     if(peer.userId!==42||limit!==41||offset.date!==0)throw Error('Invalid history offset');
     window.pages.push(offset.id);
     const newest=window.newest||(window.fresh?42:41),rows=[];
     for(let id=(offset.id||newest+1)-1;id>0&&rows.length<limit;id--){
      if(id===window.deletedId)continue;
      const text=window.tall&&id===88?'Tall note\n'+'one line\n'.repeat(72):
       id===1&&window.olderEdit||id===newest&&(window.newest?'Latest '+id:window.fresh?'Arrived in Telegram':window.editText);
      rows.push({...lastMessage,id,isOutgoing:window.tall?id>88:id===newest-1,text:text||lastMessage.text})
     }
     return rows
    },
    async readHistory(peer,{maxId}){window.reads.push([peer.userId,maxId])},
    async getMessages(peer,id){return [{id,chat:{id:window.cross?999:peer.userId||-peer.chatId}}]},
    async sendReaction({chatId,message,emoji}){window.reactions.push([chatId.userId,message,emoji])},
    async saveDraft(peer,{message}){
     if(peer.userId!==42)throw Error('unexpected destination');
     window.draftWrites.push(message);
     if(window.holdDraft)await new Promise(done=>window.releaseDraft=done);
     window.tgDraft=message?{_:'draftMessage',date:1710100000,message}:undefined
    },
    async sendText(peer,text,options){
     if(peer.userId===42&&text==='approved'&&options.disableWebPreview)window.sent++;
     if(options.replyTo)window.replies.push([peer.userId||-peer.chatId,options.replyTo]);
     return {id:99}
    }
   })
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  assert(await p.evaluate(async()=>{
   const lib=await import('/real.js'),client=await lib.create({apiId:1,apiHash:'0'.repeat(32)});
   // Exercise the actual bundled SDK's history parameters and TL wrappers.
   // Stub the transport before any network request.
   const peer={_:'peerUser',userId:52},user={_:'user',id:52,firstName:'Fixture',phone:'15550100052',accessHash:{low:2,high:0}};
   const latest={_:'message',peerId:peer,id:71,date:1710100000,message:'Fixture text',
    entities:[{_:'messageEntitySpoiler',offset:0,length:7}]};
   const result={users:[user],chats:[],messages:[latest],dialogs:[{_:'dialog',peer,topMessage:71,readOutboxMaxId:64}]};
   const draftCalls=[];
   client._client.call=async q=>{
    if(q._==='messages.saveDraft'){draftCalls.push([q.peer.userId,q.message,q.noWebpage]);return true}
    if(q._==='messages.getDialogs')return {...result,_:'messages.dialogs',dialogs:q.offsetId?[]:result.dialogs};
    if(q._==='messages.getPeerDialogs')return {...result,_:'messages.peerDialogs'};
    if(q._==='messages.getHistory'&&q.offsetId===0&&q.offsetDate===0)return {...result,_:'messages.messages'};
    throw Error('Unexpected Telegram request or missing offset')
   };
   const request=lib.feed(client,41,()=>true,'Attachment');
   const {chats}=await request('list'),{messages}=await request('thread',{jid:chats[0].jid});
   const target={jid:chats[0].jid,address:'#52',account:'41',text:'Plain',expected:'',current:()=>true};
   const saved=await request('draft',target);
   const original=result.dialogs[0].draft={_:'draftMessage',date:1710100000,message:'New remote version'};
   const conflict=await request('draft',target);
   original.entities=[{_:'messageEntitySpoiler',offset:0,length:5}];
   const protectedSlot=await request('draft',{...target,expected:original.message});
   const invalid=await request('draft',{...target,account:'42'});
   await client.destroy();
   return saved.saved&&conflict.error==='draft_changed'&&protectedSlot.error==='draft_changed'&&invalid.error==='scope'&&
    JSON.stringify(draftCalls)==='[[52,"Plain",true]]'&&chats[0].identityPhone==='+15550100052'&&chats[0].address==='#52'&&
    chats[0].text==='••••'&&!chats[0].entities&&messages[0].text==='Fixture text'&&messages[0].entities[0].type==='spoiler'&&
    !lib.app&&['getHistory','signIn','sendCode','signInQr','checkPassword','destroy','logOut',
    'readHistory','sendReaction','getMessages'].every(k=>typeof client[k]==='function')
  }));
  // Never infer a number from a user's display name, handle, ID or a
  // group's profile. A changed phone must invalidate a stale destination.
  assert.deepEqual(await p.evaluate(async()=>{
   const {feed}=await import('/real.js'),date=new Date();
   const person=(id,phone)=>({type:'user',id,inputPeer:{userId:id},raw:{phone},
    displayName:'+15550100052',username:'15550100052'});
   const dialog=peer=>({peer,lastMessage:{id:1,date,text:'Example'}});
   const first=person(1,'+15550100052');
   const client={
    async *iterDialogs(){
     yield dialog(first);
     yield dialog(person(2));
     yield dialog(person(3,'0123456789'));
     yield dialog(person(4,'1555 0100052'));
     yield dialog(person(5,'123'));
     yield dialog({...person(6),raw:{get phone(){throw Error('unavailable')}}});
     yield dialog({type:'chat',id:-7,isMember:true,chatType:'group',inputPeer:{chatId:7},raw:{phone:'15550100052'}})
    },
    async getPeerDialogs(){return [dialog(first)]},
    async sendText(){throw Error('must not send to a changed destination')}
   };
   const request=feed(client,41,()=>true,'Attachment');
   const {chats}=await request('list');
   delete first.raw.phone;
   const {jid,address}=chats[0];
   const {error}=await request('send',{jid,address,text:'Example',confirmed:true});
   const refreshed=await request('list');
   return [chats.length,chats.map(c=>c.identityPhone).filter(Boolean),error,!!refreshed.chats[0].identityPhone]
  }),[7,['+15550100052'],'destination_changed',false]);
  // The dialog list is enough to label a voice note before opening a room.
  // No attachment handles, media bytes or URLs belong in its preview.
  assert.deepEqual(await p.evaluate(async()=>{
   const {feed}=await import('/real.js'),date=new Date(),client={async *iterDialogs(){
    for(const [i,type] of ['voice','audio'].entries()){
     yield {peer:{type:'user',id:i+1,inputPeer:{userId:i+1}},lastMessage:{id:1,date,
      text:'a'.repeat(270),entities:[{kind:'italic',offset:243,length:22}],
      media:{type,duration:10,raw:{id:107},fileName:'hidden.ogg',waveform:[1,2]}}}
    }
   }};
   const {chats}=await feed(client,41,()=>true,'Attachment')('list');
   return chats.map(c=>[c.kind,c.seconds,c.fileAudio,c.entities[0],c.text.length,!!(c.media||c.token||c.waveform||c.filename)])
  }),[false,true].map(file=>['audio',10,file,{type:'italic',offset:243,length:7},250,false]));
  assert.deepEqual(await p.evaluate(async()=>{
   const {feed}=await import('/real.js');
   const message={id:8,date:new Date(),text:'Sample'};
   const d={peer:{type:'user',id:42,inputPeer:{userId:42}},lastMessage:message};
   let protectedPeer=false,extra={};
   const request=feed({
    async *iterDialogs(){yield d},
    async getPeerDialogs(){return [{...d,peer:{...d.peer,hasContentProtection:protectedPeer}}]},
    async getHistory(){return [{...message,...extra}]}
   },7,()=>true,'Attachment');
   const [{jid}]=(await request('list')).chats;
   const allowed=async details=>{extra=details;return (await request('thread',{jid})).cacheable};
   const results=[await allowed({}),await allowed({ttlPeriod:10}),await allowed({isContentProtected:true}),
    await allowed({raw:{media:{ttlSeconds:30}}})];
   protectedPeer=true;
   return [...results,await allowed({})]
  }),[true,false,false,false,false],'Protect disappearing messages and recheck the live chat policy');
  // An inbox refresh can reorder the open dialog while its history loads.
  // Preserve valid messages around unsupported wrappers and expire stale work.
  assert.deepEqual(await p.evaluate(async()=>{
   const {feed}=await import('/real.js');
   const date=new Date(),broken={id:7,date,get text(){throw Error('unsupported')}};
   const dialog=id=>({peer:{type:'user',id,inputPeer:{userId:id}},lastMessage:broken});
   let dialogs=Array.from({length:42},(_,i)=>dialog(i+1));
   let histories=0,reads=0,block,started,release;
   const client={
    async *iterDialogs({offsetPeer}){
     for(const d of dialogs.slice(dialogs.findIndex(d=>d.peer.id===offsetPeer?.userId)+1))yield d
    },
    async getPeerDialogs(peer){return dialogs.filter(d=>d.peer.id===peer.userId)},
    async getHistory(){
     histories++;
     if(block){started();await block}
     return [{id:9,date,text:'newest'},null,{id:8,date,text:{}},broken,
      {get date(){throw Error('invalid date')},raw:{date:1710000000,id:6,out:true}},{id:5,date,text:'oldest'}]
    },
    async readHistory(){reads++}
   };
   const request=feed(client,7,()=>true,'Attachment');
   const first=await request('list'),last=await request('list',{before:first.before});
   const jid=first.chats.at(-1).jid;
   dialogs.unshift(dialog(43));
   const refresh=await request('list',{keepJid:jid});
   const [a,b]=await Promise.all([request('thread',{jid}),request('thread',{jid})]);
   await Promise.all([request('read',{jid,maxId:'9'}),request('read',{jid,maxId:'9'})]);
   const shared=histories;
   const overlap=await request('thread',{jid:last.chats.at(-1).jid});
   const rest=await request('list',{before:refresh.before});
   const entered=new Promise(resolve=>{started=resolve});
   block=new Promise(resolve=>{release=resolve});
   const stale=request('thread',{jid});
   await entered;
   dialogs=[];await request('list');release();
   return [first.chats.length,last.chats.length,refresh.chats.at(-1).jid,refresh.chats.at(-1).text,
    a.messages.map(m=>m.text),b.messages[1].mine,shared,reads,overlap.messages.length,
    rest.chats.map(c=>c.jid),(await stale).error,(await request('thread',{jid})).error]
  }),[40,2,'tg.7.40','Attachment',['oldest','Attachment','Attachment','Attachment','newest'],true,
      1,1,5,['tg.7.41','tg.7.42'],'cancelled','scope']);
  await p.evaluate(()=>waChat.start());
  const panel=p.locator('.tgPanel'),primary=()=>panel.locator('.friendPrimary').tap(),input=panel.locator('input');
  async function open(){
   await p.evaluate(()=>chatFeeds.sources());
   await p.locator('.feedItem[data-provider=telegram]').tap();
   await panel.waitFor()
  }
  async function setup(){
   await open();await input.first().fill('1');await input.last().fill('0'.repeat(32));await primary();
   assert(await p.evaluate(()=>protectedPage));
   assert(!/Telethon|uv run/.test(await panel.textContent()))
  }
  await setup();
  await panel.locator('.friendQuiet').first().tap();
  await panel.locator('canvas').waitFor();
  assert(await panel.locator('canvas').evaluate(c=>c.width>100));
  await panel.locator('.friendQuiet').tap();
  assert.equal(await p.evaluate(()=>destroyedClients),1);
  await input.fill('+15550100001');await primary();
  for(const value of ['1','2','wrong','correct']){
   await input.fill(value);await primary();
   if(value==='1'||value==='wrong')await panel.locator('.tgErr').waitFor()
  }
  await panel.waitFor({state:'detached'});
  await p.locator('#chatRows .contact').filter({hasText:'Synthetic message'}).waitFor();
  assert.deepEqual(await p.evaluate(()=>[protectedPage,Object.keys(JSON.parse(saved)).sort()]),[false,['account','apiHash','apiId','session']]);
  assert(!await p.evaluate(()=>/offline|correct|Synthetic message|15550100001/.test(JSON.stringify([sessionStorage,localStorage]))));
  assert.deepEqual(await p.evaluate(async()=>{
   const {request}=genieProviders.telegram;
   const {chats}=await request('list');
   const q={jid:chats[0].jid,address:chats[0].address,text:'approved',confirmed:true};
   const r=await request('thread',q);
   const older=await request('thread',{...q,before:r.before});
   for(const delta of [{jid:'other'},{confirmed:false},{address:'other'}])await request('send',{...q,...delta});
   window.moved=true;await request('send',q);window.moved=false;
   window.approved=false;await request('send',q);window.approved=true;
   const before=sent;
   await request('send',q);
   return [chats.length,r.messages[0].text,r.messages.length,r.before,r.messages.at(-1).id,older.messages.map(m=>m.id),before,sent]
  }),[1,'Synthetic message',40,'2','41',['1'],0,1]);
  assert.deepEqual(await p.evaluate(async()=>{
   const {request}=genieProviders.telegram;
   const q={jid:'tg.41.42',address:'@demo #42',text:'approved',confirmed:true,replyTo:'39'};
   for(const maxId of ['42','41','41','39'])await request('read',{jid:q.jid,maxId});
   const action={jid:q.jid,confirmed:true,id:'40',emoji:'👍'};
   window.approved=false;await request('react',action);window.approved=true;
   window.cross=true;await request('send',q);await request('react',action);window.cross=false;
   await request('react',{...action,emoji:'paid'});
   await request('react',action);await request('react',{...action,emoji:''});
   await request('send',q);
   const status=async()=>(await request('thread',q)).messages.at(-2).receipt.status;
   const before=await status();window.readThrough=40;
   return [(await request('state')).telegramMedia,reads,replies,reactions,before,await status()]
  }),[true,[[42,41]],[[42,39]],[[42,40,'👍'],[42,40,[]]],2,4]);
  await p.locator('#chatRows .contact').filter({hasText:'Synthetic message'}).tap();
  await p.locator('#history [data-feed=telegram] .caption').first().waitFor();
  const posts=p.locator('#history [data-feed=telegram]');
  assert.equal(await posts.count(),40);
  // Import a remote draft. A slow first write cannot overwrite a new edit,
  // even if Telegram refreshes the open room during the first request.
  const field=p.locator('#draft');
  await p.evaluate(()=>{
   window.tgDraft={_:'draftMessage',date:1710100000,message:'Remote draft'};
   rawUpdate({update:{_:'updateDraftMessage'}})
  });
  await p.waitForFunction(()=>document.querySelector('#draft').value==='Remote draft');
  await p.evaluate(()=>window.holdDraft=true);
  await field.fill('First edit');await p.waitForFunction(()=>!!window.releaseDraft);
  await field.fill('Revised draft');
  await p.evaluate(()=>chatFeeds.changed('telegram'));
  assert.equal(await field.inputValue(),'Revised draft');
  await p.evaluate(()=>{window.holdDraft=false;releaseDraft()});
  await p.waitForFunction(()=>tgDraft?.message==='Revised draft');
  await field.fill('');
  await p.waitForFunction(()=>!window.tgDraft);
  assert.deepEqual(await p.evaluate(()=>draftWrites),['First edit','Revised draft','']);
  assert(!await p.evaluate(()=>/Remote draft|Revised draft/.test(JSON.stringify([sessionStorage,localStorage]))));
  // Returning to normal mode and refreshing must not upload an incognito edit.
  await p.evaluate(()=>geniePrivacy.controls()[0].click());
  await field.fill('Private edit');
  await p.evaluate(()=>{geniePrivacy.controls()[0].click();return chatFeeds.changed('telegram')});
  await p.waitForTimeout(750);
  assert.deepEqual(await p.evaluate(()=>draftWrites),['First edit','Revised draft','']);
  assert.equal(await field.inputValue(),'Private edit');
  await field.fill('');
  await p.locator('#history .feedEarlier').tap();
  await p.waitForFunction(()=>document.querySelectorAll('#history [data-feed=telegram]').length===41);
  await p.evaluate(()=>{window.editText='Edited in Telegram';window.edit()});
  await posts.filter({hasText:'Edited in Telegram'}).first().waitFor();
  assert.equal(await posts.filter({hasText:'Edited in Telegram'}).count(),1);
  await p.evaluate(()=>{window.fresh=true;window.newPost();window.historyRead();window.rawUpdate({update:{_:'updateMessageReactions'}})});
  await posts.filter({hasText:'Arrived in Telegram'}).first().waitFor();
  assert.equal(await posts.filter({hasText:'Arrived in Telegram'}).count(),1);
  assert.equal(await posts.count(),42);
  // Mutations outside this room do not bypass the overlap optimization.
  await p.evaluate(()=>{window.pages=[];window.olderEdit='Older edit';window.edit({chat:{id:43},id:1})});
  await p.waitForFunction(()=>pages.length>0);
  assert.deepEqual(await p.evaluate(()=>pages),[0]);
  await p.evaluate(()=>window.edit({chat:{id:42},id:1}));
  await posts.filter({hasText:'Older edit'}).first().waitFor({state:'attached'});
  await p.evaluate(()=>{window.deletedId=2;window.removePost({channelId:null,messageIds:[2]})});
  await p.waitForFunction(()=>document.querySelectorAll('#history [data-feed=telegram]').length===41);
  assert.equal(await posts.evaluateAll(rows=>rows.some(r=>r.chatPost.key==='2')),false);
  await p.evaluate(()=>{window.olderEdit='Edited while away';document.dispatchEvent(new Event('visibilitychange'))});
  await posts.filter({hasText:'Edited while away'}).first().waitFor({state:'attached'});
  for(const id of [64,87]){
   await p.locator('#history').evaluate(el=>{el.scrollTop=el.scrollHeight});
   await p.evaluate(id=>{window.newest=id;window.newPost()},id);
   await posts.filter({hasText:'Latest '+id}).first().waitFor({state:'attached'})
  }
  assert.equal(await posts.count(),80);
  // The only unread row is taller than the screen and off-screen above
  // outgoing messages. An open overlay must also block its read receipt.
  await p.evaluate(()=>{window.tall=true;window.newest=127;window.newPost()});
  const tall=posts.filter({hasText:'Tall note'}).first();
  await tall.waitFor({state:'attached'});
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  assert.equal(await tall.evaluate(el=>el.getBoundingClientRect().bottom<document.querySelector('#history').getBoundingClientRect().top),true);
  assert.deepEqual(await p.evaluate(()=>reads),[[42,41]]);
  await p.evaluate(()=>chatFeeds.choose());
  await tall.evaluate(el=>el.scrollIntoView({block:'center'}));
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  assert.deepEqual(await p.evaluate(()=>reads),[[42,41]]);
  await p.evaluate(()=>document.querySelector('#chatInfo').back());
  await p.waitForFunction(()=>reads.length===2);
  assert.deepEqual(await p.evaluate(()=>reads),[[42,41],[42,88]]);
  await p.locator('#leaveRoom').tap();
  assert.deepEqual(await p.evaluate(async()=>{
   const {request}=genieProviders.telegram;
   window.includeGroups=true;
   const {chats}=await request('list');
   const [,group,channel]=chats;
   const msg=(await request('thread',group)).messages[0];
   const reply=({jid,address})=>request('send',{jid,address,confirmed:true,replyTo:'41',text:'approved'});
   await reply(channel);
   window.restrict=true;await reply(group);window.restrict=false;
   await reply(group);
   return [chats.length,group.canSend,channel.canSend,channel.broadcast,msg.sender,msg.replyTo,msg.entities,
    msg.reactions,msg.ownReaction,msg.edited,window.replies]
  }),[3,true,false,true,'Alex','9',[{type:'bold',offset:0,length:3}],[{emoji:'👍',count:2}],'👍',true,[[42,39],[-102,41]]]);
  await open();await panel.locator('.friendQuiet').tap();await primary();
  assert(!await p.evaluate(()=>GenieTelegram.paired()));
  await setup();await panel.locator('.friendQuiet').first().tap();
  await panel.locator('canvas').waitFor();await p.evaluate(()=>finishQr());
  await input.fill('correct');await primary();
  await panel.waitFor({state:'detached'});
  assert(await p.evaluate(()=>GenieTelegram.paired()));
  // Simulate the native vault surviving a process restart. A different
  // server-side account must never adopt the previous user's saved route.
  const saved=await p.evaluate(()=>window.saved);
  await p.reload();
  assert.deepEqual(await p.evaluate(async record=>{
   window.saved=record;
   const {request}=genieProviders.telegram;
   const state=await request('state');
   const {chats}=await request('list'),{messages}=await request('thread',{jid:chats[0].jid});
   return [state.enabled,state.account,window.restored,chats.length,messages.at(-1).text]
  },saved),[true,'41',true,1,'Synthetic message']);
  await p.reload();
  assert(await p.evaluate(async record=>{
   window.saved=record;window.mismatch=true;
   const state=await genieProviders.telegram.request('state');
   return !state.enabled&&!GenieTelegram.paired()&&!window.restored
  },saved));
  // A new HTML bundle can arrive before the APK is replaced.
  legacy=true;await p.reload();
  assert.deepEqual(await p.evaluate(async record=>{
   window.saved=record;
   const {request}=genieProviders.telegram;
   const jid='tg.41.42';
   return [(await request('thread',{jid})).messages[0].id,(await request('thread',{jid,before:'2'})).messages[0].id]
  },saved),[41,1]);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Telegram offline SDK, auth, QR, 2FA, dialog history, pagination, live updates, reads, replies, reactions, groups, scope and restore passed')
 }finally{await browser.close()}
}
run().finally(()=>fs.rmSync(tmp,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1});
