// Only plain display values leave this module. Telegram input locations,
// access hashes and file references are resolved afresh on the user's tap.
import {opusNote} from './voice.js';

const types={photo:'photo',video:'video',sticker:'sticker',document:'file',voice:'audio',audio:'audio'};
const natural=n=>Number.isFinite(n)&&n>0?Math.ceil(n):0;
const clean=name=>String(name||'').replace(/[\p{Cc}\p{Cf}\\/]/gu,'').trim();
const mimeType=s=>{
 const type=String(s||'').split(';')[0].trim().toLowerCase();
 return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type)?type:'application/octet-stream'
};
function waveform(m){
 try{
  const wave=m.waveform;
  if(!wave?.length)return;
  const bytes=new Uint8Array(64);
  for(let i=0;i<64;i++){
   for(let j=Math.floor(i*wave.length/64);j<(i+1)*wave.length/64;j++)
    bytes[i]=Math.max(bytes[i],Math.round(wave[j]*100/31))
  }
  return btoa(String.fromCharCode(...bytes))
 }catch{} // Some Telegram voice messages have no envelope.
}
function preview(m){
 try{
  // mtcute reconstructs the embedded stripped JPEG locally. Never send
  // the path thumbnail (SVG) or fetch media just to enumerate history.
  const bytes=m.getThumbnail('i')?.location;
  if(bytes instanceof Uint8Array&&bytes.length<=8192&&bytes[0]===255&&bytes[1]===216)
   return 'data:image/jpeg;base64,'+btoa(String.fromCharCode(...bytes))
 }catch{}
}
export function describeMedia(message,summary=false){
 try{
  const m=message.media,legacyGif=m?.type==='video'&&m.isLegacyGif;
  const kind=legacyGif?'photo':m&&types[m.type],token=String(m?.raw?.id);
  if(!kind||!/^[-]?\d{1,20}$/.test(token)||message.isContentProtected||m.ttlSeconds||
     message.raw?.media?.ttlSeconds||message.ttlPeriod&&message.date.getTime()+message.ttlPeriod*1000<=Date.now())return;
  // Distinguish a recording from an audio file without resolving the file
  // reference, thumbnail or waveform while projecting the inbox.
  if(summary)return kind==='audio'?{kind,fileAudio:m.type==='audio',seconds:natural(m.duration)}:{kind};
  const mime=legacyGif?'image/gif':kind==='photo'?'image/jpeg':mimeType(m.mimeType);
  const result={kind,token,mime,size:natural(m.fileSize),filename:clean(m.fileName),
   caption:typeof message.text==='string'?message.text:'',width:natural(m.width),height:natural(m.height),seconds:natural(m.duration)};
  if(legacyGif)result.gif=true;
  else if(kind==='audio'){
   result.fileAudio=m.type==='audio';
   if(!result.fileAudio)result.waveform=waveform(m)
  }else if(kind==='sticker'){
   result.sourceType=m.sourceType;
   result.animated=m.sourceType==='animated'
  }else if(kind==='video'){
   result.gif=!!m.isAnimation;result.round=!!m.isRound
  }
  if(m.hasSpoiler)result.spoiler=true;
  else if(kind!=='audio')result.preview=preview(m);
  if(message.groupedId!=null)result.album=String(message.groupedId);
  return result
 }catch{} // An unsupported media subtype must not blank the thread.
}
function options(q,valid){
 return {abortSignal:q.signal,progressCallback:n=>{if(valid())q.onProgress?.(n)}}
}
export async function downloadMedia(client,peer,peerId,q,current){
 const valid=()=>current()&&!q.signal?.aborted;
 if(!valid())return {error:'cancelled'};
 const id=Number(q.id);
 if(!Number.isSafeInteger(peerId)||!peerId||!Number.isInteger(id)||id<=0||id>=2**31||typeof q.token!=='string')return {error:'scope'};
 const [message]=await client.getMessages(peer,id);
 if(!valid())return {error:'cancelled'};
 // Telegram message IDs need not be unique across dialogs. Compare the
 // marked peer ID supplied by the authorized dialog, never by the request.
 if(message?.id!==id||message.chat?.id!==peerId)return {error:'unavailable'};
 const meta=describeMedia(message);
 if(!meta||meta.token!==q.token)return {error:'unavailable'};
 const media=message.media;
 let target=media,mime=meta.kind==='file'?'application/octet-stream':meta.mime;
 if(q.thumbnail){
  if(meta.spoiler)return {error:'scope'};
  target=media.thumbnails?.filter(t=>['photoSize','photoSizeProgressive'].includes(t.raw?._))
   .sort((a,b)=>Math.abs(a.width-320)-Math.abs(b.width-320))[0];
  if(!target)return {error:'unavailable'};
  mime=meta.kind==='sticker'?'image/webp':'image/jpeg'
 }
 // The browser can spool the stream directly to a Blob instead of
 // retaining an array of every chunk and a second contiguous JS buffer.
 const stream=client.downloadAsStream(target,{...options(q,valid),highWaterMark:256*1024});
 const blob=await new Response(stream,{headers:{'Content-Type':mime}}).blob();
 if(!valid())return {error:'cancelled'};
 if(!blob.size||target.fileSize&&blob.size!==target.fileSize)return {error:'unavailable'};
 return {blob}
}
function voiceWave(value){
 if(typeof value!=='string'||value.length>88)return;
 try{
  const wave=atob(value);
  if(wave.length===64)return Array.from(wave,c=>Math.min(31,Math.round(c.charCodeAt(0)*31/100)))
 }catch{}
}
export async function sendAttachment(client,peer,q,current){
 const valid=()=>current()&&!q.signal?.aborted;
 if(!valid())return {error:'cancelled'};
 if(q.confirmed!==true||!(q.blob instanceof Blob)||!q.blob.size||q.once||q.flag||typeof q.text!=='string')return {error:'scope'};
 const type=q.kind==='file'?'document':q.kind==='audio'&&!q.fileAudio?'voice':q.kind;
 if(!['document','voice','audio','photo','video','sticker'].includes(type))return {error:'scope'};
 let file=q.blob,fileName=clean(q.filename||q.name||file.name),fileMime=mimeType(q.mime||file.type);
 const media={type};
 if(type==='voice'){
  try{file=await opusNote(file,valid)}catch{return {error:valid()?'format':'cancelled'}}
  if(!valid())return {error:'cancelled'};
  fileName='voice-note.ogg';fileMime='audio/ogg';media.waveform=voiceWave(q.waveform)
 }
 if(type==='sticker'&&fileMime!=='image/webp')return {error:'format'};
 if(type==='video'){
  media.width=natural(q.width);media.height=natural(q.height);
  media.isRound=!!q.round;media.isAnimated=!!q.gif
 }
 if(['voice','audio','video'].includes(type))media.duration=natural(q.seconds);
 // Upload the selected Blob only. Never accept a user-supplied URL, input
 // document or account-bound file ID. Check the session again before send.
 media.fileName=fileName||'attachment';
 media.file=await client.uploadFile({file:file.slice(0,file.size,fileMime),fileMime,fileName:media.fileName,
  requireExtension:type==='photo',...options(q,valid)});
 if(!valid())return {error:'cancelled'};
 const sent=await client.sendMedia(peer,media,{caption:q.text,abortSignal:q.signal,replyTo:q.replyTo?Number(q.replyTo):undefined});
 if(!valid())return {error:'cancelled'};
 return sent?.id?{sent:true,id:String(sent.id)}:{error:'send_unconfirmed'}
}
