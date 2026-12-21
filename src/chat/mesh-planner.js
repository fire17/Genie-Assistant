// Standalone presentation and the phone use the same scenario model.
// These are hypothetical links, never observations or authority to transmit.
function meshExample(online,radio,bridge,local,reachable){
 if(online===2&&reachable)return 'ip';
 if(!radio)return 'wait';
 if(online!==1||local)return 'radio';
 return online===1&&bridge?'bridge':'wait'
}

function mountMeshPlanner(root,he,standalone=false){
 const t=(en,hebrew)=>he?hebrew:en;
 const el=(tag,cls,text)=>{
  const v=document.createElement(tag);if(cls)v.className=cls;
  if(text)v.textContent=text;
  return v
 };
 function button(label,fn){
  const b=el('button','',label);b.type='button';b.onclick=fn;return b
 }
 const onlineLabels=[t('Both online','שנינו ברשת'),t('One online','אחד ברשת'),t('Off-grid','בלי רשת')];
 const title={ip:'Genie Direct',radio:t('Local radio mesh','רשת רדיו מקומית'),bridge:t('Radio gateway','שער רדיו'),wait:t('No complete path','אין מסלול זמין')};
 const detail={
  ip:t('Use mobile data or Wi-Fi when the paired chat is reachable. Keep the radio free.',
   'אם השיחה הישירה זמינה, השתמשו ב־Genie Direct דרך רשת סלולרית או Wi-Fi וחסכו זמן שידור.'),
  radio:t('Two compatible radios can exchange short texts without mobile data. A relay may help if the radios are far apart.',
   'שני מכשירי רדיו תואמים יכולים להעביר הודעות קצרות ללא רשת סלולרית. ממסר יכול לעזור כשהמרחק גדול.'),
  bridge:t('A trusted gateway would carry a short message between mobile data and the other person’s radio. This needs separate consent.',
   'שער מהימן יוכל לגשר בין האינטרנט לרדיו של הצד השני. נדרשת הסכמה נפרדת.'),
  wait:t('Keep the message on your phone until a path becomes available.','שמרו את ההודעה בטלפון עד שיימצא מסלול.')
 };
 const icons={
  phone:'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM11 19h2',
  ip:'M6 18a4 4 0 0 1-1-7.9 7 7 0 0 1 13.6-1.6A4.8 4.8 0 0 1 18 18Z',
  radio:'M8 5a6 6 0 0 0 0 9m8-9a6 6 0 0 1 0 9M5 2a10 10 0 0 0 0 15M19 2a10 10 0 0 1 0 15M10 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M12 12l-3 10m3-10 3 10m-5-3h4',
  bridge:'M2 19h20M5 19V9m14 10V9M2 12l3-3q7 8 14 0l3 3M12 5V2m-3 5L7 5m8 2 2-2',
  wait:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5v5l3 2'
 };
 function station(name,label){
  const part=el('span','meshStation'),circle=el('span','meshCircle');
  // Only local constant SVG paths can enter this figure.
  circle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
  part.append(circle,el('span','',label));return part
 }
 let online=2,radio=true,bridge=false,local=false,reachable=true;
 const box=el('div','meshModel'),heading=el('div','meshHeading'),tabs=el('div','meshTabs');
 heading.append(el('strong','',t('Try a route','בדיקת מסלול')),el('small','',t('Simulation','הדמיה')));
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label',t('Mobile coverage','כיסוי סלולרי'));
 onlineLabels.forEach((label,i)=>tabs.append(button(label,()=>{online=2-i;draw()})));
 const graph=el('div','meshGraph'),explanation=el('div','meshExplanation'),flags=el('div','meshFlags');
 explanation.setAttribute('aria-live','polite');
 const toggle=(label,change)=>{
  const b=button(label,()=>{change();draw()});b.setAttribute('role','switch');
  b.append(el('span'));flags.append(b);return b
 };
 const radioFlag=toggle(t('Radio path available','יש מסלול רדיו'),()=>{radio=!radio});
 const bridgeFlag=toggle(t('Trusted gateway available','יש שער מהימן'),()=>{bridge=!bridge});
 const localFlag=toggle(t('Both people have radios','לשנינו יש מכשירי רדיו'),()=>{local=!local});
 const directFlag=toggle(t('Genie Direct reachable','חיבור ישיר זמין'),()=>{reachable=!reachable});
 function draw(){
  const route=meshExample(online,radio,bridge,local,reachable);
  box.dataset.route=route;
  [...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(online===2-i)));
  directFlag.hidden=online!==2;directFlag.setAttribute('aria-checked',String(reachable));
  localFlag.hidden=online!==1;localFlag.setAttribute('aria-checked',String(local));
  radioFlag.hidden=route==='ip';bridgeFlag.hidden=online!==1||local;bridgeFlag.disabled=!radio;
  radioFlag.setAttribute('aria-checked',String(radio));bridgeFlag.setAttribute('aria-checked',String(bridge));
  const left=station('phone',route==='ip'||(online===1&&!local)?t('Mobile','סלולר'):t('My radio','הרדיו שלי'));
  const right=station('phone',route==='ip'?t('Mobile','סלולר'):t('Their radio','רדיו היעד'));
  const center=station(route,{ip:t('Internet','אינטרנט'),bridge:t('Gateway','שער'),radio:'LoRa',wait:t('Gap','אין חיבור')}[route]);
  graph.replaceChildren(left,el('i'),center,el('i'),right);
  explanation.replaceChildren(el('strong','',title[route]),el('p','',route==='wait'&&radio?
   t('Use a trusted gateway with internet and radio coverage, or give both people compatible radios.',
    'אפשר להשתמש בשער מהימן עם חיבור לאינטרנט ולרדיו, או לצייד את שני הצדדים במכשירי רדיו תואמים.'):detail[route]))
 }
 box.append(heading,tabs,graph,explanation,flags);draw();
 const note=el('div','meshNote'),label=el('label','meshLabel'),input=el('textarea');
 input.rows=2;input.dir='auto';input.autocomplete='off';input.spellcheck=false;
 input.placeholder=t('Meet at the north gate at 18:00','ניפגש בשער הצפוני בשש');
 const count=el('output'),caption=el('span');
 caption.append(el('strong','',t('Short message','הודעה קצרה')),count);
 label.append(caption,input);
 const status=el('p','meshStatus'),controls=el('div','meshActions');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const limit=120,encoder=new TextEncoder();
 const copy=button(t('Copy text','העתקת טקסט'),async()=>{
  const text=input.value;
  try{
   await navigator.clipboard.writeText(text);
   if(input.value===text)status.textContent=t('Copied. Paste into your radio app and choose the recipient there.','הטקסט הועתק. הדביקו באפליקציית הרדיו ובחרו שם את הנמען.')
  }catch{
   if(input.value!==text||!input.isConnected)return;
   input.focus();input.select();
   status.textContent=t('Use the system Copy command for the selected text.','השתמשו בפעולת ההעתקה של המכשיר לטקסט המסומן.')
  }
 });
 controls.append(copy);
 if(typeof navigator.share==='function'){
  controls.append(button(t('Share…','שיתוף…'),async()=>{
   const text=input.value;
   try{
    await navigator.share({text});
    if(input.value===text)status.textContent=t('Check the receiving app to confirm delivery.','בדקו באפליקציית היעד אם ההודעה הגיעה.')
   }catch(error){
    if(error.name!=='AbortError'&&input.value===text)status.textContent=t('Share unavailable. Try Copy text.','השיתוף לא זמין. אפשר להעתיק את הטקסט.')
   }
  }))
 }
 function measure(){
  const bytes=encoder.encode(input.value).length,tooLong=bytes>limit;
  count.textContent=he?bytes+' מתוך '+limit+' בתים':bytes+' / '+limit+' bytes';
  note.classList.toggle('meshOver',tooLong);
  for(const b of controls.children)b.disabled=!input.value.trim()||tooLong;
  status.textContent=tooLong?t('Shorten by at least '+(bytes-limit)+' bytes. Nothing will be cut automatically.',
   'יש לקצר לפחות ב־'+(bytes-limit)+' בתים. הטקסט לא ייחתך אוטומטית.'):
   t('120 UTF-8 bytes is a planning target. Your radio app checks the final size.','היעד לתכנון הוא 120 בתים ב־UTF-8. אפליקציית הרדיו תבדוק את הגודל הסופי.')
 }
 input.addEventListener('input',measure);
 note.append(label,status,controls,el('p','meshFoot',standalone?'This is a simulation. Copy or share only non-sensitive information.':t('No radio connection here. Text clears on Back. Copy or share only non-sensitive information.',
  'אין חיבור לרדיו במסך זה. הטקסט נמחק ביציאה מהמסך. העתיקו או שתפו רק מידע שאינו רגיש.')));
 root.append(box,note);measure()
}
