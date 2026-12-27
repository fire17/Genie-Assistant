// Keep the original database and key for all notification previews. Existing
// hide choices must survive upgrades, reconnections and a change of channel.
// Local display choices and language, receipt flag and a fingerprint of the public
// application server key and a digest of the opaque linked account.
// No endpoint, pairing secrets, sender, time or message.
// Missing storage must never delay presentation or fail a registration.
async function genieWaReceipt(op,value){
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
    const read=['read','choice','previews','bound','config','locale','lastAlert','account','wake'].includes(op);
    const tx=db.transaction('flags',read?'readonly':'readwrite');
    const store=tx.objectStore('flags');
    if(op==='config'){
     const [preview,provider,account,locale,legacy]=['previews','provider','account','language','legacy'].map(name=>store.get(name));
     const fixed=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:null;
     tx.oncomplete=()=>finish({
      // A verified legacy binding can predate the previews key. Never
      // infer a binding or disclosure permission from missing storage.
      previews:preview.result===true||preview.result===undefined&&!!fixed(provider.result)&&!!fixed(account.result),
      provider:fixed(provider.result),account:fixed(account.result),
      locale:['he','en'].includes(locale.result)?locale.result:null,legacy:legacy.result===true
     });
     tx.onabort=()=>finish(false);
     return
    }
    const key=op==='account'?'account':op==='wake'?'wake':op==='lastAlert'?'lastAlert':op==='locale'?'language':op==='bound'?'provider':
     ['choice','previews','allow','hide','bind'].includes(op)?'previews':'background';
    const get=store.get(key);
    get.onsuccess=()=>{
     if(op==='forget'){store.delete(key);store.delete('provider');store.delete('language');store.delete('account');store.delete('legacy')}
     if(['forget','arm','allow','hide'].includes(op)){store.delete('lastAlert');store.delete('wake')}
     if(op==='bind'&&/^[a-f0-9]{64}$/.test(value?.key)){
      // Apply the default once, in the same transaction as the verified
      // binding. A stored false always wins, including across re-linking.
      if(/^[a-f0-9]{64}$/.test(value.account)){
       store.put(value.account,'account');
       if(get.result===undefined)store.put(true,'previews')
      }
      else store.delete('account');
      store.put(value.legacy===true,'legacy');
      store.put(value.key,'provider');store.put(value.locale==='he'?'he':'en','language')
     }
     if(op==='allow'||op==='hide')store.put(op==='allow',key);
     if(op==='arm'||op==='resume'&&get.result===undefined)store.put(false,key);
     if(op==='received'&&get.result!==undefined){
      if(get.result===false)store.put(true,key);
      const kind=value?.kind||value;
      if(['private','preview','unavailable'].includes(kind))store.put(kind,'lastAlert');
      if(genieWakeStates.includes(value?.wake))store.put(value.wake,'wake');else store.delete('wake')
     }
    };
    tx.oncomplete=()=>{
     // Only successful reads with no prior choice get the rich default.
     if(op==='choice')return finish(get.result===undefined||get.result===true);
     if(op==='account')return finish(/^[a-f0-9]{64}$/.test(get.result)?get.result:null);
     if(op==='wake')return finish(genieWakeStates.includes(get.result)?get.result:null);
     if(op==='lastAlert')return finish(['private','preview','unavailable'].includes(get.result)?get.result:null);
     if(op==='locale')return finish(['he','en'].includes(get.result)?get.result:null);
     finish(!read||(op==='bound'?!!value&&get.result===value:get.result===true))
    };
    tx.onabort=()=>finish(false)
   }catch{finish(false)}
   finally{db.close()}
  }
 }).catch(()=>false)
}

const genieWakeStates=['synced','busy','unsupported','storage','assets','timeout','empty','offline','unlinked'];
async function genieWaAccount(account){
 if(typeof account!=='string'||!/^[a-f0-9]{64}$/.test(account))return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(account));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}

// Only use provider text on a subscription acknowledged by the linked
// account. The application server key is public. Never copy the endpoint
// or the subscription's encryption material into app storage.
async function genieWaProvider(sub){
 const key=sub?.options?.applicationServerKey;
 if(!key||key.byteLength!==65)return null;
 const digest=await crypto.subtle.digest('SHA-256',key);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}
