// A user-selected result grants one read in the same open phone conversation.
// Keep bridge tickets private and out of messages, drafts and local storage.
const workGrants=new WeakMap();
function workResultType(path){
 // Limit the return action to what both the agent and recipient tray support.
 const ext=/^out\/[^/]+\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
 const types={mp4:'video/mp4',jpg:'image/jpeg',jpeg:'image/jpeg',wav:'audio/wav',txt:'text/plain',csv:'text/csv'};
 return Object.hasOwn(types,ext)?types[ext]:''
}
async function returnWorkFile(link,target,file,current,onResult){
 const name=file.path.slice(4),mime=workResultType(file.path);
 if(!mime)throw Error('unsupported');
 const result=Object.freeze({...target,path:file.path,name,mime,size:file.bytes});
 workGrants.set(result,{link,target,offer:file.offer,current});
 let job;
 try{job=onResult(result)}finally{workGrants.delete(result)}
 await job
}
async function workFile(result){
 const grant=workGrants.get(result);
 if(!grant||!grant.current())throw Error('unavailable');
 workGrants.delete(result);
 const {link,target,offer,current}=grant;
 const start=await link.providers('agentReturn',{...target,offer});
 if(!current()||!start.ticket||start.name!==result.name||!Number.isSafeInteger(start.size)
   ||start.size<=0||start.size!==result.size)throw Error('unavailable');
 const chunks=[];
 let offset=0;
 while(offset<start.size){
  const item=await link.providers('mediaReturnChunk',{...target,ticket:start.ticket,offset});
  if(!current()||!item.data||typeof item.data!=='string'||item.data.length>131072)throw Error('unavailable');
  const raw=atob(item.data);
  if(!raw.length||item.offset!==offset+raw.length||item.offset>start.size)throw Error('invalid');
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  chunks.push(new Blob([bytes]));offset=item.offset
 }
 if(!current())throw Error('unavailable');
 return new File(chunks,result.name,{type:result.mime})
}
