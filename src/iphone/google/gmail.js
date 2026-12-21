// Read-only Gmail adapter for the web shell. The caller owns the grant and
// aborts it on expiry, account switch or disconnect. No storage or HTML views.
async function openBrowserGmail(token,signal){
 const maxBytes=6*1024*1024;
 const control=/[\x00-\x1f\x7f-\x9f]/;
 const key=value=>typeof value==='string'&&/^[a-f0-9]{1,32}$/.test(value);
 const valid=(v,max)=>typeof v==='string'&&v.length<=max&&!control.test(v);
 const limit=(s,n)=>s.length<=n?s:s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'')+'…';
 const fail=code=>{throw new Error(code)};
 const check=()=>{if(signal?.aborted)fail('cancelled')};
 const category=e=>signal?.aborted?'cancelled':
  ['auth','permission','limited','invalid'].includes(e?.message)?e.message:'connection';

 // Enforce the same response ceiling as Android, including chunked or
 // compressed responses. Stop reading before collecting oversized content.
 async function read(response){
  if(Number(response.headers.get('Content-Length'))>maxBytes)fail('limited');
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let json='',size=0;
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>maxBytes)fail('limited');
   json+=decoder.decode(value,{stream:true})
  }
  return JSON.parse(json+decoder.decode())
 }
 async function get(path,params){
  check();
  const url=new URL('https://gmail.googleapis.com/gmail/v1/users/me/'+path);
  for(const [k,v] of Object.entries(params)){
   for(const part of [].concat(v))url.searchParams.append(k,part)
  }
  const controller=new AbortController(),stop=()=>controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(stop,20000);
  try{
   const response=await fetch(url.href,{method:'GET',signal:controller.signal,credentials:'omit',
    redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+token}});
   check();
   if(response.status===401)fail('auth');
   if(response.status===403)fail('permission');
   if(response.status===429)fail('limited');
   if(response.status===404&&path.startsWith('threads/'))return null;
   if(!response.ok)fail('connection');
   const result=await read(response);
   check();
   if(!result||typeof result!=='object'||Array.isArray(result))fail('connection');
   return result
  }catch(e){fail(category(e))}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);stop()}
 }

 // Bind public feed IDs to this one connection. Even a previously listed
 // thread cannot be opened with another grant. No thread registry is retained.
 let grant;
 async function jid(id){
  const mac=await crypto.subtle.sign('HMAC',grant,new TextEncoder().encode(id));
  return 'gm.'+id+'.'+btoa(String.fromCharCode(...new Uint8Array(mac)))
   .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 }
 function header(part,name){
  if(!Array.isArray(part?.headers))return '';
  const matches=part.headers.filter(h=>typeof h?.name==='string'&&h.name.toLowerCase()===name);
  const value=matches[0]?.value;
  return matches.length===1&&valid(value,1024)?value.trim():''
 }
 function address(s){
  return valid(s,254)&&/^[A-Za-z0-9_+%.-]+@[A-Za-z0-9.-]+$/.test(s)&&!/(?:^\.)|(?:\.$)|\.\.|\.@|@\./.test(s)
 }
 function sender(m){
  const from=header(m?.payload,'from');
  const email=/^[^@<>,:;()]*<([^<>]+)>$/.exec(from)?.[1]||from;
  return address(email)?email:''
 }
 function snippet(m,fallback){
  const entities={amp:'&',gt:'>',lt:'<',quot:'"',apos:"'",nbsp:' '};
  const s=typeof m.snippet==='string'?m.snippet.trim():'';
  return limit(s,1024).replace(/&(amp|gt|lt|quot|apos|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g,(full,value)=>{
   if(value[0]!=='#')return entities[value];
   const n=Number(value[1]==='x'?'0'+value.slice(1):value.slice(1));
   return n>=32&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):full
  })||fallback
 }
 // Select one plain body and visible filenames. Never treat attached messages,
 // text attachments, or HTML as the mail body, even inside nested multipart.
 function body(m,prefix){
  let plain='';
  const files=[];
  function visit(part,depth){
   if(!part||depth>10)return;
   if(part.filename){
    const name=limit(String(part.filename),120).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}/\\]/gu,' ').trim();
    const size=part.body?.size;
    if(name&&files.length<=8)files.push('📎 \u2068'+name+'\u2069'+(Number.isSafeInteger(size)&&size>=0?' · '+size+' B':''));
    return
   }
   if(/^attachment\b/i.test(header(part,'content-disposition')))return;
   const mime=typeof part.mimeType==='string'?part.mimeType.toLowerCase():'';
   if(mime.startsWith('multipart/')&&Array.isArray(part.parts)){
    for(const child of part.parts)visit(child,depth+1)
   }else if(!plain&&mime==='text/plain'&&!part.body?.attachmentId){
    const data=part.body?.data;
    if(typeof data==='string'&&data.length<524288)try{
     const bytes=atob(data.replaceAll('-','+').replaceAll('_','/'));
     plain=new TextDecoder().decode(Uint8Array.from(bytes,c=>c.charCodeAt(0))).trim()
    }catch{}
   }
  }
  visit(m.payload,0);
  const labels=files.length?'\n\n'+files.slice(0,8).join('\n')+(files.length>8?'\n…':''):'';
  return limit(prefix+(plain||snippet(m,'[…]')),8192-labels.length)+labels
 }
 const has=(m,label)=>m.labelIds.includes(label);
 const mine=m=>has(m,'SENT');
 // Gmail metadata may contain only IDs, labels and the requested headers.
 // Prefer the provider timestamp over the Date header whenever available.
 const date=m=>m.internalDate==null?Date.parse(header(m.payload,'date')):Number(m.internalDate);
 async function messages(id,full){
  const result=await get('threads/'+id,full?{format:'full'}:{format:'metadata',metadataHeaders:['From','Subject','Date']});
  if(!result)return [];
  if(result.id!==id||!Array.isArray(result.messages))fail('connection');
  const rows=result.messages.filter(m=>Array.isArray(m?.labelIds)&&!['DRAFT','TRASH','SPAM'].some(l=>has(m,l)));
  if(!rows.some(m=>has(m,'INBOX')))return [];
  for(const m of rows){
   if(!key(m.id)||m.threadId!=null&&m.threadId!==id||!Number.isSafeInteger(date(m))||date(m)<=0||date(m)>8640000000000000)fail('connection')
  }
  return rows.sort((a,b)=>date(a)-date(b))
 }
 async function preview(id){
  const rows=await messages(id,false);
  if(!rows.length)return null;
  const last=rows.at(-1),source=rows.filter(m=>!mine(m)).at(-1),from=sender(source);
  return {jid:await jid(id),address:from,name:limit(header(last.payload,'subject')||from||'Gmail',250),
   text:limit(snippet(last,from),250),at:date(last),mine:mine(last),unread:rows.filter(m=>has(m,'UNREAD')).length,
   lastInbound:source?date(source):0,canSend:false}
 }
 async function list(query,before){
  const result=await get('threads',{labelIds:'INBOX',maxResults:10,fields:'threads(id),nextPageToken',
   ...(query?{q:query}:{}),...(before?{pageToken:before}:{})});
  const entries=result.threads??[],next=result.nextPageToken??'';
  if(!Array.isArray(entries)||!valid(next,2048))fail('connection');
  const ids=entries.slice(0,10).map(t=>t?.id);
  if(!ids.every(key))fail('connection');
  // Gmail's list endpoint yields IDs only. Bound simultaneous metadata
  // downloads on mobile and keep Gmail's result order.
  const chats=[];
  for(let i=0;i<ids.length;i+=3){
   chats.push(...await Promise.all(ids.slice(i,i+3).map(preview)))
  }
  return {chats:chats.filter(Boolean),before:next}
 }
 async function thread(value,before){
  const id=valid(value,80)&&value.split('.')[1];
  if(!key(id)||value!==await jid(id)||before&&!key(before))fail('invalid');
  const rows=await messages(id,true);
  const end=before?rows.findIndex(m=>m.id===before):rows.length;
  if(!rows.length||end<0)fail('invalid');
  const people=new Set(rows.filter(m=>!mine(m)).map(sender));
  const page=rows.slice(Math.max(0,end-30),end).map(m=>({
   id:m.id,mine:mine(m),at:date(m),text:body(m,!mine(m)&&people.size>1?(sender(m)||'[?]')+'\n':'')
  }));
  return {messages:page,...(end>30?{before:page[0].id}:{})}
 }
 async function request(op,data={}){
  try{
   check();
   if(op==='state')return {enabled:true,account};
   if(op==='send')return {error:'readonly'};
   if(!['list','search','thread'].includes(op)||!data)fail('invalid');
   const before=data.before??'';
   if(!valid(before,2048))fail('invalid');
   if(op==='search'&&(!valid(data.query,512)||!data.query.trim()))fail('invalid');
   const result=op==='thread'?await thread(data.jid,before):await list(op==='search'?data.query.trim():'',before);
   check();
   return result
  }catch(e){return {error:category(e)}}
 }
 check();
 if(!valid(token,8192)||!token.trim())fail('auth');
 const {emailAddress:email}=await get('profile',{fields:'emailAddress'});
 if(!address(email))fail('auth');
 const account=crypto.randomUUID();
 grant=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
 check();
 return {email,account,request}
}
