// Shared by the dedicated WhatsApp push worker and the permissions panel.
// One local boolean per installation. No endpoint, sender, time or message.
// Missing storage must never delay presentation or fail a registration.
async function genieWaReceipt(op){
 if(typeof indexedDB==='undefined')return false;
 return new Promise(resolve=>{
  let done=false;
  const finish=ok=>{clearTimeout(timer);done=true;resolve(ok)};
  const timer=setTimeout(()=>finish(false),1500);
  const open=indexedDB.open('genie.iphone.wa.receipt.v1',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('flags');
  open.onerror=open.onblocked=()=>finish(false);
  open.onsuccess=()=>{
   const db=open.result;
   if(done){db.close();return}
   try{
    const tx=db.transaction('flags',op==='read'?'readonly':'readwrite');
    const store=tx.objectStore('flags'),key='background';
    const get=store.get(key);
    get.onsuccess=()=>{
     if(op==='forget')store.delete(key);
     if(op==='arm'||op==='resume'&&get.result===undefined)store.put(false,key);
     if(op==='received'&&get.result===false)store.put(true,key)
    };
    tx.oncomplete=()=>finish(get.result===true);
    tx.onabort=()=>finish(false)
   }catch{finish(false)}
   finally{db.close()}
  }
 }).catch(()=>false)
}
