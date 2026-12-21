// A local, deterministic renderer. Never infer how to address someone from
// their name, avatar or messages. Names and previous text are never templates.
const broadcastText=(()=>{
 const forms=['neutral','f','m','mixed','women'];
 const styles=['auto','warm','formal','short'];
 const address=[
  ['אפשר להגיע','תוכלי להגיע','תוכל להגיע','תוכלו להגיע','תוכלנה להגיע'],
  ['אפשר להצטרף','תוכלי להצטרף','תוכל להצטרף','תוכלו להצטרף','תוכלנה להצטרף'],
  ['אפשר לעדכן','תוכלי לעדכן','תוכל לעדכן','תוכלו לעדכן','תוכלנה לעדכן'],
  ['אפשר לאשר','תוכלי לאשר','תוכל לאשר','תוכלו לאשר','תוכלנה לאשר'],
  ['אפשר לשלוח','תוכלי לשלוח','תוכל לשלוח','תוכלו לשלוח','תוכלנה לשלוח'],
  ['אפשר לדבר','תוכלי לדבר','תוכל לדבר','תוכלו לדבר','תוכלנה לדבר'],
  ['אפשר','את יכולה','אתה יכול','אתם יכולים','אתן יכולות'],
  ['יש אפשרות להגיע','את מגיעה','אתה מגיע','אתם מגיעים','אתן מגיעות'],
  ['אפשר לבוא','את באה','אתה בא','אתם באים','אתן באות'],
  ['אפשר להצטרף','את מצטרפת','אתה מצטרף','אתם מצטרפים','אתן מצטרפות'],
  ['יש עניין','את מעוניינת','אתה מעוניין','אתם מעוניינים','אתן מעוניינות'],
  ['זה מתאים לך','את מסכימה','אתה מסכים','אתם מסכימים','אתן מסכימות'],
  ['הכול מוכן','את מוכנה','אתה מוכן','אתם מוכנים','אתן מוכנות'],
  ['מתאים לך','מתאים לך','מתאים לך','מתאים לכם','מתאים לכן'],
  ['מה שלומך','מה שלומך','מה שלומך','מה שלומכם','מה שלומכן'],
  ['יש זמן','את פנויה','אתה פנוי','אתם פנויים','אתן פנויות'],
  ['מתאים לך','את רוצה','אתה רוצה','אתם רוצים','אתן רוצות'],
  ['נשמח לראות אותך','את מוזמנת','אתה מוזמן','אתם מוזמנים','אתן מוזמנות'],
  ['אפשר','תוכלי','תוכל','תוכלו','תוכלנה'],
  ['אשמח לעדכון','עדכני אותי','עדכן אותי','עדכנו אותי','עדכנו אותי'],
  ['אפשר לחזור אליי','חזרי אליי','חזור אליי','חזרו אליי','חזרו אליי']
 ];
 // Replace complete address phrases only. In particular, את and היא are
 // not interchangeable and an isolated את can be an object marker.
 const replacements=new Map();
 for(const row of address)for(const value of row.slice(1))replacements.set(value,row);
 const matcher=new RegExp('(^|[\\s,!?;:…])('+[...replacements.keys()].sort((a,b)=>b.length-a.length).join('|')+')(?=$|[\\s,.!?;:…])','gu');
 const clean=value=>String(value||'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim();
 function first(value){
  const name=clean(value).split(/\s+/).find(s=>/\p{L}/u.test(s)&&!s.includes('@'))||'';
  return name.replace(/^[^\p{L}]+|[^\p{L}\p{M}׳']+$/gu,'').slice(0,60)
 }
 const topics=[
  [/פגיש|ישיבה|meeting|appointment/i,'הפגישה','our meeting'],
  [/פרויקט|project/i,'הפרויקט','the project'],
  [/טיול|נסיעה|trip|travel/i,'הטיול','the trip'],
  [/לוח זמנים|schedule|calendar/i,'לוח הזמנים','the schedule'],
  [/אירוע|event\b/i,'האירוע','the event'],
  [/ארוחת ערב|dinner/i,'ארוחת הערב','dinner'],
  [/שיחת טלפון|phone call/i,'השיחה','our call']
 ];
 // Return only a greeting style and a fixed topic label. Never quote,
 // persist or forward historical content, identifiers or attachments.
 function hints(posts){
  let style='',topic=null,found=false;
  for(const p of (posts||[]).slice(-12).reverse()){
   if(!p||p.kind&&p.kind!=='text'||p.once||p.deleted||p.hidden||p.media||p.outgoingState||typeof p.text!=='string')continue;
   const text=p.text.trim().slice(0,512);
   if(!text)continue;
   found=true;
   if(p.mine&&!style){
    if(/^(שלום רב|לכבוד|Dear\b|Good (morning|afternoon))/i.test(text))style='formal';
    else if(/^(היי|הי |אהלן|Hey\b)|[😊💛💜❤️]/iu.test(text))style='warm'
   }
   if(!topic)topic=topics.find(([match])=>match.test(text))?.slice(1)
  }
  return {found,style,topic}
 }
 function render(body,profile,context={},adapt=true){
  const i=Math.max(0,forms.indexOf(profile.form)),name=clean(profile.name);
  const he=/[\u05d0-\u05ea]/.test(body);
  const style=profile.style==='auto'?context.style:profile.style;
  const greeting=he?({formal:'שלום רב',warm:'היי',short:''}[style]??'שלום'):
   ({formal:'Dear',warm:'Hey',short:''}[style]??'Hi');
  const intro=[greeting,name].filter(Boolean).join(' ');
  const existing=/^(?:היי|הי|אהלן|שלום(?: רב)?|hey|hi|hello|dear)(?=[ ,!،]|$)[ ,!،]*/iu;
  // Keep quoted third-person speech and URLs intact. A greeting belongs
  // to the start of the message and should never be doubled.
  if(!body.includes('{name}')&&existing.test(body)&&body.replace(existing,'').trim())body=body.replace(existing,'');
  const prefix=intro?intro+(style==='warm'?' 😊\n':style==='formal'?',\n':', '):'';
  const topic=context.topic?(he?'בהמשך לשיחה על '+context.topic[0]+' — ':'Following up on '+context.topic[1]+' — '):'';
  const tokens={name,subject:['they','she','he','they','they'][i],object:['them','her','him','them','them'][i],
   possessive:['their','her','his','their','their'][i]};
  const text=adapt?body.split(/("[^"\n]*"|“[^”\n]*”|\x60[^\x60\n]*\x60|https?:\/\/\S+)/gu)
   .map((s,n)=>n%2?s:s.replace(matcher,(_,space,word)=>space+replacements.get(word)[i])).join(''):body;
  return ((body.includes('{name}')?'':prefix)+topic+text.trim().replace(/\{(name|subject|object|possessive)\}/g,(_,key)=>tokens[key])).trim()
 }
 return {forms,styles,first,clean,hints,render}
})();
