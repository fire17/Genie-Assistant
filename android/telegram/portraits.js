// Only Telegram's 160px profile image. The access hash and location stay
// with the SDK and are never accepted from a display request.
const jpeg=b=>b instanceof Uint8Array&&b.length>4&&b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217;
function smallPhoto(peer){
 if(!peer||peer.isRestricted||peer.isDeleted||peer.isMin||peer.hasContentProtection)return;
 const photo=peer.photo,small=photo?.small,loc=small?.location;
 if(loc?._!=='inputPeerPhotoFileLocation'||loc.big!==false||loc.peer!==peer.inputPeer)return;
 const rev=String(loc.photoId);
 if(!/^-?[1-9]\d{0,19}$/.test(rev))return;
 return {small,rev,photo}
}
export function describePortrait(peer){
 try{
  const data=smallPhoto(peer);
  if(!data)return;
  const portrait={rev:data.rev};
  try{
   const b=data.photo.thumb;
   if(jpeg(b)&&b.length<=8192)portrait.preview='data:image/jpeg;base64,'+btoa(String.fromCharCode(...b))
  }catch{}
  return portrait
 }catch{}
}
export async function downloadPortrait(client,peer,q,current){
 const valid=()=>current()&&!q.signal?.aborted;
 if(!valid())return {error:'cancelled'};
 try{
  if(!/^[1-9]\d*$/.test(String(q.account))||q.jid!=='tg.'+q.account+'.'+peer.id)return {error:'scope'};
  const data=smallPhoto(peer);
  if(!data||q.rev!==data.rev)return {error:'unavailable'};
  const bytes=await client.downloadAsBuffer(data.small,{abortSignal:q.signal,limit:65536,partSize:64,stallTimeout:12000});
  if(!valid())return {error:'cancelled'};
  if(!jpeg(bytes)||bytes.length>65536||smallPhoto(peer)?.rev!==q.rev)return {error:'unavailable'};
  return {blob:new Blob([bytes],{type:'image/jpeg'})}
 }catch{return {error:valid()?'unavailable':'cancelled'}}
}
