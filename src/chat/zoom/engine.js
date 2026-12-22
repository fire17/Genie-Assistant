// The capability has no host, account, DOM, storage or network access.
// One instance belongs to one already authorized window of messages.
function createConversationLadder({limit=180,refine,allow,onChange}={}){
 const cap=Math.min(240,Math.max(8,Number.isInteger(limit)?limit:180));
 const topics=[
  ['place',/חוף|סוכ[תה]|מקום|איפה|חניה|כתובת|כניסה|בפארק|בים|שקיעה|location|\b(?:where|address|beach|park|parking|meetup)\b/iu],
  ['time',/\d{1,2}[:.]\d\d|בשעה|באיזו שעה|מאוחר|לפני השקיעה|להקדים|לדחות|מתי|\b(?:time|later|earlier|delay|when|noon)\b/iu],
  ['supplies',/צידנית|אבטיח|מחצלת|כדור|אוכל|לאכול|פיתות|גבינות|ירקן|מצרכי|ציוד|\b(?:food|supplies|melon|watermelon|blanket|cooler|cheese|groceries|ball)\b/iu],
  ['work',/תיקון|גרסה|שחרור|קוד|עדכון|בדיק[הת]|משימה|\b(?:build|release|code|tests?|patch|deploy|version)\b/iu],
  ['cost',/מחיר|עלות|תשלום|תקציב|שקל|[₪$€]|\b(?:pay|price|cost|budget|paid)\b/iu],
  ['travel',/רכבת|טיסה|טרמפ|נסיעה|הסעה|\b(?:ride|travel|train|flight|drive)\b/iu]
 ];
 const stop=/^(?:את|של|היה|אני|היום|כבר|שלי|שהוא|צריך|הזאת|אבל|אפשר|אתם|אותו|הכל|הזה|the|and|your|was|with|you|can|what|have|this|are|there|that|for|please|then|about|would|will|not|from|just|let)$/iu;
 const clean=(s,n)=>typeof s==='string'?s.slice(0,n).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069\s]+/gu,' ').trim():'';
 let saved=new Map(),groups=[],chapters=[],revision=0,closed=false,control=null,timer=0,ticket=0;
 function facts(row){
  const {text}=row,old=saved.get(row.id);
  if(old&&old.text===text)return old.facts;
  const terms=Array.from(new Set((text.toLowerCase().match(/[\p{L}]{3,}/gu)||[]).filter(w=>!stop.test(w)))).slice(0,14);
  const tag=/לפני השקיעה|\d{1,2}:\d\d/u.test(text)?"time":topics.find(([,re])=>re.test(text))?.[0];
  return {terms,tag,question:/[?؟]\s*(?:\p{Extended_Pictographic}|\s|\ufe0f)*$/u.test(text),
   decision:/סגור|סיכמנו|קבענו|אישר|נפגש|ניפגש|שינינו|דחינו|הוחלט|עלי |אביא|מביא|מעודכן|\b(?:agreed|decided|settled|confirmed|meet at|will bring|final|instead|resolved)\b/iu.test(text)}
 }
 function read(raw){
  const id=clean(raw?.id,200);
  if(!id||id!==raw.id)throw new TypeError('Unique message ID required');
  const row={id,text:clean(raw.text,700),day:clean(raw.day,52),time:clean(raw.time,24),at:Number.isFinite(raw.at)?raw.at:null,
   mine:!!raw.mine,sender:clean(raw.sender,48),kind:clean(raw.kind,22),replyTo:clean(raw.replyTo,200)};
  const prev=saved.get(id);
  if(prev&&Object.keys(row).every(k=>row[k]===prev[k]))return prev;
  row.facts=facts(row);return row
 }
 function local(rows,topic){
  let source=rows.at(-1);
  for(const r of rows)if(r.facts.decision||r.facts.question)source=r;
  if(source.facts.question&&source!==rows.at(-1))source=rows.at(-1);
  if(!source.text)source=rows.findLast(m=>m.text)||source;
  // Prefer a complete clause carrying the actual change. Keep negation
  // and the full original available through the attributed source.
  const clause=source.text.split(/[,，]\s+/u).at(-1);
  const title=source.text.length>34&&/\d{1,2}:\d{2}/.test(clause)&&source.facts.decision?clause:source.text;
  return {id:rows[0].id,topic,rows,source,title:title||source.kind,question:!!source.facts.question}
 }
 // Keep unmodified moment objects and prior valid refinements intact.
 function group(list){
  const prior=new Map(groups.map(g=>[g.id,g])),known=new Map(),assigned=new Map(),result=[];
  let g;
  for(const m of list){
   const f=m.facts,last=g?.rows.at(-1);
   const minutes=r=>{const t=r?.time?.match(/(\d{1,2}):(\d\d)/);return t?+t[1]*60+ +t[2]:0};
   const gap=m.at!==null&&last?.at!=null?m.at-last.at:(minutes(m)-minutes(last))*60000;
   const boundary=!g||last.day!==m.day||gap>25*60000||gap<0;
   const mentioned=f.terms.find(w=>known.has(w));
   const topic=f.tag||assigned.get(m.replyTo)||(boundary?known.get(mentioned):null);
   const unrelated=!f.tag&&!last?.facts.question&&f.terms.length>=3&&
    !g?.rows.some(r=>r.facts.terms.some(w=>f.terms.includes(w)))&&
    (g?.rows.length>=3||gap>4*60000);
   const reply=last?.facts.question&&!f.question&&!boundary;
   if(g&&!boundary&&topic&&g.topic.startsWith('word:')&&g.rows.length<3)g.topic=topic;
   if(boundary||g.rows.length>=5||unrelated||(topic&&topic!==g.topic&&!reply)||
      (f.question&&g.rows.length>=2&&!reply&&last?.facts.decision)){
    g={topic:topic||(f.terms[0]?'word:'+f.terms[0]:'general'),rows:[]};result.push(g)
   }
   g.rows.push(m);assigned.set(m.id,g.topic);
   for(const word of f.terms)if(!known.has(word)||f.tag)known.set(word,g.topic)
  }
  return result.map(({rows,topic})=>{
   const old=prior.get(rows[0].id);
   return old&&old.topic===topic&&old.rows.length===rows.length&&rows.every((r,i)=>r===old.rows[i])?old:local(rows,topic)
  })
 }
 function index(){
  chapters=[];
  for(const g of groups){
   const day=g.rows[0].day;
   let c=chapters.at(-1);
   if(!c||c.day!==day||c.groups.length===5){
    c={day,id:g.id,groups:[],count:0};chapters.push(c)
   }
   c.groups.push(g);c.count+=g.rows.length
  }
 }
 function cancel(){
  ticket++;clearTimeout(timer);control?.abort();control=null
 }
 function allowed(){try{return !closed&&typeof refine==='function'&&allow?.()===true}catch{return false}}
 function schedule(){
  if(!allowed())return;
  const key=ticket;
  // A tail burst yields one bounded request. Never queue unbounded retries.
  const batch=groups.filter(g=>!g.refined&&!g.tried).slice(-8);
  if(!batch.length)return;
  timer=setTimeout(async()=>{
   if(key!==ticket||!allowed())return;
   const controller=control=new AbortController();
   const expire=setTimeout(()=>controller.abort(),10000);
   controller.signal.addEventListener('abort',()=>clearTimeout(expire),{once:true});
   try{
    const input=batch.map(g=>({id:g.id,rows:g.rows.map(({id,text,mine,kind})=>({id,text,mine,kind}))}));
    const output=await refine(input,{signal:controller.signal,revision});
    if(key!==ticket||controller.signal.aborted||!allowed()||!Array.isArray(output))return;
    let updated=false;
    for(const g of batch)g.tried=true;
    for(const patch of output.slice(0,batch.length)){
     const g=batch.find(b=>b.id===patch?.id),source=g?.rows.find(r=>r.id===patch?.source);
     const title=clean(patch?.title,96);
     if(!g||!source||!title||g.refined)continue;
     Object.assign(g,{title,source,question:source.facts.question,refined:true});updated=true
    }
    if(updated){revision++;onChange?.(revision)}
    if(key===ticket&&allowed())schedule()
   }catch{/* The local projection remains usable. */}
   finally{clearTimeout(expire);if(control===controller)control=null}
  },260)
 }
 function sync(records){
  if(closed)throw new Error('Session closed');
  if(!Array.isArray(records)||records.length>cap)throw new RangeError('Provide a bounded conversation window');
  const list=records.map(read),next=new Map(list.map(r=>[r.id,r]));
  if(next.size!==list.length)throw new TypeError('Duplicate message ID');
  if(saved.size===next.size&&[...saved.values()].every((v,i)=>v===list[i]))return revision;
  cancel();groups=group(list);saved=next;index();revision++;schedule();return revision
 }
 function update({remove=[],upsert=[]}={}){
  if(closed)throw new Error('Session closed');
  if(!Array.isArray(remove)||!Array.isArray(upsert)||remove.length>cap||upsert.length>cap)throw new RangeError('Delta exceeds window');
  const next=new Map(saved);
  for(const id of remove)next.delete(id);
  for(const x of upsert)next.set(x.id,x);
  return sync([...next.values()].slice(-cap))
 }
 function view(){
  if(closed)throw new Error('Session closed');
  const lanes=new Map();
  for(const g of groups){
   if(!lanes.has(g.topic))lanes.set(g.topic,[]);
   lanes.get(g.topic).push(g)
  }
  return {revision,groups,chapters,lanes:[...lanes.values()].sort((a,b)=>b.length-a.length)}
 }
 // Agent tools return plain data for this instance only. No cross-room lookup.
 const schema={name:'conversation_zoom',description:'Inspect a loaded conversation by topic, chapter, moment or source. Titles are excerpts unless marked as summaries.',
  inputSchema:{type:'object',properties:{level:{type:'string',enum:['topics','chapters','moments','source']},id:{type:'string'},revision:{type:'integer'}},required:['level'],additionalProperties:false}};
 function invoke({level,id,revision:expected}={}){
  if(closed)throw new Error('Session closed');
  if(expected!=null&&expected!==revision)return {revision,stale:true};
  const brief=g=>({id:g.id,title:g.title,source:g.source.id,summary:!!g.refined,question:g.question,count:g.rows.length});
  let items;
  if(level==='topics')items=view().lanes.map(a=>({...brief(a.at(-1)),topic:a[0].topic,moments:a.map(g=>g.id)}));
  else if(level==='chapters')items=chapters.map(c=>({day:c.day,id:c.id,count:c.count,moments:c.groups.map(g=>g.id)}));
  else if(level==='moments')items=(id==null?groups:chapters.find(c=>c.id===id)?.groups||[]).map(g=>({...brief(g),sources:g.rows.map(r=>r.id)}));
  else if(level==='source'){
   const r=saved.get(id);items=r?[{id:r.id,text:r.text,day:r.day,time:r.time,mine:r.mine,kind:r.kind}]:[]
  }else throw new TypeError('Unknown level');
  return {revision,items}
 }
 function revoke(){
  if(closed)return;
  cancel();closed=true;saved.clear();groups=[];chapters=[]
 }
 // Pass only tool to an agent. Retain mutation, refinement and revocation
 // on the host so a tool argument can never widen its own authority.
 const tool=Object.freeze({schema,invoke});
 return Object.freeze({sync,update,view,schema,invoke,tool,revoke})
}
if(typeof module==='object'&&module.exports)module.exports=createConversationLadder;
