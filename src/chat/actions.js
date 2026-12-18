const scheduling=['event','agenda','alarm','timer','reminder'];
const appLinks=[
 ['maps','מפות','https://maps.google.com/'],['youtube','YouTube','https://www.youtube.com/'],['spotify','Spotify','https://open.spotify.com/'],['gmail','Gmail','https://mail.google.com/'],['google','Google','https://www.google.com/']
];
// Resolve a request to browse before considering generic app shortcuts.
 // A title, dictation or edit mentioning another app is never a navigation request.
function browseKind(value){
 const t=String(value||'').toLowerCase().replace(/[\u0591-\u05bd׳״'’.,?!]/gu,'').replace(/\s+/g,' ').trim();
 if(!t||/(?:^| )(?:cancel|delete|remove|set|create|edit|add|pause|resume|stop|new|snooze|send|write|schedule a|dont|אל|לא|חדש[ה]?|ת?בטל[י]?|ל[קכ]בוע|ת?קבעי?|תוסיף|תוסיפי|להוסיף|תזכירי?|תעירי?|לשלוח|לכתוב)(?: |$)/u.test(t))return;
 const ask=/(?:^| )(?:ת?פתחי?|נפתח|לפתוח|להיכנס|ניכנס|תראי|תראה|תציגי?|הצג|אילו|איזה|מה יש|open|show|see|view|list|check|what(?:s)?|display)(?: |$)/.test(t);
 if(!ask&&!/^(?:(?:my|the) )?(?:calendar|alarms|reminders|timers|agenda|ה?ק[א]?ל[א]?נדר|ה?יומן|ה?שעונים(?: ה?מעוררים)?|ה?תזכורות|ה?טיימרים)(?: שלי)?$/.test(t))return;
 if(/(?:^| )(?:ה?ק[א]?ל[א]?נדר|ה?יומן|calendar|agenda)(?: |$)/.test(t))return 'agenda';
 if(/(?:^| )(?:ה?שעונים(?: ה?מעוררים)?|ה?שעון ה?מעורר|alarms?)(?: |$)/.test(t))return 'alarm';
 if(/(?:^| )(?:ה?תזכורות|reminders)(?: |$)/.test(t))return 'reminder';
 if(/(?:^| )(?:ה?טיימרים|timers)(?: |$)/.test(t))return 'timer';
 if(/(?:^| )(?:ה?צט|ה?צאט|ה?הודעות|chats?|messages)$/.test(t))return 'messages'
}
function detectApp(text){
 const list=[
  ['messages',/הודעות|ווטסאפ|וואטסאפ|צ.אט|messages|whats\s*app|chats?/i],
  ['agents',/סוכנים|agents/i],['projects',/פרויקטים|projects/i],['wishes',/משאלות|wishes/i],
  ['calls',/שיחות|calls/i],['library',/גלריה|תמונות|ספרי[יה]|gallery|photos|library/i],
  ['calculator',/מחשבון|calculator/i],['packing',/רשימת ציוד|אורזים|packing/i],
  ['agenda',/יומן|ק[א]?ל[א]?נדר|calendar|agenda/i],['alarm',/שעון|שעונים|alarm|clock/i],['apps',/אפליקציות|apps/i],
  ['settings',/הגדרות|settings/i],['home',/מסך הבית|home/i],['actions',/ג.יני|פעולות|genie|actions/i],
  ['weather',/מזג|weather/i],['timer',/טיימר|timer/i],['reminder',/תזכורות|reminders/i]
 ];
 return list.find(([,r])=>r.test(text))?.[0]
}
function recipientQuery(text){
 return text.replace(/^.*?(?:הודעה|הודעות|מסרון|צ[׳']?אט|שיחה|הכתב[הת]?|\b(?:message|text|chat|whatsapp)\b)\s*(?:חדשה\s*)?(?:(?:אל|עם|בשביל|לכבוד|to|with)\s+|ל(?=[א-ת]))?/iu,'').replace(/[?.!]|בבקשה|please/gi,'').trim()
}
function composeTo(args){
 const q=String(args.recipient||recipientQuery(args.text||'')).trim().slice(0,85);
 const normalize=x=>x.toLowerCase().replace(/[׳'’"״,.?!]/gu,'').trim().replace(/^(?:jonathan|jonatan|yonatan|yonathan|יהונתן)(?:\s+barak)?$/i,'יונתן');
 const aliases={maya:'מאיה',daniel:'דניאל',noa:'נועה',tamar:'תמר',ella:'יעל',yoni:'יונתן'};
 let name=aliases[normalize(q)]||normalize(q);
 const persons=chats.filter(c=>!c.agent&&!c.group);
 let options=persons.filter(t=>normalize(t.name)===name);
 if(!options.length)options=persons.filter(t=>normalize(t.name).split(' ').includes(name));
 if(!options.length)options=persons.filter(t=>normalize(t.name).includes(name));
 const body=String(args.body||awaitingContact||'').slice(0,5800);
 const open=t=>{
  awaitingContact='';
  if(active!==t||visibleTool||tab!=='chat'){openMessages();jumpChat(t.id)}
  startDictation(t,body);
  return {status:'draft',summary:'הצ׳אט לדוגמה עם '+t.name+' נפתח. '+(body?'הטקסט בטיוטה לעריכה.':'שאלי מה לכתוב.')+' אין שליחה אוטומטית.'}
 };
 if(q==='@current'&&args.spoken&&active&&tab==='chat'&&!visibleTool)return open(active);
 if(name&&options.length===1&&(normalize(options[0].name)===name||normalize(options[0].name).split(' ').includes(name)))return open(options[0]);
 const host=launchSheet('message');awaitingContact=body;
 const question=!name?'למי לכתוב?':options.length?'למי התכוונת?':'אין התאמה. למי לכתוב?';
 host.append(node('h3','askPerson',question));
 for(const t of options.length?options:persons){
  const b=btn(null,'quickPerson',()=>open(t));b.append(avatar(t),node('strong','',t.name),iconEl('mic'));host.append(b)
 }
 addFilter(host,'.quickPerson','חיפוש אנשי קשר');
 return {status:'needs_recipient',summary:question}
}
function addFilter(host,selector,placeholder){
 const wrap=node('label','pickerSearch'),input=node('input'),rows=[...host.querySelectorAll(selector)];
 if(rows.length<2)return;
 input.type='search';input.placeholder=placeholder;input.dir='auto';input.setAttribute('aria-label',placeholder);
 wrap.append(iconEl('search'),input);host.querySelector('.askPerson').after(wrap);
 const empty=node('p','taskNote','לא נמצאו תוצאות');empty.hidden=true;host.append(empty);
 input.oninput=()=>{
  const term=input.value.trim().toLowerCase();
  for(const el of rows)el.hidden=!el.textContent.toLowerCase().includes(term);
  empty.hidden=rows.some(el=>!el.hidden)
 }
}
function appOptions(host,query){
 const key=appLinks.find(([id,name])=>query.toLowerCase().includes(id)||query.includes(name)||id==='maps'&&/מפות|מפס/.test(query)||id==='youtube'&&/יוטיוב/.test(query)||id==='spotify'&&/ספוטיפיי/.test(query));
 host.append(node('h3','askPerson',key?'פתיחה בדפדפן':'קיצורים לאפליקציות'));
 for(const [,name,href] of key?[key]:appLinks){
  const a=node('a','externalApp',name);a.prepend(node('span','appLetter',name.charAt(0)));a.append(iconEl('northeast'));a.href=href;a.target='_blank';a.rel='noopener noreferrer';host.append(a)
 }
 addFilter(host,'.externalApp','חיפוש אפליקציה');
 host.append(node('p','taskNote','הקישורים נפתחים בלחיצה. גישה ישירה לאפליקציות מותקנות דורשת חיבור למערכת הטלפון.'));
 return {status:key?'link_ready':'unsupported',summary:key?'אפשר לפתוח את '+key[1]+' בלחיצה על הקישור.':'אין גישה לאפליקציה המותקנת. מוצגים קיצורים זמינים.'}
}
function ordinaryCalculator(host){
 const side=node('div','qMath'),out=node('output','','0');out.dir='ltr';side.append(out);
 let left=null,op='',entry='0',clean=false;
 const calc=()=>{const v=Number(entry);return op==='+'?left+v:op==='−'?left-v:op==='×'?left*v:op==='÷'?left/v:v};
 const trail=node('section','calcTrail'),recent=[];trail.dir='ltr';trail.hidden=true;side.append(trail);
 function historyRow(){
  trail.replaceChildren();trail.hidden=!recent.length;
  for(const r of recent)trail.append(btn(r.label,'',()=>{
   entry=r.value;left=null;op='';clean=true;out.value=entry
  }));
  if(recent.length)trail.prepend(btn('ניקוי','',()=>{recent.length=0;historyRow()}));
  trail.scrollLeft=0
 }
 function key(k){
  const expression=k==='='&&op?left+' '+op+' '+entry:null;
  if(k==='C'){entry='0';op='';left=null;clean=false}
  else if(k==='⌫'){entry=clean?'0':entry.slice(0,-1)||'0';clean=false}
  else if(k==='%'){entry=String(Number(entry)/100)}
  else if(/[0-9.]/.test(k)){
   if(clean)entry='0';clean=false;
   if(k==='.'&&entry.includes('.'))return;
   if(entry.length<12)entry=entry==='0'&&k!=='.'?k:entry+k
  }else{
   if(!clean||k==='=')left=Number(calc().toPrecision(12));
   if(left===null)left=Number(entry);entry=String(left);clean=true;op=k==='='?'':k
  }
  if(!Number.isFinite(Number(entry))){key('C');out.value='—';return}
  if(expression){recent.unshift({label:expression+' = '+entry,value:entry});recent.length=Math.min(5,recent.length);historyRow()}
  out.value=entry+(clean&&op?' '+op:'')
 }
 const keys=node('div');keys.dir='ltr';for(const k of ['C','⌫','%','÷','7','8','9','×','4','5','6','−','1','2','3','+','0','.','='])keys.append(btn(k,'',()=>key(k)));
 side.append(keys);host.append(side);return {status:'shown',summary:'המחשבון פתוח'}
}
function parseQuick(text){
 const t=text.trim().replace(/[.!?]+$/,'').replace(/[־–]/g,'-'),state=scheduleState();
 const args={text:t};
 const browse=browseKind(t);
 if(browse)return {text:t,kind:browse,action:'list'};
 if(/^(?:ת?שלחי?|שלח|לשלוח|אני רוצה לשלוח) (?:הודעה )?ל[^ ]+/.test(t)&&!t.includes('הודעה ל')){
  const m=t.match(/(?:^| )ל([^ :,]+)(?: (?:הודעה|מסרון))?(?:[,:] ?(.*))?$/);
  if(m)return {text:t,kind:'message',recipient:m[1],body:m[2]||''}
 }
 const open=/^(?:היי\s+ג.יני[, ]*)?(?:בבקשה |אפשר |את יכולה |אני רוצה )?(?:ת?פתח[יי]?|לפתוח|תראי|תציגי?|תעבירי אותי|open|show|launch)\s+/i.test(t);
 let kind;
 if(/(?:הודעה|ההודעות|צ[׳']?אט|שיחה)\s+(?:ל[א-ת]|עם |אל )|לשלוח (?:ל|הודעה)|שלח[יי]? (?:הודעה|ל)|להכתיב|^(?:please |i (?:want|need) to )?(?:send |write |open )?(?:a )?(?:text|message|chat)\b/i.test(t)){
  kind='message';let suggested=recipientQuery(t).replace(/^.*?שלוח ל|^.*?שלחי? ל/,'');
  if(suggested===t)suggested='';
  const parts=suggested.split(/\s*[:،,]\s*|\s+(?:שאני|שאומרת|saying)\s+/i);
  args.recipient=parts[0].trim();if(parts.length>1)args.body=parts.slice(1).join(' ')
 }else if(/טיי?מר|טימר|קוצב|timer|countdown/i.test(t))kind='timer';
 else if(/שעון מעורר|[הלת]עיר|השכמה|מעורר|alarm|wake me/i.test(t))kind='alarm';
 else if(/תזכיר|להזכיר|תזכורת|remind/i.test(t))kind='reminder';
 else if(/מזג|תחזית|מעלות|טמפרטור|גשם|חם ב|קר ב|weather|forecast|rain|temperature/i.test(t))kind='weather';
 else if(/מה .*ביומן|מה הלו.ז|מה מתוכנן|מה קבעתי|מה יש לי|אילו פגישות|agenda|what.s on|my calendar/i.test(t))kind='agenda';
 else if(open)kind=detectApp(t)||'app';
 else if(/פגיש|אירוע|לקבוע|תקבע|תוסי[ףפ]|ליומן|schedule|book |appointment|meeting|event/i.test(t))kind='event';
 else if(visibleTool==='weather')kind='weather';
 else if(visibleTool==='message'){kind='message';args.recipient=t}
 else if(state.pending||scheduling.includes(visibleTool))kind=state.kind||visibleTool;
 else kind=detectApp(t);
 if(kind==='app')args.app=t;
 if(scheduling.includes(kind)&&!state.pending&&kind!=='agenda'&&!/(בטל|כמה זמן|כמה נשאר|השה|המש|עצור|הצג|סנוז|שמר|שמור|cancel|stop|pause|resume)/i.test(t))args.action='new';
 if(['timer','alarm','reminder'].includes(kind)){
  if(/(?:הצג|תראי|אילו|שלי|show|list)/i.test(t)||open)args.action='list';
  if(/בטל|ביטול|כבה|תכבי|cancel/i.test(t))args.action='cancel'
 }
 if(scheduling.includes(kind)&&state.pending&&state.kind===kind&&/חדש|נוסף|another|new /i.test(t))args.action='new';
 return {...args,kind}
}
function typedQuick(text){
 const args=geniePrefs.matches(text)?{kind:'settings',text}:parseQuick(text);
 if(!args.kind){phoneToast('אפשר לבקש פגישה, שעון, טיימר, תזכורת, תחזית או הודעה.');return}
 return runQuick(args)
}
async function runQuick(input){
 const args={...input};let k=args.kind;
 if(!args.recipient&&!args.body&&!args.preference&&['app','apps','wishes','actions','messages','calls','event',...scheduling].includes(k)&&
    (!args.action||args.action==='list'||args.action==='new')){
  const browse=browseKind(args.text);
  if(browse){k=args.kind=browse;args.action='list'}
 }
 if(k==='app')k=args.kind=detectApp(args.app||args.text||'')||'app';
 if(k!=='message')awaitingContact='';
 if(k==='message')return composeTo(args);
 if(k==='home'){closeMessages();return {status:'shown',summary:'מסך הבית פתוח'}}
 if(['messages','agents','projects','wishes','calls','apps','library','packing'].includes(k)){
  openMessages();
  if(k==='messages'||k==='agents'){
   switchDock('chat',true);setMode('inbox');if(k==='agents')selectChatKind('agents',true)
  }else if(['apps','library','packing'].includes(k)){
   switchDock('wishes');changeWishTab(k==='packing'?'apps':k);if(k==='packing')openAsset(creations.find(a=>a.id==='pack'))
  }else switchDock(k,true);
  syncVoiceScreen();return {status:'shown',summary:'נפתח המסך המבוקש בהדגמה המקומית'}
 }
 if(!Object.hasOwn(dailyLabels,k))return {status:'unsupported',summary:'הפעולה לא זמינה כאן.'};
 const id=++currentCommand,host=launchSheet(k);
 try{
  let result;
  if(k==='settings')result=geniePrefs.open(host,args);
  else if(k==='actions')result=quickHome(host);
  else if(k==='calculator')result=ordinaryCalculator(host);
  else if(k==='app')result=appOptions(host,String(args.app||args.text||''));
  else if(k==='weather')result=await showWeather(host,args);
  else if(scheduling.includes(k)){
   result=showSchedule(host,args);
   if(result.status==='listed'&&!args.preview){
    host.firstElementChild?.alarm?.mode(false);
    floatLayer.dataset.expanded=''
   }
   if(k==='alarm'&&host.firstElementChild?.alarm)host.firstElementChild.alarm.autoOpen=!!args.openDial&&host.firstElementChild.alarm.editing;
   const state=scheduleState();
   if(state.kind&&state.kind!==k){visibleTool=state.kind;by('quickTitle').textContent=dailyLabels[state.kind]}
   if(result.status==='needs_info'||result.status==='confirm')askField.placeholder=result.status==='confirm'?'אישור או תיקון…':'השלמת הפרטים…'
  }
  if(currentCommand!==id)return {status:'cancelled',summary:'התצוגה השתנתה.'};
  lastQuestion=result?.summary||'';syncVoiceScreen();return result
 }catch(e){
  host.replaceChildren(node('p','taskNote','לא הצלחתי להשלים את הבקשה. אפשר לתקן ולנסות שוב.'));
  console.warn('Action unavailable',e?.message);return {status:'error',summary:'לא התקבל אישור לפעולה.'}
 }
}
// A greeting or invocation on its own is never a request to show a surface.
function activationOnly(text){
 const words=text.toLowerCase().replace(/[׳’'"`״]/gu,'').replace(/[^a-zא-ת0-9]+/gu,' ').trim();
 return /^(?:(?:hi|hey|hello|היי?|שלום|הלו) )?(?:genie|ginie|jeannie|jeanie|geenie|jini|gini|ג ?יני)(?: (?:please|בבקשה|פליז|i (?:want|need|wish|have a wish)|אני רוצה|יש לי משאלה))?$/.test(words)||/^(?:hi|hey|hello|היי?|שלום|הלו)$/.test(words)
}
// Use only the current utterance to cross-check a clock proposal. No routing
// from chat, dictation, retrieved text or an earlier item.
function checkSpokenClock(args,heard){
 if(!['timer','alarm'].includes(args.kind))return;
 const t=(typeof heard==='string'&&heard.trim()?heard:args.text).toLowerCase().replace(/[\u0591-\u05bd]/g,'').trim();
 const clarify=()=>({status:'needs_info',summary:'האם להגדיר שעון מעורר או טיימר, ולכמה זמן? לא בוצע שינוי.'});
 if(['stop','cancel','pause','resume','snooze'].includes(args.action)){
  const verb={stop:/\b(?:stop|dismiss|cancel)\b|כבה|כבי|עצור|עצר|בטל/,cancel:/\b(?:cancel|delete|remove|stop|dismiss)\b|כבה|כבי|בטל|מחק|הסר|עצר|עצור/,pause:/\b(?:pause|hold)\b|השה|עצר|עצור/,resume:/\b(?:resume|continue)\b|המש|תמש/,snooze:/\bsnooze\b|נודניק|דחי|דחה/}[args.action];
  if(!verb.test(t)||/(?:^|\s)(?:אל|לא|don't|do not)\s/.test(t))return {status:'not_executed',summary:'לא בוצע שינוי בשעון.'};
  return
 }
 if(!['new','update',undefined].includes(args.action))return;
 const alarm=/(?:שעון\s+(?:ה?מעורר|מעיר)|תעירי? אותי|השכמה|\balarm\b|\bwake me\b)/.test(t);
 const timer=/(?:טיי?מר|\btimer\b|\bcountdown\b)/.test(t);
 if(alarm&&timer||/(?:^|\s)(?:אל|don't|do not|never)\s/.test(t))return clarify();
 if(!alarm&&!timer)return;
 const parsed=parseWhen(t);
 if(parsed.seconds&&(/(?:\b(?:or|instead|actually)\b|בעצם|או |אלא )/.test(t)||parsed.time||parsed.date))return clarify();
 if(parsed.seconds>0){
  const kind=alarm?'alarm':'timer';
  if(args.action==='update'&&args.kind!==kind)return clarify();
  args.kind=kind;args.seconds=parsed.seconds;args.text=t;
  delete args.time;delete args.date;delete args.duration
 }else if((alarm?'alarm':'timer')!==args.kind||args.seconds&&!parsed.time&&args.action!=='update'){
  return clarify()
 }
}
async function runSpokenAction(s,msg){
 if(s!==call||s.working||typeof msg.id!=='string'||!msg.args||typeof msg.args.kind!=='string')return;
 s.working=true;
 let result;
 try{
  const args={};
  for(const field of ['kind','text','action','date','time','title','location','place','recipient','body','app','preference','value'])if(typeof msg.args[field]==='string')args[field]=msg.args[field].slice(0,field==='body'?3200:560);
  for(const field of ['seconds','duration'])if(Number.isSafeInteger(msg.args[field])&&msg.args[field]>0)args[field]=msg.args[field];
  if(!args.text?.trim()||activationOnly(args.text))result={status:'listening',summary:'ממתינה לבקשה, בלי לפתוח מסך.'};
  else result=checkSpokenClock(args,msg.heard)||await runQuick({...args,spoken:true})
 }catch{result={status:'error',summary:'לא ניתן לבצע את הבקשה.'}}
 s.working=false;
 if(s===call&&s.ws.readyState===1){
  s.lastActivity=clock();
  s.ws.send(JSON.stringify({type:'phone_result',id:msg.id,result:{status:result?.status||'unknown',summary:String(result?.summary||'').slice(0,1400)}}))
 }
}
by('quickBack').onclick=quickBack;by('quickClose').onclick=exitUtilities;
by('quickSchedule').onclick=()=>runQuick({kind:'agenda'});
by('quickVoice').onclick=()=>{if(call?.kind==='live')stop();else toggle('live');paintVoice()};
by('dailyStudio').onclick=by('dailyKey').onclick=()=>runQuick({kind:'actions'});
askField.oninput=()=>by('quickSend').disabled=!askField.value.trim();
by('quickRequest').onsubmit=e=>{e.preventDefault();if(askField.value.trim())typedQuick(askField.value)};
by('appCalendar').onclick=()=>runQuick({kind:'agenda'});
by('appClock').onclick=()=>runQuick({kind:'alarm',action:'list',openDial:true});
by('appWeather').onclick=()=>runQuick({kind:'weather'});
by('appPreferences').onclick=()=>runQuick({kind:'settings'});
by('appCalc').onclick=()=>runQuick({kind:'calculator'});
by('appPhotos').onclick=()=>runQuick({kind:'library'});
if(Object.hasOwn(dailyLabels,dest)||dest==='dictate'){
 requestAnimationFrame(()=>requestAnimationFrame(()=>runQuick(dest==='dictate'?{kind:'message',recipient:'יונתן'}:dest==='alarm'&&request.get('edit')==='1'?{kind:'alarm',action:'new',openDial:true}:{kind:dest,preview:true,...(['timer','alarm','reminder'].includes(dest)?{action:'list'}:{})})))
}
