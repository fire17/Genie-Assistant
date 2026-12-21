// Incognito blocks outgoing read, play and composition signals. Incoming activity remains visible.
// One private visit overrides both persistent settings, including merged rooms.
const receiptPrivacy=window.geniePrivacy=(()=>{
 const key='genie.chat.receipts.v1',bridge=window.GenieWhatsApp;
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 lineArt.incognito='M3 3l18 18M9.8 4.8c.7-.2 1.5-.3 2.2-.3 4.8 0 8 4.2 10 7.5-.7 1.1-1.4 2.1-2.2 3M6 6.5C4.4 7.7 3.1 9.5 2 12c2 3.3 5.2 7.5 10 7.5 2 0 3.8-.7 5.4-1.9M9.7 9.7a3.2 3.2 0 0 0 4.6 4.6';
 let saved=localRead(key,0),visit=null,revision=0;
 try{saved=bridge?.savedReceiptMode?.()??saved}catch{}
 // Keep notification actions in sync even when the WebView is no longer alive.
 if(!Number.isInteger(saved)||saved<0||saved>3)saved=0;
 const incognito=()=>!!(visit||saved&1);
 const protectedMode=()=>incognito()||!!(saved&2);
 function description(){
  return incognito()?l('מצב פרטי · אישורי קריאה והשמעה כבויים','Incognito · Read and play receipts off'):
   l('אישור קריאה רק לאחר שליחת תשובה','Read only after a reply')
 }
 function sync(){
  try{bridge?.setReceiptMode?.(saved,!!visit)}catch{}
  window.waChat?.activity?.changed();
  const mode=incognito()?'incognito':saved&2?'reply':'';
  if(mode)glass.dataset.receiptMode=mode;else delete glass.dataset.receiptMode;
  decorate(by('inboxMore'));decorate(by('room').querySelector('.roomIdentity'));
  decorate(glass.querySelector('#agentPanel .gcBack'))
 }
 function decorate(el){
  if(!el)return;
  el.querySelector('.receiptBadge')?.remove();
  if(!protectedMode())return;
  const badge=iconEl(incognito()?'incognito':'seen','receiptBadge');
  badge.setAttribute('aria-label',description());badge.setAttribute('role','img');el.append(badge)
 }
 function update(value){
  saved=value;revision++;
  try{localStorage.setItem(key,JSON.stringify(saved))}catch{
   notice(l('השינוי תקף להפעלה הנוכחית','This change applies to this session'))
  }
  sync()
 }
 function controls(){
  const toggle=(flag,name,symbol,caption)=>{
   const b=btn('','receiptSwitch',()=>{
    update(saved^flag);draw();
    const mark=menu.querySelector('[data-mark-listed]');
    if(mark)mark.disabled=protectedMode()
   });
   b.dataset.receipts=name;b.setAttribute('role','switch');
   b.append(iconEl(symbol),node('span','receiptLabel',caption),node('span','switchTrack'));
   return b
  };
  const secret=toggle(1,'private','incognito',l('מצב פרטי','Incognito'));
  const reply=toggle(2,'reply','seen',l('אישור קריאה במענה','Read on reply'));
  const info=node('small','receiptHint');
  info.id='receiptHint';info.setAttribute('aria-live','polite');
  for(const b of [secret,reply])b.setAttribute('aria-describedby',info.id);
  function draw(){
   secret.setAttribute('aria-checked',String(!!(saved&1)));
   reply.setAttribute('aria-checked',String(!!(saved&2)));reply.disabled=incognito();
   info.textContent=incognito()?l('ג׳יני לא שולחת סימני הקלדה והקלטה או אישורי קריאה והשמעה, גם בקבוצות.','Genie hides your typing and recording activity and withholds read and play receipts, including in groups.'):
    saved&2?l('אישור קריאה נשלח רק אחרי מענה באותו ערוץ. אישורי השמעה כבויים.','Only a sent reply shares what you read on that channel. Play receipts stay off.'):
    l('אישורים משותפים לפי הגדרות השירות.','Receipt sharing follows each service’s settings.')
  }
  draw();return [secret,reply,info]
 }
 function leave(t){
  if(!visit||t!==visit)return;
  visit=null;revision++;sync()
 }
 function open(t){
  visit=t;revision++;sync();
  const finish=()=>{if(active!==t&&by('agentPanel')?.hidden!==false)leave(t)};
  try{
   const result=openRoom(t);
   Promise.resolve(result).then(finish,finish);
   notice(description());
   return result
  }catch(e){leave(t);throw e}
 }
 // Capture an immutable viewport boundary at send time. No delayed toggle,
 // failure, reaction or successful send to a sibling route may release it.
 function onReply(share){
  if(incognito()||!(saved&2)||!share)return;
  const generation=revision;
  return ()=>{if(generation===revision&&saved===2)return share()}
 }
 sync();
 return {incognito,protectedMode,description,controls,decorate,onReply,open,leave,leaveAgent(){if(visit?.peer)leave(visit)}}
})();
