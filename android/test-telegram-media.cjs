// Offline Telegram files, Voice and download boundaries. The browser uses
// generated tones through MediaRecorder, never a microphone or a real peer.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright-core');

async function test(){
 const {describeMedia,downloadMedia,sendAttachment}=await import('./telegram/media.js');
 const {opusNote}=await import('./telegram/voice.js');
 const peer={_:'inputPeerUser',userId:27},id=19;
 const photo={type:'photo',raw:{id:190,accessHash:'hidden'},fileSize:4,
  width:770,height:1180,getThumbnail:()=>({location:Uint8Array.of(255,216,255,217)})};
 const msg={id,chat:{id:peer.userId},text:'test photo',media:photo,groupedId:50};
 const p=describeMedia(msg);
 assert.deepEqual(describeMedia(msg,true),{kind:'photo'});
 assert.deepEqual([p.kind,p.width,p.height,p.album,p.token,p.caption,p.size],['photo',770,1180,'50','190','test photo',4]);
 assert.match(p.preview,/^data:image\/jpeg;base64,/);
 assert(!JSON.stringify(p).includes('hidden'));
 const type=(type,extra={})=>describeMedia({...msg,media:{...photo,type,...extra}});
 assert.equal(type('voice',{duration:7,waveform:[0,1,3,31]}).fileAudio,false);
 assert.equal(type('audio').fileAudio,true);
 for(const kind of ['voice','audio']){
  const recording={...msg,media:{...photo,type:kind,duration:10.2,get waveform(){throw Error('must not resolve')}}};
  assert.deepEqual(describeMedia(recording,true),{kind:'audio',fileAudio:kind==='audio',seconds:11});
  assert.equal(describeMedia({...recording,isContentProtected:true},true),undefined);
 }
 assert.equal(type('video',{isAnimation:true}).gif,true);
 assert.equal(type('video',{isLegacyGif:true}).kind,'photo');
 assert.equal(type('video',{isLegacyGif:true}).mime,'image/gif');
 assert.equal(type('sticker',{sourceType:'animated'}).animated,true);
 assert.equal(type('document',{fileName:'a/\u202etxt.pdf'}).filename,'atxt.pdf');
 assert.equal(type('video',{hasSpoiler:true}).preview,undefined);
 assert.equal(type('video',{hasSpoiler:true}).spoiler,true);
 assert.equal(type('photo',{ttlSeconds:90}),undefined);
 assert.equal(describeMedia({...msg,isContentProtected:true}),undefined);
 assert.equal(describeMedia({...msg,ttlPeriod:1,date:new Date(0)}),undefined);
 assert.equal(describeMedia({get media(){throw Error('unsupported')}}),undefined);

 let live=true,latest=msg,bytes=Uint8Array.of(1,2,3,4),uploaded,sent,reads=0,transfers=0;
 const current=()=>live,progress=[];
 const client={
  async getMessages(target,key){reads++;assert.equal(target,peer);assert.equal(key,id);return [latest]},
  downloadAsStream(media,opt){
   transfers++;assert(media===photo||media===latest.media.thumbnails[0]);
   opt.progressCallback(bytes.length,bytes.length);
   return new ReadableStream({start(c){c.enqueue(bytes);c.close()}})
  },
  async uploadFile(params){
   uploaded=params;params.progressCallback(params.file.size,params.file.size);
   return {inputFile:{},mime:params.fileMime,size:params.file.size}
  },
  async sendMedia(target,media,opts){
   assert.equal(target,peer);sent={media,opts};return {id:67}
  }
 };
 const request={id:String(id),token:p.token,onProgress:n=>progress.push(n)};
 const get=async params=>downloadMedia(client,peer,peer.userId,{...request,...params},current);
 assert.equal((await get({id:-2})).error,'scope');
 assert.equal(reads,0);
 assert.equal((await get({token:'13'})).error,'unavailable');
 latest={...msg,id:id+1};assert.equal((await get()).error,'unavailable');
 latest={...msg,chat:{id:-103}};
 assert.equal((await get({peerId:-103})).error,'unavailable');
 assert.equal((await get({thumbnail:true})).error,'unavailable');
 latest={...msg,chat:null};assert.equal((await get()).error,'unavailable');
 latest=null;assert.equal((await get()).error,'unavailable');
 latest={...msg,isContentProtected:true};assert.equal((await get()).error,'unavailable');
 assert.equal(transfers,0);
 latest=msg;
 const download=await get();
 assert.equal(download.blob.type,'image/jpeg');
 assert.deepEqual(new Uint8Array(await download.blob.arrayBuffer()),bytes);
 assert.deepEqual(progress,[4]);
 bytes=Uint8Array.of(1);
 assert.equal((await get()).error,'unavailable');
 latest={...msg,media:{...photo,type:'sticker',thumbnails:[{raw:{_:'photoSize'},fileSize:1,width:120}]}};
 assert.equal((await get({thumbnail:true})).blob.type,'image/webp');
 latest=msg;
 assert.equal((await get({onProgress:()=>{live=false}})).error,'cancelled');
 live=true;
 const payload={kind:'photo',blob:new Blob([bytes],{type:'image/jpeg'}),text:'test',confirmed:true,
  filename:'test.jpg',onProgress:n=>progress.push(n),replyTo:'11'};
 const upload=params=>sendAttachment(client,peer,{...payload,...params},current);
 for(const opts of [{confirmed:false},{confirmed:'true'},{once:true},{blob:'remote'},{blob:new Blob()},{kind:'other'}])
  assert.equal((await upload(opts)).error,'scope');
 assert.equal(uploaded,undefined);
 assert.equal((await upload({onProgress:()=>{live=false}})).error,'cancelled');
 assert.equal(sent,undefined);
 live=true;
 assert.deepEqual(await upload(),{id:'67',sent:true});
 assert.equal(uploaded.fileMime,'image/jpeg');
 assert.equal(uploaded.requireExtension,true);
 assert.equal(sent.media.type,'photo');
 assert.deepEqual([sent.opts.replyTo,sent.opts.caption],[11,'test']);
 await upload({kind:'file',filename:'test.txt',mime:'text/plain'});
 assert.equal(sent.media.type,'document');
 assert.equal(sent.media.file.mime,'text/plain');
 await upload({kind:'video',mime:'video/mp4',width:1080,height:1920,seconds:4});
 assert.deepEqual([sent.media.type,sent.media.width,sent.media.height,sent.media.duration],['video',1080,1920,4]);
 await upload({kind:'sticker',mime:'image/webp'});
 assert.equal(sent.media.type,'sticker');
 await upload({kind:'audio',mime:'audio/mpeg',fileAudio:true});
 assert.equal(sent.media.type,'audio');
 assert.equal((await upload({kind:'audio',fileAudio:false})).error,'format');

 // Encode known Opus packets across cuts inside an EBML header and payload.
 const head=Buffer.from('4f707573486561640101380180bb0000000000','hex');
 const packet=Buffer.from([248,255,254]); // 20 ms Opus silence
 const block=Buffer.from([0xa3,0x87,0x81,0,0,0x80,...packet]);
 const input=Buffer.concat([Buffer.from('1a45dfa38018538067ff8686415f4f50555363a293','hex'),head,
  ...Array(127).fill(block)]);
 const blob=new Blob([input],{type:'audio/webm'});
 const split={slice:blob.slice.bind(blob),stream:()=>new ReadableStream({start(c){
  for(let i=0;i<input.length;i+=7)c.enqueue(input.subarray(i,i+7));c.close()
 }})};
 const ogg=await opusNote(split,current);
 const stream=Buffer.from(await ogg.arrayBuffer());
 let seq=0,at=0,packets=0;
 while(at<stream.length){
  assert.equal(stream.toString('ascii',at,at+4),'OggS');
  assert.equal(stream.readUInt32LE(at+18),seq);
  const count=stream[at+26],sizes=stream.subarray(at+27,at+27+count);
  let body=at+27+count;
  for(const n of sizes){
   const bytes=stream.subarray(body,body+n);
   if(!seq)assert.deepEqual(bytes,head);
   else if(seq>1){assert.deepEqual(bytes,packet);packets++}
   body+=n
  }
  assert.equal(stream.readBigUInt64LE(at+6),BigInt(packets*960));
  assert.equal(stream[at+5],seq===0?2:body===stream.length?4:0);
  at=body;seq++
 }
 assert.equal(packets,127);
 assert.deepEqual(Buffer.from(await (await opusNote(ogg,current)).arrayBuffer()),stream);
 const wf=type('voice',{waveform:[0,31]}).waveform;
 assert.equal(atob(wf).length,64);
 await upload({kind:'audio',blob,seconds:3,waveform:wf});
 assert.equal(uploaded.fileMime,'audio/ogg');
 assert.deepEqual(Buffer.from(await uploaded.file.arrayBuffer()),stream);
 assert.equal(sent.media.type,'voice');
 assert.deepEqual([sent.media.waveform[0],sent.media.waveform.at(-1)],[0,31]);
 assert.equal((await upload({kind:'audio',blob:blob.slice(0,-1)})).error,'format');

 // Confirm Chromium's actual WebM recording plays after remux.
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
 try{
  const p=await browser.newPage();
  const source=fs.readFileSync(__dirname+'/telegram/voice.js','utf8');
  const duration=await p.evaluate(async source=>{
   const {opusNote}=await import(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
   const context=new AudioContext(),dest=context.createMediaStreamDestination(),tone=context.createOscillator();
   tone.connect(dest);tone.start();
   const rec=new MediaRecorder(dest.stream,{mimeType:'audio/webm;codecs=opus'}),pieces=[];
   const stopped=new Promise(done=>{rec.onstop=done});
   rec.ondataavailable=e=>pieces.push(e.data);
   rec.start(80);await new Promise(r=>setTimeout(r,500));rec.stop();await stopped;tone.stop();
   const converted=await opusNote(new Blob(pieces),()=>true);
   const decoded=await context.decodeAudioData(await converted.arrayBuffer());await context.close();
   return decoded.duration
  },source);
  assert(duration>0)
 }finally{await browser.close()}
 console.log('Telegram media, upload/reply metadata, cancellation, protected files, Opus packet identity and Chromium playback passed')
}
test().catch(e=>{console.error(e);process.exitCode=1});
