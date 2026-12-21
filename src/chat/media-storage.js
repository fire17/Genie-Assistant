// Decisions apply to conversation media requested by this page. Never use a
// display name as identity, or infer the contents of another app's backup.
const mediaStorage=(()=>{
 const key='genie.media.preferences.v1',types=['photo','video','audio','file','sticker'];
 const tr=(en,he)=>stage.dir==='ltr'?en:he;
 const read=localRead(key,[]),settings=new Map(Array.isArray(read)?read.filter(pair=>
  Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&typeof pair[1]==='string'):[]);
 const kinds=()=>[tr('Photos','תמונות'),tr('Videos','סרטונים'),tr('Audio','שמע'),tr('Files','קבצים'),tr('Stickers','מדבקות')];
 const name=()=>tr('Media & storage','מדיה ואחסון');
 const roomKey=t=>t.wa?t.archiveOwner&&t.jid&&JSON.stringify(['wa',t.archiveOwner,t.jid]):
  t.feed==='telegram'&&t.account&&t.sourceID&&JSON.stringify(['telegram',t.account,t.sourceID]);
 const source=t=>t.wa?'whatsapp':'telegram';
 function value(t,field){
  const group=t.group||t.broadcast;
  return settings.get(roomKey(t)+'/'+field)||settings.get(source(t)+'/'+(group?'groups':'private')+'/'+field)||
   (field==='copy'&&group?'mine':'auto')
 }
 function write(k,v){
  const next=new Map(settings);
  if(v)next.set(k,v);else next.delete(k);
  try{localStorage.setItem(key,JSON.stringify([...next]))}
  catch{notice(tr('Couldn’t save the change. Check device storage.','השינוי לא נשמר. בדקו את האחסון במכשיר.'));return false}
  if(v)settings.set(k,v);else settings.delete(k);
  return true
 }
 function qualifies(rule,mine){return rule==='auto'||rule==='mine'&&mine===true}
 function permits(t,media){
  const {kind,mine,size}=media,network=settings.get('network');
  if(network==='off'||network==='wifi'&&navigator.connection?.type!=='wifi')return false;
  if(!qualifies(value(t,'fetch'),mine)||settings.get('block/'+kind))return false;
  if(!types.includes(kind)&&types.some(k=>settings.has('block/'+k)))return false;
  const limit=Number(settings.get('limit'));
  return !limit||Number.isSafeInteger(size)&&size>0&&size<=limit
 }
 function whatsapp(jid,meta){
  return permits({wa:true,jid,group:jid?.endsWith('@g.us'),archiveOwner:window.waChat?.archiveOwner},meta)
 }
 function telegram(t,p){return !!t&&permits(t,{kind:p.kind,size:p.media?.size,mine:p.mine})}
 function handoff(ui){
  if(ui.telegram)return window.chatFeeds.autoTelegram(ui.telegram);
  return !ui.post||whatsapp(ui.post.jid,ui.post)
 }
 const short=()=>settings.get('reuse')==='short';
 const lifetime=()=>settings.get('reuse')==='minute'?60000:300000;
 function refresh(){
  window.waChat?.refreshMediaRules?.();window.telegramMedia?.refreshMediaRules?.()
 }
 navigator.connection?.addEventListener?.('change',()=>{if(settings.get('network')==='wifi')refresh()});
 function labelBytes(n){
  if(n<1024)return n+' B';
  const level=Math.min(Math.floor(Math.log2(n)/10),4);
  return Number((n/1024**level).toFixed(2))+' '+['B','KiB','MiB','GiB','TiB'][level]
 }
 function rooms(){
  const members=window.chatFeeds?.mediaRooms()||[];
  return members.filter(t=>!!roomKey(t)&&(t.wa||t.telegramMedia))
 }
 function roomOptions(){return rooms().length?[['photo',name(),()=>show(rooms()[0])]]:[]}
 function posts(t){return (t.wa?t.posts:window.chatFeeds.mediaItems(t))||[]}
 function files(t){
  const list=posts(t),seen=new Set(),items=[];
  for(const p of list||[]){
   const m=t.wa?p:p.media,id=t.wa?p.id:p.key,rev=t.wa?p.thumbRev:m?.token;
   if(!m||!id||!rev||p.once||m.once||m.spoiler||!types.includes(m.kind)||seen.has(id))continue;
   if(t.wa?(!p.wa||p.jid!==t.jid||p.direct):p.sourceID!==t.sourceID)continue;
   seen.add(id);
   const k='pick/'+JSON.stringify([roomKey(t),id,rev]);
   const included=settings.has(k)?settings.get(k)==='yes':qualifies(value(t,'copy'),p.mine);
   const size=Number.isSafeInteger(m.size)&&m.size>0?m.size:0;
   items.push({p,m,k,size,included})
  }
  return items.sort((a,b)=>b.size-a.size||b.p.at-a.p.at)
 }
 function open(){show(null)}
 function show(t){
  const scope=t&&roomKey(t);
  if(t&&!rooms().some(r=>roomKey(r)===scope))return closeChatInfo();
  const body=window.chatFeeds.mediaPanel(name());
  body.classList.add('msPanel');
  const valid=()=>body.isConnected&&(!scope||rooms().some(r=>roomKey(r)===scope));
  const hint=(el,text)=>el.append(node('p','',text));
  function card(title){
   const c=node('section','msCard');c.append(node('h3','',title));body.append(c);return c
  }
  const status=node('div','msStatus');status.setAttribute('role','status');
  const changed=()=>{
   status.textContent=tr('Saved on this device','נשמר במכשיר הזה');
   refresh();
   if(t)review()
  };
  function choose(el,k,label,opts,fallback){
   const line=node('div','msOption'),group=node('div','msChoices');
   group.setAttribute('role','group');group.setAttribute('aria-label',label);
   line.append(node('strong','',label),group);el.append(line);
   const paint=()=>{for(const b of group.children)b.setAttribute('aria-pressed',String(b.value===(settings.get(k)||fallback)))};
   for(const [v,caption] of opts){
    const b=btn(caption,'',()=>{
     if(valid()&&write(k,v===fallback?'':v)){paint();changed()}
    });
    b.value=v;if(/^\d/.test(caption)&&caption.includes('iB'))b.dir='ltr';group.append(b)
   }
   paint()
  }
  const everyone=tr('All','הכול'),mine=tr('Mine','שלי'),none=tr('None','ללא');
  function rules(c,prefix,group){
   const opts=[['auto',everyone],['mine',mine]],inherit=t?[['',tr('Default','ברירת מחדל')]]:[];
   choose(c,prefix+'/fetch',tr('Automatic previews & next voice note','תצוגות מקדימות והמשך השמעה'),[...inherit,...opts,['tap',tr('Tap only','בלחיצה')]],t?'':'auto');
   choose(c,prefix+'/copy',tr('Select for manual copies','בחירה לעותק ידני'),[...inherit,...opts,['no',none]],t?'':group?'mine':'auto')
  }
  const details=(el,caption)=>{
   const d=node('details','msDetails');d.append(node('summary','',caption));el.append(d);return d
  };
  body.append(status);
  let review=()=>{};
  if(!t){
   const summary=card(tr('Preview cache','מטמון תצוגות מקדימות'));
   const meter=node('div','msMeter'),clear=btn(tr('Clear cache','ניקוי מטמון'),'msAction',()=>{
    window.waChat?.clearPreviewCache?.();window.telegramMedia?.clearDistant?.();measure()
   });
   function measure(){
    const count=window.waChat?.previewBytes?.()||0;
    meter.replaceChildren(node('bdi','',labelBytes(count)),clear)
   }
   measure();summary.append(meter);
   hint(summary,tr('Encoded WhatsApp previews in Genie’s memory. Visible images can stay on screen. Clearing also releases distant Telegram previews. Saved files stay intact.',
    'תצוגות מקדימות מקודדות של WhatsApp בזיכרון של ג׳יני. תמונות גלויות יכולות להישאר במסך. הניקוי משחרר גם תצוגות רחוקות בטלגרם ושומר על הקבצים שלכם.'));
   choose(summary,'reuse',tr('Reuse WhatsApp previews','שימוש חוזר בתצוגות WhatsApp'),[['normal',tr('5 min','5 דק׳')],['minute',tr('1 min','דקה')],['short',tr('Until exit','עד היציאה')]],'normal');
   hint(summary,tr('Until exit also clears the cache when you leave a chat and drops offscreen Telegram thumbnails sooner.',
    '״עד היציאה״ מנקה את המטמון גם ביציאה משיחה ומשחרר מוקדם יותר תמונות ממוזערות בטלגרם.'));
   const limits=card(tr('Automatic media requests','בקשות מדיה אוטומטיות'));
   hint(limits,tr('For WhatsApp and Telegram chats in Genie. A preview can fetch a whole photo or video. Tap any item to open it even when automatic requests are off.',
    'לשיחות WhatsApp וטלגרם בג׳יני. תצוגה מקדימה עשויה להוריד תמונה או סרטון בשלמותם. אפשר תמיד לפתוח פריט בלחיצה.'));
   choose(limits,'network',tr('Network','רשת'),[['',tr('Any','ללא הגבלה')],['wifi','Wi-Fi'],['off',tr('Tap only','בלחיצה')]],'');
   if(!navigator.connection?.type)hint(limits,tr('Network type unavailable. Wi-Fi mode requires a tap on unknown networks.',
    'סוג הרשת לא זמין. במצב Wi-Fi נדרשת לחיצה ברשת לא מזוהה.'));
   const chips=node('div','msTypes');
   kinds().forEach((label,i)=>{
    const k='block/'+types[i],b=btn(label,'',()=>{
     if(write(k,settings.has(k)?'':'1')){paint();changed()}
    });
    function paint(){b.setAttribute('aria-pressed',String(!settings.has(k)))}
    paint();chips.append(b)
   });
   limits.append(chips);
   choose(limits,'limit',tr('Original size per item','גודל מקור לפריט'),[['',tr('Any','כל גודל')],['524288','512 KiB'],['2097152','2 MiB'],['8388608','8 MiB']],'');
   hint(limits,tr('A size limit also skips unknown sizes. These limits apply across chats, including exceptions. Embedded thumbnails arrive with messages.',
    'מגבלת גודל מדלגת גם על פריטים בגודל לא ידוע. המגבלות חלות בכל השיחות, גם בחריגים. תמונות ממוזערות מובנות מגיעות עם ההודעות.'));
   const c=card(tr('Chat defaults','ברירות מחדל'));
   hint(c,tr('Override in a chat’s ⋮ menu. Mine uses the account’s outgoing flag. Sender names cannot verify your contacts.',
    'אפשר לשנות דרך ⋮ בכל שיחה. ״שלי״ מתייחס להודעות שנשלחו מהחשבון שלכם. שם שולח אינו מאמת איש קשר.'));
   for(const id of ['whatsapp','telegram'])for(const g of [false,true]){
    const d=details(c,(id==='whatsapp'?'WhatsApp':'Telegram')+' · '+(g?tr('Groups & channels','קבוצות וערוצים'):tr('Private chats','שיחות פרטיות')));
    rules(d,id+'/'+(g?'groups':'private'),g)
   }
   const guide=card(tr('Where files live','איפה הקבצים נשמרים'));
   hint(guide,tr('Manual selections build a list for Save as. Nothing uploads automatically. Existing copies and provider backups are independent.',
    'הבחירה יוצרת רשימה לשמירה ידנית. אין העלאה אוטומטית. עותקים קיימים וגיבויי ספקים מנוהלים בנפרד.'));
   for(const [title,text] of [
    ['WhatsApp',tr('Storage and data → Manage storage shows device files. Chats → Chat backup shows your last backup and Include videos. Check both before deleting anything.',
     'אחסון ונתונים ← ניהול אחסון מציג קבצים במכשיר. שיחות ← גיבוי שיחות מציג את הגיבוי האחרון והכללת סרטונים. בדקו את שניהם לפני מחיקה.')],
    ['Google Photos',tr('Photos settings → Backup → Device folders may back up WhatsApp photos and videos separately.',
     'הגדרות תמונות ← גיבוי ← תיקיות המכשיר עשוי לגבות תמונות וסרטונים של WhatsApp בנפרד.')],
    ['Telegram',tr('Data and Storage → Storage Usage controls Telegram’s own cache. Cloud chat media may be downloaded again while available.',
     'נתונים ואחסון ← שימוש באחסון שולט במטמון של טלגרם. ניתן להוריד שוב מדיה משיחות ענן כל עוד היא זמינה.')]
   ])hint(details(guide,title),text);
   return
  }
  const room=card(t.name||name()),routes=node('div','msChoices');
  routes.setAttribute('role','group');routes.setAttribute('aria-label',tr('Source','מקור'));
  for(const r of rooms()){
   const b=btn(source(r)==='whatsapp'?'WhatsApp':'Telegram','',()=>{if(valid())show(r)});
   b.prepend(window.chatFeeds.icon(source(r)));b.setAttribute('aria-pressed',String(roomKey(r)===scope));routes.append(b)
  }
  room.append(routes);rules(room,scope,t.group||t.broadcast);
  const effective=node('p');room.append(effective);
  const list=card(tr('Manual copies','עותקים ידניים'));
  const totals=node('div','msTotals'),rows=node('div'),description=node('p');
  totals.setAttribute('aria-live','polite');
  list.append(totals,description);
  hint(list,tr('Only media loaded in this chat. Sizes come from messages. A selection does not create a backup. Use Save as for each copy. Changes never erase files or edit provider backups.',
   'רק מדיה שנטענה בשיחה. הגדלים מגיעים מההודעות. בחירה אינה גיבוי. השתמשו בשמירה בשם לכל עותק. שינוי הבחירה אינו מוחק קבצים ואינו משנה גיבויים.'));
  const reset=btn(tr('Reset item choices','איפוס בחירות פריטים'),'msAction',()=>{
   if(!valid())return;
   const prefix='pick/'+JSON.stringify([scope]).slice(0,-1)+',';
   const next=[...settings].filter(([k])=>!k.startsWith(prefix));
   try{localStorage.setItem(key,JSON.stringify(next))}catch{return notice(tr('Couldn’t reset choices','האיפוס נכשל'))}
   settings.clear();for(const [k,v] of next)settings.set(k,v);
   review()
  });
  list.append(reset,rows);
  let limit=20;
  review=()=>{
   if(!valid())return;
   const fetch=value(t,'fetch'),copy=value(t,'copy');
   effective.textContent=tr('Active · ','בתוקף · ')+[fetch==='tap'?tr('Tap only','בלחיצה'):fetch==='mine'?tr('My previews','תצוגות שלי'):tr('All previews','כל התצוגות'),
    copy==='no'?tr('Select none','ללא בחירה'):copy==='mine'?tr('Select mine','בחירת שלי'):tr('Select all','בחירת הכול')].join(' · ')+
    tr('. Global limits and individual picks still apply.','. מגבלות כלליות ובחירות לפריט נשארות בתוקף.');
   const all=files(t),selected=all.filter(i=>i.included),unknown=all.filter(i=>!i.size).length;
   const sum=items=>labelBytes(items.reduce((v,i)=>v+i.size,0));
   const total=(value,label)=>{
    const part=node('div');part.append(node('bdi','',value),node('small','',label));return part
   };
   totals.replaceChildren(total(sum(all),tr('Known sizes','גדלים ידועים')),total(sum(selected),tr('Selected','נבחרו')));
   description.textContent=tr(selected.length+' of '+all.length+' selected · '+unknown+' unknown sizes',selected.length+' מתוך '+all.length+' נבחרו · '+unknown+' ללא גודל ידוע');
   reset.hidden=!all.some(i=>settings.has(i.k));
   rows.replaceChildren();
   for(const item of all.slice(0,limit)){
    const {p,k,m,included,size}=item;
    const line=node('div','msFile'),info=node('span'),title=kinds()[types.indexOf(m.kind)]+' · '+(size?labelBytes(size):tr('Unknown size','גודל לא ידוע'));
    const pick=btn('','msPick',()=>{
     if(!valid()||!files(t).some(i=>i.k===k))return review();
     if(write(k,included?'no':'yes')){
      review();rows.children[index]?.querySelector('.msPick')?.focus({preventScroll:true})
     }
    });
    const index=rows.children.length;
    pick.setAttribute('aria-pressed',String(included));
    info.append(node('bdi','',title),node('bdi','',(p.mine?tr('Me','אני'):p.sender||tr('Received','התקבל'))+' · '+new Date(p.at).toLocaleString(stage.dir==='ltr'?'en-GB':'he-IL',{dateStyle:'short',timeStyle:'short'})));
    pick.append(node('span','msCheck',included?'✓':''),info);line.append(pick);
    if(included&&canSave(t,p)){
     const save=btn(tr('Save as','שמירה בשם'),'msAction',async e=>{
      if(!e.isTrusted||save.disabled||!valid()||!files(t).some(i=>i.included&&i.k===k&&i.p===p))return review();
      save.disabled=true;save.setAttribute('aria-busy','true');
      const current=()=>save.isConnected&&valid()&&posts(t).includes(p);
      try{
       if(t.wa)await window.waChat.saveSelectedMedia(p,save,current,e);
       else await window.telegramMedia.save(save,p)
      }finally{save.disabled=false;save.removeAttribute('aria-busy')}
     });
     line.append(save)
    }else if(included)line.append(node('small','msUnavailable',tr('List only','רשימה בלבד')));
    rows.append(line)
   }
   if(all.length>limit)rows.append(btn(tr('Show more','הצגת עוד'),'msAction',()=>{limit+=20;review()}))
  };
  review()
 }
 function canSave(t,p){
  if(!t.wa)return !!window.GenieHost?.saveTelegramCopy&&p.kind!=='sticker';
  return !!window.GenieWhatsApp&&!!p.streamMedia&&['photo','video'].includes(p.kind)
 }
 return {name,open,roomOptions,whatsapp,telegram,handoff,short,lifetime}
})();
