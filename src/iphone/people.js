// Selected contacts only. Never infer a country prefix, or upload an address book.
window.geniePeople=(()=>{
 const l=inboxLabel,key='genie.iphone.people.v1',limit=2500;
 const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,100);
 const label=()=>l('אנשי קשר','Contacts');
 function phone(s){
  if(typeof s!=='string'||s.length>80)return '';
  const n=s.replace(/^tel:/i,'').replace(/[ ().\u00a0-]/g,'');
  return /^(?:\+[1-9]\d{6,14}|\d{5,15})$/.test(n)?n:''
 }
 function normalize(rows){
  const out=new Map();
  if(!Array.isArray(rows)||rows.length>limit)throw Error('limit');
  for(const r of rows){
   const numbers=Array.isArray(r?.tel)?r.tel:[];
   const tel=[...new Set(numbers.map(phone).filter(Boolean))];
   if(!tel.length||tel.length>32)continue;
   const name=clean(Array.isArray(r.name)?r.name[0]:r.name)||tel[0];
   out.set(JSON.stringify([name,[...tel].sort()]),{name,tel})
  }
  return [...out.values()]
 }
 function cards(text){
  const out=[];let current;
  for(const line of text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n')){
   if(/^BEGIN:VCARD$/i.test(line)){current={tel:[]};continue}
   if(!current)continue;
   if(/^END:VCARD$/i.test(line)){out.push(current);current=null;continue}
   const at=line.indexOf(':');if(at<=0||at>256)continue;
   const prop=line.slice(0,at).split(';')[0].split('.').pop().toUpperCase();
   const value=line.slice(at+1).replace(/\\([,;\\])/g,'$1');
   if(prop==='FN')current.name=value;
   if(prop==='N'&&!current.name){
    const [last,first,middle]=value.split(';');current.name=[first,middle,last].filter(Boolean).join(' ')
   }
   if(prop==='TEL')current.tel.push(value)
  }
  return normalize(out)
 }
 const messages=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
 let list=[],names=new Map();
 try{list=normalize(JSON.parse(localStorage.getItem(key)||'[]'))}catch{}
 function index(){
  names.clear();
  for(const c of list)for(const number of c.tel)if(number[0]==='+')
   names.set(number,names.has(number)&&names.get(number)!==c.name?'':c.name)
 }
 index();
 function resolve(c){
  if(c.group)return '';
  const jid=/^([1-9]\d{6,14})@s\.whatsapp\.net$/.exec(c.jid||'');
  const exact=phone(c.identityPhone),n=jid?'+'+jid[1]:/^\d+@lid$/.test(c.jid)?exact:'';
  if(!n||exact&&exact!==n)return '';
  return names.get(n)||''
 }
 function save(rows){
  const fresh=normalize(rows);
  if(fresh.length)localStorage.setItem(key,JSON.stringify(fresh));else localStorage.removeItem(key);
  list=fresh;index();
  for(const c of chats)if(c.wa&&c.providerLabel)c.name=resolve(c)||c.providerLabel;
  if(!active)makeList()
 }
 function pane(title,back){
  const body=window.chatFeeds.mediaPanel(title,back);body.classList.add('iosPeople');return body
 }
 function item(body,icon,title,detail,fn){
  const b=btn(null,'feedItem',e=>{if(e.isTrusted&&b.isConnected)fn(b)});
  const text=node('span'),name=node('bdi','',title),hint=node('bdi','',detail);
  name.dir=hint.dir='auto';text.append(name,hint);
  b.append(iconEl(icon,'feedMark'),text);body.append(b);return b
 }
 function open(back=closeChatInfo){
  const body=pane(label(),back);
  const info=node('p','iosPeopleNote',l('רק שמות ומספרים שבחרת יישמרו במכשיר הזה.','Only names and numbers you choose are saved on this device.'));
  info.setAttribute('role','status');body.append(info);
  const add=async read=>{
   try{
    const incoming=normalize(await read());
    if(!body.isConnected)return;
    if(!incoming.length){info.textContent=l('לא נמצאו מספרים תקינים.','No usable phone numbers found.');return}
    const preview=pane(l('שמירה במכשיר','Save on this device'),()=>open(back));
    const check=node('div','iosReview');preview.append(check);
    const marked=new Set(incoming);
    const commit=btn(null,'pearl',()=>{
     if(!preview.isConnected)return;
     try{save([...list,...marked]);open(back)}
     catch{commit.textContent=l('לא ניתן לשמור. נסו פחות אנשי קשר.','Couldn’t save. Try fewer contacts.')}
    });
    const update=()=>{commit.disabled=!marked.size;commit.textContent=l('שמירה','Save')+' · '+marked.size};
    update();preview.append(commit);
    for(const row of incoming){
     const sel=node('input');sel.type='checkbox';sel.checked=true;
     sel.onchange=()=>{sel.checked?marked.add(row):marked.delete(row);update()};
     const choice=node('label'),name=node('bdi','',row.name),numbers=node('bdi','',row.tel.join(' · '));
     numbers.dir='ltr';choice.append(sel,name,numbers);check.append(choice)
    }
   }catch(e){
    if(body.isConnected&&e?.name!=='AbortError')info.textContent=l('לא ניתן לייבא. נסו קובץ vCard קטן יותר.','Couldn’t import. Try a smaller vCard.')
   }
  };
  const native=window.webkit?.messageHandlers?.genieContacts;
  if(native||typeof navigator.contacts?.select==='function')
   item(body,'people',l('בחירה מאנשי הקשר','Choose from Contacts'),l('רק אנשי קשר שתבחרו','Only the people you select'),()=>add(()=>native?native.postMessage('pick'):navigator.contacts.select(['name','tel'],{multiple:true})));
  const file=node('input');file.type='file';file.accept='.vcf,text/vcard,text/x-vcard';file.hidden=true;
  file.onchange=()=>{
   const f=file.files[0];file.value='';
   if(f)add(async()=>{if(f.size>4*1024*1024)throw Error('large');return cards(await f.text())})
  };body.append(file);
  item(body,'clip',l('ייבוא כרטיסי קשר','Import a vCard'),l('אנשי קשר ← שיתוף ← שמירה בקבצים','Contacts → Share Contact → Save to Files'),()=>file.click());
  const query=node('input','iosBookSearch');query.type='search';query.placeholder=l('שם או מספר טלפון','Name or phone number');query.setAttribute('aria-label',query.placeholder);
  const rows=node('div');body.append(query,rows);
  const show=()=>{
   const q=query.value.trim().toLocaleLowerCase(),digits=q.replace(/[ ().-]/g,'');
   rows.replaceChildren();
   const n=phone(q);
   if(n)item(rows,'write',n,l('שימוש במספר','Use this number'),()=>choose({name:n,tel:[n]},false));
   const matches=list.filter(c=>!q||c.name.toLocaleLowerCase().includes(q)||digits&&c.tel.some(n=>n.includes(digits)));
   let shown=0;
   function more(){
    const end=Math.min(matches.length,shown+50);
    for(;shown<end;shown++){
     const c=matches[shown];item(rows,'people',c.name,c.tel.join(' · '),()=>choose(c,true))
    }
    if(end<matches.length)item(rows,'next',l('עוד אנשי קשר','More contacts'),String(matches.length-end),b=>{b.remove();more()})
   }
   more()
  };
  function choose(c,saved){
   const detail=pane(c.name,()=>open(back));
   detail.append(node('p','iosPeopleNote',l('בחרו מספר ודרך ליצירת קשר','Choose a number and how to reach them')));
   if(messages)detail.append(node('p','iosPeopleNote',l('אישור השליחה בהודעות. אין סנכרון של תיבת ה־SMS.','Confirm in Messages. Your SMS inbox stays in Messages.')));
   for(const n of c.tel){
    const line=node('section','iosPhoneLine'),number=node('bdi','',n);number.dir='ltr';line.append(number);detail.append(line);
    if(n.startsWith('+')&&waChat.live)item(line,'bubble','WhatsApp',l('פתיחת שיחה','Open chat'),b=>{
     if(!waChat.live)return;
     closeChatInfo();setMode('new');waChat.openPhone(b,n)
    });
    if(messages){
     const sms=node('a','iosNumberAction','Messages');sms.href='sms:'+n;
     sms.setAttribute('aria-label','Messages '+n);line.append(sms)
    }
    const call=node('a','iosNumberAction',l('שיחה','Call'));call.href='tel:'+n;
    call.setAttribute('aria-label',call.textContent+' '+n);line.append(call)
   }
   if(saved)item(detail,'trash',l('הסרה מג׳יני','Remove from Genie'),l('רק מהמכשיר הזה','Only on this device'),()=>{
    try{save(list.filter(p=>p!==c));open(back)}catch{notice(l('ההסרה נכשלה','Couldn’t remove'))}
   })
  }
  query.oninput=show;show()
 }
 return {open,resolve,messages}
})();
