// WebKit can abort IndexedDB transactions that write a Blob or File. Keep
// a separate binary record per voice note, keyed by this peer and message,
// in the same transaction as its timeline. A read receipt then only needs
// to rewrite the timeline, not convert and duplicate every recording again.
const peerWrites=new Map(),savedAudio=new WeakMap();
async function peerItem(key,value){
 const store=await db(),binary=new Map(),retained=new Set();
 if(value?.posts){
  const posts=await Promise.all(value.posts.map(async post=>{
   if(!(post.audio instanceof Blob))return post;
   const file=post.audio,id=post.id,prior=savedAudio.get(file);
   retained.add(id);
   if(!prior||prior.key!==key||prior.id!==id){
    binary.set(id,{type:file.type,bytes:await file.arrayBuffer(),file})
   }
   return {...post,audio:true}
  }));
  value={...value,posts}
 }
 return new Promise((resolve,reject)=>{
  const tx=store.transaction('items',value===undefined?'readonly':'readwrite'),table=tx.objectStore('items');
  let result;
  tx.oncomplete=()=>{
   for(const [id,{file}] of binary)savedAudio.set(file,{key,id});
   resolve(result)
  };
  tx.onabort=()=>reject(tx.error);
  if(value===undefined){
   const r=table.get(key);
   r.onsuccess=()=>{
    result=r.result;
    for(const post of result?.posts||[]){
     if(post.audio!==true)continue;
     const file=table.get([key,post.id]);
     file.onsuccess=()=>{
      delete post.audio;
      if(file.result?.bytes instanceof ArrayBuffer){
       post.audio=new Blob([file.result.bytes],{type:file.result.type});
       savedAudio.set(post.audio,{key,id:post.id})
      }
     }
    }
   };
   return
  }
  if(key.startsWith('p:')){
   const old=table.getAllKeys(IDBKeyRange.bound([key],[key,[]]));
   old.onsuccess=()=>{
    for(const entry of old.result)if(!retained.has(entry[1]))table.delete(entry)
   };
   for(const [id,{type,bytes}] of binary)table.put({type,bytes},[key,id])
  }
  if(value===null)table.delete(key);else table.put(value,key)
 })
}
function item(key,value){
 // Preserve write/delete order while the picker resolves file bytes.
 const prior=peerWrites.get(key)??Promise.resolve();
 const op=prior.then(()=>peerItem(key,value));
 const done=op.catch(()=>{}).finally(()=>{if(peerWrites.get(key)===done)peerWrites.delete(key)});
 peerWrites.set(key,done);
 return op
}
