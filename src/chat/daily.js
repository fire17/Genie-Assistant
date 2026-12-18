// Shared command surface. Text, voice tools and the home-screen shortcuts all use this router.
const quickSheet=by('utilities'),askField=by('quickText');
const dailyLabels={settings:'הגדרות ג׳יני',actions:'ג׳יני',agenda:'היומן שלי',timer:'טיימר',alarm:'שעון מעורר',event:'אירוע ביומן',reminder:'תזכורת',message:'כתיבה קולית חכמה',weather:'מזג האוויר',app:'פתיחת אפליקציה',calculator:'מחשבון'};
let visibleTool='',currentCommand=0,awaitingContact='',lastQuestion='',toastTimeout,dictate=null;
Object.assign(lineArt,{
 event:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 14h3m4 0h1M8 17h1',
 alarm:'M21 13a9 9 0 1 0-18 0 9 9 0 0 0 18 0ZM12 8v5l3 2M2 6l4-4m12 0 4 4M7 20l-2 2m12-2 2 2',
 timer:'M20.8 13.6a8.8 8.8 0 1 1-17.6 0 8.8 8.8 0 1 1 17.6 0ZM10 2h4m-2 0v3m6 2 2-2m-8 9 4-4',
 reminder:'M4 17q2-3 2-7a6 6 0 0 1 12 0q0 4 2 7ZM10 20a2.3 2.3 0 0 0 4 0M12 2v2',
 weather:'M7 14a5.4 5.4 0 1 1 9-5M11 1v1M4 4l1 1M18 4l-1 1M1.5 11H3m4 9a3 3 0 1 1 1-6 5.5 5.5 0 0 1 10.5-1A3.6 3.6 0 1 1 19 20Z',
 calculator:'M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm2 4h8v3H8zM8 13h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1m3.9 0h.1',
 gridOpen:'M3 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2ZM14 5q0-2 2-2h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2ZM3 16q0-2 2-2h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2Zm11 1.5h7m-3.5-3.5v7',
 northeast:'M5 19 19 5M7 5h12v12',
 stopVoice:'M7 6h10q1 0 1 1v10q0 1-1 1H7q-1 0-1-1V7q0-1 1-1Z'
});
by('quickSchedule').innerHTML=graphic('event');
function phoneToast(text){
 const n=by('phoneToast');clearTimeout(toastTimeout);
 n.textContent=text;n.hidden=false;toastTimeout=setTimeout(()=>n.hidden=true,3400)
}
function syncVoiceScreen(){
 const s=call;if(s?.kind!=='live'||!s.ready||s.ws.readyState!==1)return;
 const view=scheduleState().kind||visibleTool||(active?'thread':stage.classList.contains('in-chat')?tab:'home');
 const state=scheduleState();
 s.ws.send(JSON.stringify({type:'screen',view,waiting:state.pending&&state.kind===view,dictate:dictate?.on?dictate.key:'',writer:!!dictate?.on,language:dictate?.on?dictate.language:undefined,streaming:!!dictate?.on&&geniePrefs.streaming()&&!dictate.streamUnavailable}));
 if(dictate?.on&&!dictate.editor.ready&&!dictate.connectTimer){
  const d=dictate;
  d.connectTimer=setTimeout(()=>{
   if(dictate===d&&d.on&&!d.editor.ready){stop();phoneToast('הכתיבה החכמה לא זמינה בחיבור הזה. הטיוטה נשמרה.')}
  },3400)
 }
}
// Keep short revisions legible, including a Hebrew draft with English names.
// Compare whole tokens so an emoji sequence never gets split at a code unit.
function paintRevision(note,w){
 if(w.status!=='updated'||w.busy||!w.past.at(-1)||!draft.value)return false;
 const before=w.past.at(-1).trim().split(/\s+/),after=draft.value.trim().split(/\s+/);
 let i=0,j=0;
 while(i<Math.min(before.length,after.length)&&before[i]===after[i])i++;
 while(i+j<Math.min(before.length,after.length)&&before.at(-1-j)===after.at(-1-j))j++;
 const old=before.slice(i,before.length-j).join(' '),fresh=after.slice(i,after.length-j).join(' ');
 if(!old||!fresh||old.length+fresh.length>40)return false;
 const diff=node('span','draftDiff');
 const from=node('bdi','',old),to=node('bdi','',fresh);
 const arrow=node('span','','→');arrow.setAttribute('aria-hidden','true');
 const rtl=/[א-ת\u0600-\u06ff]/.test(draft.value.match(/\p{L}/u)?.[0]||'');
 diff.dir=rtl?'rtl':'ltr';arrow.dir='ltr';if(rtl)arrow.textContent='←';
 diff.append(from,arrow,to);
 note.replaceChildren(diff);return true
}
function paintVoice(){
 const speaking=call?.kind==='live';
 const key=by('quickVoice');key.setAttribute('aria-pressed',speaking);
 key.setAttribute('aria-label',speaking?'סיום שיחה':'שיחה קולית');
 key.innerHTML=graphic(speaking?'stopVoice':'mic');
 if(!dictate)return;
 const {on,editor:w,finishing,review}=dictate;
 const bar=by('dictationBar'),start=by('dictButton'),note=by('dictHint');
 const status={blocked:'פעולות בקול כבויות בהגדרות.',stopped:'ההקראה נעצרה',emptyDraft:'אין עדיין טקסט להקראה.',noPassage:'איזה חלק להקריא? אפשר גם לסמן טקסט.',manual:'השינוי שהקלדת נשמר. אפשר לבקש שוב.',failed:'העריכה לא הצליחה. אפשר לנסות שוב.',empty:'אין עוד שינויים בכיוון הזה',keep:'הטיוטה נשארה כמו שהיא',undo:'השינוי בוטל',redo:'השינוי הוחזר'};
 const title=dictate.reading?(dictate.reading.started?'מקריאה':'מכינה הקראה…'):finishing?'מסיימת…':!on?review?'הטיוטה מוכנה':'כתיבה חכמה':
  !w.ready?'מתחברת…':w.current?'עורכת…':w.clarification?'שאלה קצרה':'מקשיבה';
 const example=draft.value?'למשל ״תקצרי קצת ותוסיפי לב אדום״':'״ניפגש בשש… בעצם בשבע, ותוסיפי לב״';
 by('dictTitle').textContent=title;
 const streaming=on&&geniePrefs.streaming()&&!dictate.streamUnavailable;
 const read=by('dictRead'),reading=dictate.reading;
 read.hidden=!on;
 read.disabled=!!finishing||!w.ready||(!reading&&(!draft.value.trim()||w.busy));
 const readLabel=reading?'עצירת הקראה':draft.selectionStart!==draft.selectionEnd?'הקראת הקטע המסומן':'הקראת הטיוטה';
 read.title=readLabel;read.setAttribute('aria-label',readLabel);
 if(read.dataset.playing!==String(!!reading)){
  read.dataset.playing=String(!!reading);read.innerHTML=graphic(reading?'stopVoice':'gpSound')
 }
 const showStream=streaming&&!!w.caption&&!reading;
 updatePreview(showStream?w.caption:'');
 by('streamKey').hidden=!showStream;
 note.hidden=showStream||!!dictate.proposal;
 const hint=reading?.text||w.caption||w.clarification||status[w.status]||
  (finishing?'שומרת את השינוי האחרון':!on&&review?'אפשר לערוך, להמשיך או לשלוח בלחיצה':
   w.busy?'מקשיבה למילים שלך…':w.status==='updated'?'אפשר לבקש ״תקריאי את המשפט האחרון״':streaming?'הכתבה חיה · הנחיות לעריכה יסומנו בצבע':example);
 if(!note.hidden&&(reading||!paintRevision(note,w))&&note.textContent!==hint){note.textContent=hint;note.scrollTop=reading?0:note.scrollHeight}
 start.textContent=on?'סיום':review?'המשך':'התחלה';
 start.disabled=!!finishing;
 by('dictUndo').disabled=!w.past.length||!!finishing;
 by('dictRedo').disabled=!w.future.length||!!finishing;
 bar.dataset.on=String(on);bar.dataset.busy=String(!!w.current);
 bar.dataset.heard=String(!!w.caption||!!w.clarification);
 by('record').disabled=on;by('send').disabled=on||(!draft.value.trim()&&!previewURL);
 composePanel.paint()
}
function voiceReady(){syncVoiceScreen();paintVoice()}
function clearWriter(d){
 haltReading(d);dismissStreamProposal(d);
 clearTimeout(d.connectTimer);clearTimeout(d.drain);clearTimeout(d.timeout);
 d.connectTimer=null;d.finishing=false;d.drained=false;d.on=false;d.key='';
 const failed=d.editor.status==='failed'||d.editor.busy;
 d.editor.reset();if(failed)d.editor.status='failed'
}
function onVoiceClosed(error){
 if(dictate){clearWriter(dictate);dictate.review=!!draft.value.trim();saveChat();if(!error)composePanel.afterStop(dictate)}
 paintVoice();
 if(error)phoneToast(errors[error]||errors.connection)
}
function endDictation(){
 if(!dictate)return;
 composePanel.reset();
 const liveNow=dictate.on&&call?.kind==='live';
 clearWriter(dictate);
 dictate=null;by('dictationBar').hidden=true;draft.placeholder='הודעה';updateDraft();saveChat();
 if(liveNow)stop();paintVoice()
}
function finishWriting(){
 const d=dictate,s=call;
 if(!d?.on||!s?.ws||(!s.ready&&!s.queue.length))return stop();
 if(d.finishing)return;
 haltReading(d);dismissStreamProposal(d);d.finishing=s.finishWriting=true;
 // Stop accepting microphone frames now, but let the last phrase reach VAD.
 const drain=()=>{
  if(d!==dictate||call!==s||!d.on)return;
  if(!s.ready||!d.editor.ready||s.queue.length){d.drain=setTimeout(drain,40);return}
  s.ws.send(JSON.stringify({type:'finish_writing',key:d.key}));
  d.drain=setTimeout(()=>{d.drained=true;if(!d.editor.busy)stop()},1100)
 };
 d.timeout=setTimeout(()=>{if(d===dictate&&s===call)stop()},24000);
 drain();paintVoice()
}
function enableDictation(){
 if(!dictate)return;
 if(dictate.on)return finishWriting();
 if(testing||voiceNote){phoneToast('יש לסיים את הבדיקה או ההקלטה קודם.');return}
 if(call&&call.kind!=='live')stop(null,true);
 dictate.editor.reset();dictate.language=geniePrefs.previewLanguage(draft.value);dictate.on=true;dictate.key=crypto.randomUUID();
 if(call?.kind==='live')syncVoiceScreen();else toggle('live');
 if(!call)clearWriter(dictate);
 paintVoice()
}
function startDictation(t,body='',listen=false){
 if(!t||active!==t||window.chatFeeds?.external())return;
 if(dictate&&dictate.on&&dictate.id===t.id)return;
 if(dictate)endDictation();
 const before=draft.value;
 if(body){
  const combined=[before.trimEnd(),body].filter(Boolean).join(' ');
  if(combined.length<=draft.maxLength){draft.value=combined;t.voiceDraft=true}
  else phoneToast('הטקסט ארוך מדי. הטיוטה המקורית נשמרה.')
 }
 updateDraft();saveChat();hideEmojis();
 const d=dictate={id:t.id,on:false,key:'',gcValue:draft.value};
 d.editor=new VoiceWriter({
  preview:composeTrace.preview,trace:(...args)=>{
   composeTrace.voice(t,...args);
   composePanel.decision(d,...args)
  },travel:(before,after,action)=>{
   composeTrace.travel(t,before,after,action);
   composePanel.add(d,{before,after,action})
  },
  reading:()=>!!d.reading,stopReading:()=>haltReading(d),
  readBack:text=>speakPassage(d,text),streamOption:on=>proposeStream(d,on),
  limit:draft.maxLength,read:()=>draft.value,
  selection:()=>draft.selectionStart===draft.selectionEnd?null:[draft.selectionStart,draft.selectionEnd],
  replace(text){
   if(dictate!==d||active!==t)return;
   draft.value=text;t.voiceDraft=!!text;
   updateDraft();saveChat();draft.scrollTop=draft.scrollHeight;
   if(!reduced.matches)by('messageField').animate([
    {boxShadow:'inset 0 0 0 1px #affff8,0 0 16px #8affec44',backgroundColor:'#a5ffff32'},
    {boxShadow:'inset 0 0 0 1px #ffffff24,0 0 0 #8affec00'}
   ],{duration:650,easing:'ease-out'})
  },
  post(message){if(d===dictate&&d.on&&call?.ws?.readyState===1)call.ws.send(JSON.stringify({...message,key:d.key}))},
  render(){
   if(dictate!==d)return;
   if(d.drained&&!d.editor.busy)return stop();
   paintVoice()
  },finish:finishWriting
 });
 if(before!==draft.value)d.editor.past.push(before);
 d.streamUnavailable=false;
 draft.placeholder='מה לכתוב?';
 by('dictationBar').hidden=false;
 stream.scrollTop=stream.scrollHeight;
 if(call?.kind==='live'||listen)enableDictation();else paintVoice()
}
function receiveWords(s,m){
 if(s!==call||!dictate?.on||m.key!==dictate.key||active?.id!==dictate.id)return;
 if(m.type==='stream_unavailable'){
  dictate.streamUnavailable=true;paintVoice();phoneToast('הכתבה חיה לא זמינה כרגע. הכתיבה תמשיך אחרי הפסקה בדיבור.');return
 }
 if(m.type==='read_audio'||m.type==='read_end')return receiveReading(s,dictate,m);
 if(m.type==='writing_start')dismissStreamProposal(dictate);
 dictate.editor.receive(m)
}
by('dictClose').onclick=endDictation;by('dictButton').onclick=enableDictation;
by('dictUndo').onclick=()=>dictate?.editor.travel(false);
by('dictRedo').onclick=()=>dictate?.editor.travel(true);
by('sendForm').addEventListener('submit',e=>{if(dictate?.on){e.preventDefault();e.stopImmediatePropagation();phoneToast('יש לסיים את הכתיבה הקולית לפני השליחה.')}},true);
draft.addEventListener('input',()=>{
 composeTrace.manual(active);
 if(!draft.value&&active)active.voiceDraft=false;
 if(dictate){dismissStreamProposal(dictate);composePanel.manual(dictate);dictate.editor.manual();saveChat()}
});
function hideUtilities(){
 if(!visibleTool)return;
 releaseWidget();
 currentCommand++;
 by('utilityHost').replaceChildren();
 quickSheet.hidden=true;floatLayer.hidden=true;floatPill.hidden=true;floatLayer.removeAttribute('data-mini');
 visibleTool='';lastQuestion='';awaitingContact='';stage.removeAttribute('data-widget');
 setLift(0);updateLine();syncVoiceScreen()
}
function exitUtilities(){hideUtilities();line.focus({preventScroll:true})}
function quickBack(){if(visibleTool==='actions')exitUtilities();else runQuick({kind:'actions'})}
function launchSheet(kind){
 if(dictate)endDictation();
 if(!panel.hidden)setPanel(false);
 if(main.classList.contains('closeup'))setScale(false);
 if(!visibleTool)focusPhone();
 if(visibleTool!==kind)lastQuestion='';
 hideMenu();hideEmojis();by('picture').hidden=true;by('notice').hidden=true;
 page.querySelectorAll('video').forEach(v=>v.pause());
 setLift(0);
 visibleTool=kind;stage.dataset.widget=kind;floatLayer.dataset.tool=kind;
 restoreFloat(false);updateLine();
 by('quickTitle').textContent=dailyLabels[kind]||'ג׳יני';
 by('quickBack').hidden=kind==='actions';
 by('quickChat').hidden=kind!=='actions';
 by('quickSchedule').hidden=kind==='agenda';
 askField.value='';askField.placeholder=kind==='actions'?'מה לעשות בשבילך?':kind==='message'?'שם איש הקשר':kind==='weather'?'מקום, יום או שעה…':'הקלדה או תיקון…';
 by('quickSend').disabled=true;
 const host=node('div','scroll');host.id='utilityHost';by('utilityHost').replaceWith(host);
 beginWidget(host,kind);paintVoice();syncVoiceScreen();return host
}
const quickExamples=[
 ['settings','הגדרות ג׳יני','קול, מראה והרשאות'],
 ['event','תקבעי פגישה עם דנה מחר','אירוע שחסרה בו שעה'],
 ['weather','מה מזג האוויר בפריז מחר ב־16:00?','תחזית לשעה מסוימת'],
 ['bubble','אני רוצה לשלוח הודעה ליונתן','כתיבה ועריכה בקול'],
 ['alarm','תעירי אותי בעוד חצי שעה','שעון יחסי']
];
function quickHome(host){
 const grid=node('div','qGrid');
 for(const [key,icon,color] of [['event','event','#9affeb'],['alarm','alarm','#ffd1af'],['timer','timer','#c9b6ff'],['weather','weather','#91d9ff'],['reminder','reminder','#ffbcd8'],['message','bubble','#9ef1cd'],['agenda','event','#aec9ff'],['calculator','calculator','#ffe1ba'],['app','gridOpen','#d6baff']]){
  const b=btn(null,'qTile',()=>runQuick({kind:key,openDial:key==='alarm',...(['alarm','timer','reminder'].includes(key)?{action:'list'}:key==='event'?{action:'new'}:{})}));
  b.dataset.quick=key;b.style.setProperty('--qc',color);
  b.append(iconEl(icon),node('span','',key==='event'?'פגישה':key==='message'?'הודעה':key==='app'?'אפליקציות':dailyLabels[key]));
  grid.append(b)
 }
 host.append(grid);const row=node('div','qRail');host.append(row);
 for(const [icon,text,title] of quickExamples){
  const b=btn(null,'qExample',()=>typedQuick(text));b.title=title;
  b.append(iconEl(icon),node('span','',text),iconEl('next'));row.append(b)
 }
 const catalog=node('a','qCatalog','כל היכולות והרעיונות');
 catalog.href=location.protocol==='file:'?'../Ginie-Capabilities.html':'/capabilities';catalog.target='_blank';catalog.rel='noopener';
 catalog.append(iconEl('northeast'));row.append(catalog);
 return {status:'shown',summary:'מסך הפעולות פתוח'}
}
