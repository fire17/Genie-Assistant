// This view observes the editor through its existing host. The thread field
// stays authoritative, including during a swipe or an in-flight revision.
const composePanel=(()=>{
 const layer=by('gcLayer'),card=by('gcSheet'),bar=by('dictationBar'),grip=by('gcGrip');
 const doc=by('gcDraft'),text=by('gcText'),log=by('gcHistory'),state=by('gcState');
 const read=by('gcRead'),talk=by('gcToggle'),change=by('streamReview');
 const ask=by('gcQuestion'),options=by('gcOptions'),viewport=window.visualViewport;
 const wave=by('gcWave'),ctx=wave.getContext('2d');
 const role={message:'הודעה',edit:'עריכה',correction:'תיקון',request:'בקשה'};
 const icons={message:'write',edit:'agents',correction:'restore',request:'gpSound'};
 let owner,progress=0,anim=0,drag=null,openingRect,questionId,prevFocus;
 let height=680,top=110,consumed=0,example=null;
 function put(n,value){if(n.textContent!==value)n.textContent=value}
 function icon(key,name){if(key.dataset.glyph!==name){key.innerHTML=graphic(name);key.dataset.glyph=name}}
 function gloss(el,content){
  if(content===el.dataset.raw)return;
  if(!el.hasAttribute('data-raw'))el.replaceChildren();
  el.dataset.raw=content;
  const parts=previewParts(content);
  for(let i=0;i<parts.length;i++){
   const s=parts[i],part=el.children[i]||el.appendChild(node('span'));
   if(part.dataset.kind!==s.kind)part.dataset.kind=s.kind;
   if(s.content.trim()){
    part.setAttribute('role','group');part.setAttribute('aria-label',role[s.kind]+' · '+s.content)
   }else{part.removeAttribute('role');part.removeAttribute('aria-label')}
   put(part,s.content)
  }
  while(el.children.length>parts.length)el.lastElementChild.remove()
 }
 // Keep common words outside the compact change, including emoji sequences.
 function diff(before,after){
  const pieces=s=>s.match(/[\p{L}\p{N}\p{M}]+|\s+|[^\p{L}\p{N}\p{M}\s]+/gu)||[];
  const a=pieces(before),b=pieces(after);let i=0,j=0;
  while(i<Math.min(a.length,b.length)&&a[i]===b[i])i++;
  while(i+j<Math.min(a.length,b.length)&&a.at(-1-j)===b.at(-1-j))j++;
  return [a.slice(i,a.length-j).join('').trim(),b.slice(i,b.length-j).join('').trim()]
 }
 function summary(e){
  const {action:a,before,after,status}=e;
  const roles=previewParts(e.caption).map(p=>p.kind);
  if(a==='typed')return ['עריכה ידנית','הטיוטה עודכנה מהמקלדת.','message','write'];
  if(a==='choice')return ['נבחר נוסח','הוחלה האפשרות שבחרת.','request','local'];
  if(a==='dismiss')return ['הנוסח נשמר','בחרת להשאיר את הטיוטה כפי שהיא.','request','local'];
  if(status==='manual')return ['הקלדה קיבלה עדיפות','הטיוטה השתנתה בזמן העיבוד. התוצאה המאוחרת לא הוחלה.','correction','write'];
  if(status==='failed'||a==='failed')return ['השינוי לא הוחל','לא התקבל שינוי תקין. אפשר לנסות שוב.','correction','restore'];
  if(status==='blocked')return ['הפעולה חסומה','ההרשאות לא מאפשרות את הפעולה.','request','gpLock'];
  if(a==='ask')return ['שאלת הבהרה',e.question||'דרוש עוד פרט.','request','bubble'];
  if(a==='read')return e.read?['הקראה בקול','נבחר קטע מתוך הטיוטה להקראה.','request']:['הקראה לא התחילה','לא נמצא קטע זמין להקראה.','request'];
  if(a==='stop_reading')return ['ההקראה נעצרה','הטקסט נשאר כפי שהיה.','request'];
  if(a==='finish')return ['סיום הכתיבה','הטיוטה נשארת לבדיקה. השליחה ידנית.','request','local'];
  if(a==='undo'||a==='redo')return [a==='undo'?'ביטול שינוי':'ביצוע חוזר',status==='empty'?'אין שינוי קודם זמין.':'הוחזרה גרסה קודמת מהיסטוריית העריכה.','edit','draftBack'];
  if(a==='stream_on'||a==='stream_off')return ['בקשת שינוי הגדרה','שינוי בהכתבה החיה דורש אישור נפרד.','request','gpWave'];
  if(before===after)return ['ללא שינוי','הנוסח הנוכחי נשמר.','message','local'];
  const [old,added]=diff(before,after);
  const repair=roles.includes('correction'),literal=literalDictation(e.caption);
  const why=e.selection?'רק הקטע שסימנת הוחלף.':literal?'הבקשה הוכתבה כטקסט להודעה.':repair?'התיקון הוחל על הטיוטה הקיימת.':old&&!added?'הקטע הוסר מהטיוטה.':old?'הנוסח הקודם הוחלף בטקסט החדש.':'הטקסט נוסף לטיוטה.';
  const emoji=/^\p{Extended_Pictographic}/u.test(added)&&(!old||/^[.,!?…]+$/.test(old));
  const title=emoji?'הוספת אימוג׳י':repair?'תיקון בנוסח':old&&!added?'מחיקת טקסט':old?'שינוי בנוסח':!before?'הכתבה חדשה':/^\p{Extended_Pictographic}/u.test(added)?'הוספת אימוג׳י':'תוספת לטיוטה';
  return [title+(a==='write_read'?' והקראה':''),why,repair?'correction':old||roles.includes('edit')?'edit':'message']
 }
 function entry(e){
  const details=node('details'),head=node('summary'),copy=node('div','gcSummary');
  const [title,why,kind,symbol]=summary(e);
  const mark=iconEl(symbol||icons[kind],'gcMark');mark.dataset.kind=kind;
  const sub=node('small'),[old,next]=diff(e.before,e.after);
  if(old||next){
   const omit=/^[.,!?…]+$/.test(old)&&/^\p{Extended_Pictographic}/u.test(next);
   const rtl=/[א-ת\u0600-\u06ff]/.test((old+next).match(/\p{L}/u)?.[0]||'');
   if(old&&!omit)sub.append(node('del','',old));
   if(old&&next&&!omit)sub.append(rtl?' ← ':' → ');
   if(next)sub.append(node('ins','',next));
   sub.dir=rtl?'rtl':'ltr'
  }else{sub.textContent=e.read||why;sub.dir='auto'}
  copy.append(node('b','',title),sub);
  const stamp=node('time','',e.time);stamp.dir='ltr';
  head.append(mark,copy,stamp);details.append(head);
  details.ontoggle=()=>{
   if(!details.open||details.children.length>1)return;
   const body=node('div','gcDetail');
   const add=(label,value,colored=false)=>{
    const part=node('p');part.dir='auto';
    if(colored)gloss(part,value);else part.textContent=value||'—';
    body.append(node('small','',label),part)
   };
   if(e.caption)add('מה נשמע',e.caption,true);
   add('מה קרה',why);
   if(e.before!==e.after){add('לפני',e.before);add('אחרי',e.after)}
   if(e.read)add('להקראה',e.read);
   if(e.suggestions?.length)add('אפשרויות שהוצעו',e.suggestions.join(' · '));
   if(e.ms!=null)add('זמן עריכה',e.ms+' ms');
   details.append(body);
   if(details.offsetTop<log.scrollTop||details.getBoundingClientRect().bottom>log.getBoundingClientRect().bottom)log.scrollTop+=Math.min(head.getBoundingClientRect().top-log.getBoundingClientRect().top,details.getBoundingClientRect().bottom-log.getBoundingClientRect().bottom)/(stage.offsetWidth/W)
  };
  return details
 }
 function add(d,event){
  if(!d||d!==dictate)return;
  const trail=d.trail??=[];
  const e={time:screenClock(),caption:'',...event};
  d.gcValue=e.after;
  const collapse=e.action==='typed'&&trail[0]?.action==='typed'&&performance.now()-d.lastInput<1200;
  if(collapse){e.before=trail.shift().before}
  if(e.action==='typed')d.lastInput=performance.now();
  trail.unshift(e);if(trail.length>100)trail.pop();
  if(owner===d){
   if(log.firstElementChild?.classList.contains('gcEmpty')||collapse)log.firstElementChild?.remove();
   const stay=log.scrollTop>8||!!log.querySelector('details[open]');
   const el=entry(e);log.prepend(el);
   if(log.children.length>100)log.lastElementChild.remove();
   if(stay&&!collapse)log.scrollTop+=el.offsetHeight;
   if(!stay&&!reduced.matches&&!collapse)el.animate([{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'none'}],{duration:200});
   by('gcCount').textContent=String(trail.length)
  }
 }
 function decision(d,job,m,status,after,question){
  const caption=geniePrefs.streaming()&&!d.streamUnavailable?job.caption:'';
  const e={action:m.action,before:job.draft,after,caption,status,question,selection:job.selection,read:d.reading?.text||'',ms:Math.round(performance.now()-job.started)};
  if(m.action==='ask'&&question&&status!=='manual'){
   e.suggestions=(m.options||[]).filter(s=>typeof s==='string'&&s.trim()&&s.length<=500&&s!==after);
   d.choice={...e,revision:d.editor.revision}
  }else d.choice=null;
  add(d,e)
 }
 function displayHistory(d){
  const list=d.trail||[];
  log.replaceChildren(...list.map(entry));log.scrollTop=0;
  if(!list.length)log.append(node('p','gcEmpty','כל שינוי יופיע כאן. לחיצה עליו תציג את שתי הגרסאות להשוואה.'));
  by('gcCount').textContent=String(list.length)
 }
 function refreshSelection(){
  const chosen=doc.selectionStart!==doc.selectionEnd;
  const show=by('gcReadScope');show.hidden=!chosen;
  if(chosen)put(show,'העריכה וההקראה יחולו על הקטע המסומן');
  read.setAttribute('aria-label',owner?.reading?'עצירת הקראה':chosen?'הקראת הקטע המסומן':'הקראת הטיוטה')
 }
 function selectDraft(){
  if(!owner)return;
  if(doc.value===draft.value)draft.setSelectionRange(doc.selectionStart,doc.selectionEnd,doc.selectionDirection);
  refreshSelection()
 }
 doc.onselect=doc.onkeyup=doc.onpointerup=doc.onblur=selectDraft;
 doc.addEventListener('selectionchange',selectDraft);
 function resizeDraft(){
  doc.style.height='auto';doc.style.height=(doc.scrollHeight+2)+'px'
 }
 doc.oninput=()=>{
  if(!owner||owner!==dictate)return;
  draft.value=doc.value;selectDraft();
  draft.dispatchEvent(new Event('input',{bubbles:true}));resizeDraft()
 };
 function manual(d){
  if(!d)return;
  const before=d.gcValue??'';
  if(before!==draft.value)add(d,{action:'typed',before,after:draft.value});
  d.choice=null
 }
 function choose(d,c,chosen){
  const w=d.editor;
  if(owner!==d||d!==dictate||d.choice!==c||w.busy||!w.clarification||w.revision!==c.revision||draft.value!==c.after||d.finishing)return;
  if(chosen!=null){
   // The exact replacement is visible on the button. This is a manual
   // draft change, never an instruction to a tool, contact or readback.
   const old=draft.value;
   const past=w.past;
   w.manual();w.past=[...past.slice(-19),old];w.host.replace(chosen);
   composeTrace.manual(active);
   add(d,{action:'choice',before:old,after:chosen})
  }else{
   w.clarification='';w.status='keep';
   add(d,{action:'dismiss',before:draft.value,after:draft.value})
  }
  d.choice=null;paintVoice()
 }
 function choiceLabel(c,result){
  const [removed,inserted]=diff(c.after,result);
  if(!inserted||inserted.length>30||removed.length>28||/\n/.test(removed))return result;
  return removed?removed+' → '+inserted:result
 }
 function question(d){
  const w=d.editor,c=d.choice;
  ask.hidden=!w.clarification||!!d.proposal||w.busy||!!d.finishing;
  if(ask.hidden){questionId=null;return}
  if(questionId===c&&c)return;
  questionId=c;ask.querySelector('strong').textContent=w.clarification;options.replaceChildren();
  const addOption=(s,fn)=>{const b=btn(s,'',fn);b.dir='auto';options.append(b)};
  if(c){
   // Only offer complete, inspectable alternatives within the original selection.
   const safe=c.suggestions.filter(s=>{
    if(s.length>120||s.includes('\n'))return false;
    if(!c.selection)return true;
    const [start,end]=c.selection,tail=c.after.slice(end);
    return s.startsWith(c.after.slice(0,start))&&s.endsWith(tail)&&s.length>=start+tail.length
   });
   for(const result of [...new Set(safe)].slice(0,3)){
    let label=choiceLabel(c,result);
    if(/[א-ת]/.test(label))label=label.replace(' → ',' ← ');
    addOption(label,()=>choose(d,c,result));
    options.lastChild.title=result;options.lastChild.setAttribute('aria-label',result)
   }
   if(!options.children.length&&c.after&&w.past.at(-1)&&w.past.at(-1).length<88&&!c.selection&&/previous|undo|קודם|לבטל/i.test(c.question)){
    const old=w.past.at(-1);addOption(old,()=>choose(d,c,old))
   }
  }
  const subject=c?.caption?.match(/(?:change|replace|תחליפי|תשני)(?: את)?\s+(.+?)\s+(?:to|with|ב|ל)(?:\s*[.…?!]*)$/iu)?.[1];
  const expected=subject&&subject.length<35&&draft.value.toLowerCase().includes(subject.toLowerCase())?subject:'';
  addOption(expected?'החלפת ״'+expected+'״':'עריכה ידנית',()=>{
   const range=c?.selection;
   const index=expected?draft.value.toLowerCase().indexOf(expected.toLowerCase()):-1;
   doc.focus({preventScroll:true});
   if(range)doc.setSelectionRange(...range);
   else if(index>=0)doc.setSelectionRange(index,index+expected.length);
   selectDraft()
  });
  if(c)addOption('להשאיר כמו שזה',()=>choose(d,c,null));
  by('gcContent').scrollTop=0
 }
 function paint(){
  const d=dictate;
  if(!d||owner!==d||layer.hidden)return;
  const w=d.editor;
  const mode=d.on||d.trail?.length||draft.value?'writing':'empty';
  if(card.dataset.mode!==mode){card.dataset.mode=mode;layout()}
  const available=d.on&&geniePrefs.streaming()&&!d.streamUnavailable;
  const recent=d.trail?.find(e=>e.caption);
  const current=available?w.caption:'';
  const caption=current||(!w.busy&&geniePrefs.streaming()&&!d.streamUnavailable?recent?.caption:'')||'';
  const reading=d.reading;
  card.dataset.on=String(d.on);card.dataset.reading=String(!!reading);
  put(state.querySelector('span'),by('dictTitle').textContent);
  text.toggleAttribute('data-caption',!!current&&!reading);
  text.toggleAttribute('data-playing',!!reading);
  const sample=mode==='empty'&&geniePrefs.streaming()&&!d.streamUnavailable;
  text.toggleAttribute('data-sample-text',sample);
  if(sample)gloss(text,'ניפגש בשש. לא, התכוונתי בשבע. תוסיפי לב ואז תקריאי לי.');
  else if(caption&&!reading){
   if(text.dataset.raw!==caption){gloss(text,caption);text.scrollTop=current?text.scrollHeight:0}
  }else{
   if(text.hasAttribute('data-raw'))text.replaceChildren();
   delete text.dataset.raw;
   put(text,reading?.text||(!d.on?d.review?'הטיוטה מוכנה לבדיקה. אפשר להמשיך או לחזור לצ׳אט.':'לחצו על המיקרופון כדי לכתוב ולערוך בקול.':
    !w.ready?'מתחברת לשיחה…':!available?'הכתבה חיה כבויה. הטיוטה תתעדכן בסוף המשפט.':w.busy?'מקשיבה…':'מה נכתוב?'))
  }
  by('gcLegend').hidden=!!reading||!geniePrefs.streaming()||d.streamUnavailable;
  if(doc.value!==draft.value){
   doc.value=draft.value;resizeDraft();doc.scrollTop=doc.scrollHeight;
   doc.setSelectionRange(draft.selectionStart,draft.selectionEnd);
   if(!reduced.matches&&document.activeElement!==doc)by('gcPaper').animate([{filter:'brightness(1.13)'},{filter:'brightness(1)'}],{duration:410})
  }
  refreshSelection();
  if(d.proposal&&!change.hidden){if(!by('gcSetting').contains(change)){by('gcSetting').append(change);by('gcContent').scrollTop=0}}
  else if(!bar.contains(change))by('dictHint').before(change);
  question(d);
  const action=d.finishing?'מסיימת…':d.on?'סיום הכתבה':d.review?'המשך הכתבה':'התחלת הכתבה';
  if(talk.dataset.label!==action){talk.dataset.label=action;talk.replaceChildren(iconEl(d.on?'stopVoice':'mic'),node('span','',action))}
  talk.disabled=!!d.finishing;
  read.disabled=by('dictRead').disabled||!d.on;
  icon(read,reading?'stopVoice':'gpSound');read.dataset.playing=String(!!reading);
  for(const key of ['Undo','Redo'])by('gc'+key).disabled=by('dict'+key).disabled;
  const replay=by('gcReplay');replay.hidden=!active?.compose?.id||!!example;
  if(!replay.hidden)replay.href='/compose#'+encodeURIComponent(active.compose.id)
 }
 function waveFrame(){
  if(layer.hidden)return;
  const h=wave.height,sy=screenCanvas.height-2.4*(H-Y)-h/2;
  ctx.clearRect(0,0,wave.width,h);
  ctx.drawImage(screenCanvas,0,sy,screenCanvas.width,h,0,0,wave.width,h)
 }
 function layout(){
  if(layer.hidden)return;
  const r=stage.getBoundingClientRect(),scale=stage.deviceLayout?.ratio||r.width/W;
  const y=viewport?.offsetTop||0;
  const device=stage.deviceLayout;
  const gap=device?.landscape&&device.typing?4:12;
  const high=device?device.head+gap:Math.max(48,(y-r.top)/scale+7);
  const low=device?device.height-device.foot-gap:Math.min(H-34,(y+(viewport?.height||innerHeight)-r.top)/scale-10);
  const avail=Math.max(device?.landscape?72:245,low-high);
  height=Math.min(owner&&!owner.on&&!owner.trail?.length&&!draft.value?558:680,avail);top=high+(avail-height)/2;
  card.style.height=height+'px';card.style.top=top+'px';card.toggleAttribute('data-short',height<498);
  card.toggleAttribute('data-flat',!!device?.landscape&&height<248);
  if(height<498&&document.activeElement===doc){
   const view=by('gcContent'),r=doc.getBoundingClientRect(),v=view.getBoundingClientRect();
   if(r.bottom>v.bottom-5)view.scrollTop+=(r.bottom-v.bottom+5)/scale
  }
  if(progress===1)resizeDraft()
 }
 function frame(p){
  progress=clamp(p);
  card.toggleAttribute('data-settled',progress===1);
  const f=progress,u=1-f,y=openingRect.y-top;
  const fromBottom=Math.max(0,height-openingRect.h);
  card.style.transform=f===1?'none':'translateY('+(y*u)+'px) scaleX('+(1+(openingRect.w/(stage.deviceLayout?.landscape?Math.min(640,stage.deviceLayout.width-28):362)-1)*u)+')';
  card.style.clipPath=f===1?'none':'inset(0 0 '+(fromBottom*u)+'px round '+(23+11*f)+'px)';
  card.style.transformOrigin='center top';
  card.style.opacity=String(clamp(f*4.6));
  by('gcShade').style.opacity=String(f);
  by('gcContent').style.opacity=String(clamp((f-.12)*1.6));
  by('gcDock').style.opacity=String(clamp((f-.58)*3));
  stage.style.setProperty('--gcOpen',String(clamp(f*3)))
 }
 function prepare(){
  if(!dictate||!active||bar.hidden)return false;
  if(!layer.hidden)return true;
  const d=owner=dictate;
  card.removeAttribute('data-settled');
  const r=stage.getBoundingClientRect(),b=bar.getBoundingClientRect(),scale=stage.deviceLayout?.ratio||r.width/W;
  openingRect={y:(b.top-r.top)/scale,h:b.height/scale,w:b.width/scale};
  prevFocus=document.activeElement;
  if(prevFocus===draft)draft.blur();
  layer.hidden=false;stage.dataset.gc='';
  const face=by('gcRecipient');face.replaceChildren();
  if(photos[active.id]){const image=node('img');image.src=photos[active.id];image.alt='';face.append(image)}
  put(by('gcName'),active.name);state.querySelector('small').hidden=!example;
  by('gcContent').scrollTop=0;
  displayHistory(d);layout();frame(0);paint();waveFrame();
  doc.setSelectionRange(draft.selectionStart,draft.selectionEnd);
  return true
 }
 function reset(){
  if(layer.hidden)return;
  cancelAnimationFrame(anim);drag=null;progress=0;owner=null;grip.setAttribute("aria-expanded","false");
  if(!bar.contains(change))by('dictHint').before(change);
  layer.hidden=true;stage.removeAttribute('data-gc');stage.style.removeProperty('--gcOpen');
  if(stage.classList.contains('in-chat'))glass.inert=false;
  line.inert=false;by('gesture').inert=false;
  doc.value='';text.replaceChildren();delete text.dataset.raw;log.replaceChildren();options.replaceChildren();questionId=null;
  by('gcReplay').removeAttribute('href');by('gcRecipient').replaceChildren();by('gcName').textContent='';
  if(prevFocus&&prevFocus!==draft&&prevFocus.isConnected&&prevFocus.closest('#dictationBar'))prevFocus.focus({preventScroll:true});
  else if(!bar.hidden)grip.focus({preventScroll:true});
  prevFocus=null
 }
 function move(open){
  if(layer.hidden&&(!open||!prepare()))return;
  cancelAnimationFrame(anim);
  if(!open)doc.blur();
  if(!open){
   const b=bar.getBoundingClientRect(),r=stage.getBoundingClientRect(),scale=stage.deviceLayout?.ratio||r.width/W;
   if(b.height&&scale)openingRect={y:(b.top-r.top)/scale,h:b.height/scale,w:b.width/scale}
  }
  grip.setAttribute('aria-expanded',String(open));
  const from=progress,to=+open,start=performance.now();
  const duration=reduced.matches?0:(open?390:320)*Math.sqrt(Math.abs(to-from));
  function update(now){
   const n=duration?clamp((now-start)/duration):1;
   frame(from+(to-from)*(1-(1-n)**3));
   if(n<1){anim=requestAnimationFrame(update);return}
   if(!open){reset();return}
   glass.inert=true;line.inert=true;
   if(!layer.contains(document.activeElement))card.focus({preventScroll:true});
   layout()
  }
  update(start)
 }
 function onDrag(el,up){
  el.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button>0||e.target.closest('button:not(#gcHandle,#gcGrip),textarea,a'))return;
   if(up&&!layer.hidden)return;
   e.target.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,start:e.clientY,x:e.clientX,t:performance.now(),up,el,held:false};
  });
  el.addEventListener('pointermove',e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const dy=(e.clientY-drag.start)*(up?-1:1),dx=Math.abs(e.clientX-drag.x);
   if(!drag.held){
    if(dy<6||dx>dy)return;
    if(!prepare())return;
    drag.held=true;cancelAnimationFrame(anim)
   }
   const delta=clamp(dy/(stage.getBoundingClientRect().height*.47));
   frame(up?delta:1-delta)
  });
  function end(e){
   if(!drag||e.pointerId!==drag.id)return;
   const d=drag;drag=null;if(!d.held)return;
   consumed=performance.now()+350;
   const dy=(e.clientY-d.start)*(up?-1:1);
   const go=e.type!=='pointercancel'&&(dy>55||dy>19&&dy/Math.max(1,performance.now()-d.t)>.27);
   move(go?up:!up)
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(name,end)
 }
 onDrag(bar,true);onDrag(by('gcHead'),false);
 grip.onclick=()=>{if(performance.now()>consumed)move(true)};
 by('dictTitle').onclick=grip.onclick;
 by('gcHandle').onclick=()=>{if(performance.now()>consumed)move(false)};
 by('gcFold').onclick=by('gcShade').onclick=()=>move(false);
 for(const v of [viewport,window])v?.addEventListener('resize',layout);
 stage.addEventListener('deviceviewport',layout);
 viewport?.addEventListener('scroll',layout);
 document.addEventListener('keydown',e=>{
  if(layer.hidden||stage.hasAttribute('data-ringing'))return;
  if(e.key==='Escape'){e.preventDefault();move(false)}
  if(e.key==='Tab'){
   const nodes=[...card.querySelectorAll('button:enabled,textarea,a[href],summary')].filter(n=>n.getClientRects().length);
   if(e.shiftKey&&document.activeElement===nodes[0]||!e.shiftKey&&document.activeElement===nodes.at(-1)){
    e.preventDefault();nodes[e.shiftKey?nodes.length-1:0].focus()
   }
  }
 },true);
 by('gcPencil').onclick=()=>doc.focus({preventScroll:true});
 talk.onclick=()=>{if(example)return example();enableDictation()};
 by('gcUndo').onclick=()=>by('dictUndo').click();
 by('gcRedo').onclick=()=>by('dictRedo').click();
 read.onclick=()=>{selectDraft();by('dictRead').click()};
 by('gcCapture').onclick=()=>{
  composeTrace.flush?.(active,draft.value);
  // A tap during a partial utterance belongs to that utterance, never
  // to whichever revision happened to be saved immediately before it.
  const job=Array.from(owner.editor.heard.values()).at(-1);
  let link=active?.compose;
  if(job){
   link=null;
   if(!example&&call?.archive&&!call.archiveError){
    link=job.capture??=new Promise(resolve=>{
     const timer=setTimeout(()=>resolve(null),32000);
     job.setCaptureStep=step=>{clearTimeout(timer);resolve(step)}
    })
   }
  }
  saveComposeImage(card,link,!!example)
 };
 if(request.get('compose')==='1')requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(!active){openMessages();jumpChat('maya')}
  if(active){if(!dictate)startDictation(active);move(true)}
 }));
 return {paint,move,reset,decision,manual,waveFrame,example(fn){example=fn},add,afterStop(d){
  if(owner===d&&d.review&&!example)move(false)
 }}
})();
