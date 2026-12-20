// Chromium records Opus packets in WebM. Mirror the WhatsApp remuxer in
// src/whatsapp/upload_voice.go, using a streaming Blob reader and Ogg sink.
// Only MediaRecorder's single-track, unlaced A_OPUS format is accepted.
const invalid=()=>{throw new TypeError('Invalid voice recording')};
const text=new TextDecoder();
const tags=new TextEncoder().encode('OpusTags\x05\0\0\0Genie\0\0\0\0');
const crcTable=Uint32Array.from({length:256},(_,i)=>{
 let v=i<<24;
 for(let n=0;n<8;n++)v=(v<<1)^(v<0?0x04c11db7:0);
 return v
});
function page(index,samples,flags,packets){
 let length=27,count=0;
 for(const p of packets){length+=p.length;count+=1+Math.floor(p.length/255)}
 const bytes=new Uint8Array(length+count),header=new DataView(bytes.buffer);
 bytes.set([79,103,103,83,0,flags]); // OggS, version, flags
 header.setUint32(6,samples,true);header.setUint32(10,Math.floor(samples/2**32),true);
 header.setUint32(14,1,true);header.setUint32(18,index,true);bytes[26]=count;
 let at=27,body=27+count;
 for(const p of packets){
  let n=p.length;
  while(n>=255){bytes[at++]=255;n-=255}
  bytes[at++]=n;bytes.set(p,body);body+=p.length
 }
 let crc=0;
 for(const b of bytes)crc=(crc<<8)^crcTable[(crc>>>24)^b];
 header.setUint32(22,crc,true);
 return bytes
}
// Ogg Opus counts decoded samples at 48 kHz for every input rate.
function samples(packet){
 const toc=packet[0],mode=(toc>>3)&3;
 const size=toc&128?120<<mode:(toc&96)===96?480<<(mode&1):[480,960,1920,2880][mode];
 const n=size*([1,2,2,packet[1]&63][toc&3]);
 if(!n||n>5760)invalid();
 return n
}
function vint(bytes,offset,strip){
 if(offset>=bytes.length)return null;
 const n=Math.clz32(bytes[offset])-23;
 if(n>(strip?8:4))invalid();
 if(offset+n>bytes.length)return null;
 let value=bytes[offset]&(strip?255>>n:255);
 for(let j=1;j<n;j++)value=value*256+bytes[offset+j];
 return {value,end:offset+n}
}
const containers=new Set([0x18538067,0x1654ae6b,0xae,0x1f43b675,0xa0]);
async function* pages(blob,current){
 let rest,head,opus=false,first=true,skip=0,index=0,total=0,start=0,segments=0,packets=[];
 const reader=blob.stream().getReader();
 try{
  while(current()){
   const {value,done}=await reader.read();
   if(done)break;
   let bytes=value;
   if(rest){
    bytes=new Uint8Array(rest.length+value.length);bytes.set(rest);bytes.set(value,rest.length);rest=null
   }
   let at=0;
   while(at<bytes.length){
    if(skip){const n=Math.min(skip,bytes.length-at);at+=n;skip-=n;continue}
    const tag=vint(bytes,at,false),size=tag&&vint(bytes,tag.end,true);
    if(!size){rest=bytes.slice(at);break}
    const id=tag.value;
    if(first&&id!==0x1a45dfa3)invalid();
    first=false;
    if(containers.has(id)){at=size.end;continue}
    if(![0x86,0x63a2,0xa3,0xa1].includes(id)){at=size.end;skip=size.value;continue}
    // Protocol bound on one encoded packet, independent of note length.
    if(size.value>8192)invalid();
    if(size.end+size.value>bytes.length){rest=bytes.slice(at);break}
    at=size.end+size.value;
    const field=bytes.slice(size.end,at);
    if(id===0x86){
     if(opus||text.decode(field)!=='A_OPUS')invalid();
     opus=true
    }else if(id===0x63a2){
     if(head||field.length!==19||text.decode(field.subarray(0,8))!=='OpusHead'||field[8]!==1||
         ![1,2].includes(field[9])||field[18]!==0)invalid();
     head=field
    }else{
     const track=vint(field,0,true);
     if(!head||!opus||track?.value!==1||field.length<=track.end+3||field[track.end+2]&6)invalid();
     if(!index){yield page(index++,0,2,[head]);yield page(index++,0,0,[tags])}
     const packet=field.subarray(track.end+3),needed=Math.floor(packet.length/255)+1;
     if(total-start>=48000||segments+needed>255){
      yield page(index++,total,0,packets);
      if(!current())return;
      packets=[];segments=0;start=total
     }
     packets.push(packet);segments+=needed;total+=samples(packet)
    }
   }
  }
  if(!current())return;
  if(!packets.length||rest||skip)invalid();
  yield page(index,total,4,packets)
 }finally{await reader.cancel();reader.releaseLock()}
}
export async function opusNote(blob,current){
 const sig=new Uint8Array(await blob.slice(0,36).arrayBuffer());
 if(text.decode(sig.subarray(0,4))==='OggS'&&text.decode(sig.subarray(28,36))==='OpusHead')
  return blob.slice(0,blob.size,'audio/ogg');
 const data=pages(blob,current);
 const stream=new ReadableStream({
  async pull(s){const chunk=await data.next();if(chunk.done)s.close();else s.enqueue(chunk.value)},
  cancel(){return data.return()}
 });
 return new Response(stream,{headers:{'Content-Type':'audio/ogg'}}).blob()
}
