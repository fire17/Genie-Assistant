// The status button owns the connection. Only its neighbouring switch
// changes Main. Neither the preview nor changing a default opens a thread.
function refreshSources(){
 chatInfo.querySelector('[data-source-list]')?.updateMain?.()
}
function channelCenter(body,focus){
 const title=l('הצגה בראשי כברירת מחדל','Show on Main by default');
 const preview=node('div','mainPreview'),list=node('div','sourceList');
 const main=btn(null,'mainPage',()=>inboxMain.select('main'));
 const headline=node('span','mainHeading'),icons=node('span','mainIcons');
 headline.append(iconEl('sourceHome'),node('bdi','',l('ראשי','Main')));
 main.append(headline,icons);main.setAttribute('aria-label',l('חזרה לראשי','Open Main'));
 const controls=new Map();
 for(const button of body.querySelectorAll('.feedItem[data-provider]')){
  const id=button.dataset.provider,name=button.querySelector('bdi').textContent;
  const row=node('div','sourceSetting'),toggle=btn(null,'mainSwitch',()=>{
   if(body.isConnected&&inboxMain.setDefault(id,!inboxMain.enabled(id))){
    body.updateMain();makeList()
   }
  });
  toggle.dataset.mainDefault=id;toggle.setAttribute('role','switch');
  toggle.setAttribute('aria-label',title+' · '+name);
  toggle.append(node('span'));
  row.append(button,toggle);list.append(row);controls.set(id,toggle)
 }
 function highlight(id){
  const toggle=controls.get(id);
  if(!toggle||!body.isConnected)return;
  const row=toggle.parentElement;
  row.scrollIntoView({block:'nearest',behavior:'instant'});
  toggle.focus({preventScroll:true});
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
   row.animate?.([{backgroundColor:'#97ffed46'},{backgroundColor:'transparent'}],{duration:850})
 }
 function side(id){
  const page=btn(null,'mainSide',()=>highlight(id));
  page.setAttribute('aria-label',labels[id]);page.append(icon(id));
  for(let i=0;i<3;i++)page.append(node('i'));
  return page
 }
 preview.append(side('whatsapp'),main,side('telegram'));
 const info=node('p','mainHint',l('לחיצה ארוכה על שיחה מאפשרת לבחור בנפרד. השינוי לא משפיע על החיבור או על הארכיון.',
  'Long-press a chat to choose individually. Connections and archives stay as they are.'));
 chatInfo.querySelector('.infoBar h2').append(node('span','mainSection',title));
 body.prepend(preview,info,list);
 body.updateMain=()=>{
  const enabled=[];
  for(const [id,toggle] of controls){
   const on=inboxMain.enabled(id);
   toggle.setAttribute('aria-checked',String(on));
   if(on)enabled.push(icon(id))
  }
  if(!enabled.length)enabled.push(node('span','',l('בחירה לפי שיחה','Individual chats')));
  icons.replaceChildren(...enabled)
 };
 body.updateMain();
 if(typeof focus==='string')highlight(focus)
}
