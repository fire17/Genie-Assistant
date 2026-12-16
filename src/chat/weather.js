// Weather data is fetched on demand. The only persistent field is the last successfully resolved place.
const {showWeather,weatherText}=(()=>{
 const lastPlaceKey='ginie.weather.last.v1';
 let last=null,focus=null,pending=null,controller=null,cache=null;
 const clean=s=>String(s??'').replace(/[\u0591-\u05c7\u200e\u200f]/g,'').replace(/[־–—]/g,'-').replace(/[״”]/g,'"').replace(/[׳’]/g,"'").trim();
 function isPlace(p){return typeof p?.name==='string'&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)}
 try{const saved=JSON.parse(localStorage.getItem(lastPlaceKey));if(isPlace(saved))last=saved}catch{}
 const aliases={'ת"א':'תל אביב','תא':'תל אביב','תל-אביב':'תל אביב','י-ם':'ירושלים','ירושליים':'ירושלים','איסטנבול':'Istanbul','לוס אנגלס':'Los Angeles',"לוס אנג'לס":'Los Angeles','סן פרנסיסקו':'San Francisco','ניו יורק סיטי':'ניו יורק','בנגקוק':'Bangkok','ר"ג':'רמת גן','פ"ת':'פתח תקווה','nyc':'ניו יורק','la':'Los Angeles','sf':'San Francisco'};
 const hourWords='שתים עשרה|שתיים עשרה|אחת עשרה|שנים עשר|אחת|שתיים|שתים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר|חצות|אחת עשרה';
 const skipHebrew=/^(?:ו?(?:ת?פתחי|תפתח|לפתוח|תמצאי?|למצוא|חפש[י]?|תחפשי?|ה?אפליקצי[תה]|איזה|איזו|איפה|יכול|יכולה|מטרייה|עכשיו|השנה|מחרתים|אותו|אותה|מעונן|בהיר|תחזיר|תגיד|אלא|לא|תציג|תציגי|לבדוק|תוכל|תוכלי|את|היא|הוא|אז|איך|מה|מתי|כמה|האם|יהיה|תהיה|יהיו|הולך|הולכת|צפוי|צפויה|צפויים|צפויות|צריך|כדאי|לקחת|ללבוש|להביא|לרדת|ירד|יורד|נראה|מרגיש|יש|יהי[הו]|תרא[יה]|תראי|תן|תני|תבדקי?|בדקי?|תגידי?|אמרי|להגיד|אפשר|אני|רוצה|לי|לנו|בבקשה|מעלות|מעלת|של|עם|לגבי|על|עבור|בעיר|שם|כאן|פה|באזור|באיזור|לשם|מקום|במקום|האחרון|הקודם|אצלנו|אצלי|בחוץ|עכשיו|כרגע|כעת|נכון|יותר|מאוחר|אולי|גם|דווקא|ממש|צפויים)|ו?[בלמה]?(?:ה?מזג|ה?אוו?יר|ה?תחזית|ה?טמפרטור[הא]|ה?גשם|ה?גשמים|גשום|גשומה|ה?שלג|ה?רוח|ה?לחות|ה?משקעים|ה?מטריה|ה?מטרייה|ה?שמים|ה?עננות|ה?קור|ה?חום|ה?ערפל|ה?סוף|בנוגע|קר|חם|ה?סיכוי|ה?סיכויים|ה?יום|מחר|מחרתיים|הערב|הלילה|הבוקר|בוקר|ערב|לילה|שעה|שעות|שעתיים|בשעה|שעות|לשעה|שבוע|סופ"ש|חצי|ורבע|וחצי|רבע|דקות|דקה|עוד|השבוע|הבא|הקרוב|הבאה|הקרובה|צהריים|צהרים|הצהריים|הצהרים|לפנות|אחר|לפני|לקראת|שישי|שבת|ראשון|שני|שלישי|רביעי|חמישי|ביום)|אחה"צ|אחהצ|מזג-האוויר|ב|ל)$/;
 const skipEnglish=/^(?:app|open|display|launch|find|what's|whats|what|how|how's|hows|where|can|tell|give|me|please|show|check|will|it|it's|is|the|a|an|be|like|weather|temperature|temperatures|degrees|forecast|wind|cloudy|sunny|rain|snow|raining|rainy|cold|hot|precipitation|today|later|tomorrow|tonight|this|evening|afternoon|morning|now|currently|next|week|sunday|monday|tuesday|wednesday|thursday|friday|saturday|on|at|in|for|about|there|and|here|my|location|local|time|am|pm|more|from|after|hours?|minutes?|that|same|you|around|to|of|going|should|i|bring|umbrella)$/i;
 function normalizeCity(s){
  const value=clean(s).replace(/^[-,;. ]+|[-,;. ]+$/g,'');
  return aliases[value.toLowerCase()]||value
 }
 function extractPlace(text){
  // Keep letters belonging to names such as באר שבע and ראשון לציון.
  const masked=clean(text).replace(/באר[ -]שבע|ראשון[ -]לציון|בית[ -]שמש|בת[ -]ים|בני[ -]ברק/g,v=>v.replace(/[ -]/g,'_'));
  let raw=typeof parseWhen?.remainder==='function'?parseWhen.remainder(masked):masked;
  raw=raw.replace(/(?:^|\s)פתח(?![ -]תקו)(?=\s)/g,' ')
   .replace(/\b\d{1,2}(?::\d\d)?\s*(?:am|pm)\b/gi,' ')
   .replace(/(?:^|\s)(?:ו?ב?יום\s+)?(?:ביום\s+)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?=\s|$)/g,' ')
   .replace(new RegExp('(?:^|\\s)(?:ו?[בל]שעה\\s+|[בל]|(?<=שעה\\s))('+hourWords+')(?:\\s+ו?(?:חצי|רבע))?(?=\\s|$)','g'),' ')
   .replace(/(?:ו?[בל]שעה\s*)?ו?[בל]?-?\d+(?:[./:-]\d+){0,2}/g,' ')
   .replace(/[?!.;:()<>\[\]{}¿]/g,' ').replace(/(?:^|\s)(?:היי|הי)?\s*ג'?יני(?:,|\s|$)/g,' ');
  const tokens=raw.split(/[\s,]+/).filter(w=>w&&!skipHebrew.test(w)&&!skipEnglish.test(w));
  if(!tokens.length)return '';
  const place=tokens.join(' ').replace(/^ו?ב-?/,'').replace(/^ל(?=ראשון_|תל |הרצליה|ירושלים|חיפה|אילת|באר_|פריז|לונדון|ניו |ברלין|פתח |טבריה|נתניה)/,'').replace(/_/g,' ');
  const bare=tokens.join(' ').replace(/_/g,' ');
  const city=/^(?:באר |בית |בת |בני |בא[דו]ן|ברלין|בוסטון|בנגקוק|בנימינה|בייג|ברצלונה|בוקרשט|בריסל|בודפשט|ביירות|בלגרד|בולוניה|בלינסון|בנגאלור|באלי|בורדו|בולגריה|ברזיל|בלגיה|בריטניה|בריטני|באל|בלפסט|בולטימור|בנגקוק)/.test(bare)?bare:place;
  return normalizeCity(city)
 }
 function when(text,now=new Date()){
  if(typeof parseWhen!=='function')return {};
  const words=clean(text).replace(/באר[ -]שבע|ראשון[ -]לציון/g,'');
  const out=parseWhen(words,now)||{};
  const time=/(?:^|\D)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/.exec(words);
  if(time&&!out.time)out.time=time[1].padStart(2,'0')+':'+time[2];
  return out
 }
 function weatherText(text=''){
  const place=extractPlace(text);
  return {text,...when(text),...(place?{place}:{})}
 }
 const localDate=(zone,at=new Date())=>{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at);
  const nums=Object.fromEntries(parts.map(p=>[p.type,Number(p.value)]));
  return new Date(nums.year,nums.month-1,nums.day,nums.hour,nums.minute)
 };
 const pad=n=>String(n).padStart(2,'0');
 const iso=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
 const stamp=date=>date.slice(8)+'/'+date.slice(5,7);
 const weekday=date=>new Date(date+'T12:00').toLocaleDateString('he-IL',{weekday:'long'}).replace('יום ','');
 const atHour=d=>pad(d.getHours())+':00';
 const degree=n=>Number.isFinite(n)?Math.round(n)+'°':'—';
 const units=(n,unit)=>Number.isFinite(n)?Math.round(n)+unit:'—';
 function target(q,zone){
  const now=localDate(zone),text=q.text||'',parsed=when(text,now);
  const relative=/היום|מחר|שבת|ראשון(?! לציון)|שני|שלישי|רביעי|חמישי|שישי|tomorrow|today|day\b/i.test(text);
  const follow=q.action==='update'||(!/מזג|ה?אוויר|forecast|weather/i.test(text)&&(/^(?:ו|אז |גם |what about|and\b|בשעה|ב-?\d)/i.test(text.trim())||!!parsed.time));
  const previous=follow&&focus&&Date.now()-focus.at<600000?focus:null;
  const seconds=q.seconds||parsed.seconds;
  let date=relative&&parsed.date?parsed.date:q.date||parsed.date;
  let time=q.time||parsed.time;
  if(seconds&&!time&&!date){const d=localDate(zone,new Date(Date.now()+1000*seconds));date=iso(d);time=atHour(d)}
  date=date||previous?.date||iso(now);
  if(!time&&/בבוקר|morning/i.test(text))time='08:00';
  if(!time&&/בערב|הערב|evening/i.test(text))time='19:00';
  if(!time&&/בלילה|הלילה|tonight/i.test(text))time='22:00';
  if(!time&&/אחרי?\s*(?:ה)?צהריים|אחה"צ|afternoon/i.test(text))time='16:00';
  if(!time&&/בצהריים|בצהרים|noon/i.test(text))time='12:00';
  if(!time&&previous?.time)time=previous.time;
  if(time&&!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time))time=null;
  if(time)time=time.padStart(5,'0');
  return {date,time,now}
 }
 async function read(url,signal){
  const res=await fetch(url,{signal,referrerPolicy:'no-referrer',credentials:'omit'});
  if(!res.ok)throw Error('weather');
  return res.json()
 }
 async function locate(place,signal){
  const query=place.split(/,\s*/).filter(Boolean);
  const url=new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search=new URLSearchParams({language:'he',count:'8',name:query[0]});
  const {results=[]}=await read(url,signal);
  const options=results.filter(isPlace).filter(p=>!query[1]||[p.admin1,p.country,p.country_code].some(s=>s?.toLowerCase()===query[1].toLowerCase()))
   .map(({name,latitude,longitude,timezone,country,admin1,id})=>({name,latitude,longitude,timezone,country,admin1,id}));
  const exact=options.filter(p=>p.name.toLowerCase()===query[0].toLowerCase());
  const matches=exact.length&&/[א-ת]/.test(query[0])?exact:options;
  if(matches.length>1){
   const population=p=>results.find(r=>r.id===p.id)?.population||0;
   if(population(matches[0])>4*population(matches[1])&&population(matches[0])>80000)return matches.slice(0,1)
  }
  return matches.slice(0,5)
 }
 async function forecast(city,signal){
  if(cache?.id===city.id&&Date.now()-cache.at<10*60000&&cache.data.daily.time[0]===iso(localDate(cache.data.timezone)))return cache.data;
  const url=new URL('https://api.open-meteo.com/v1/forecast');
  url.search=new URLSearchParams({latitude:city.latitude,longitude:city.longitude,timezone:city.timezone||'auto',forecast_days:'14',
   hourly:'temperature_2m,apparent_temperature,precipitation_probability,weather_code,is_day,wind_speed_10m,relative_humidity_2m',
   daily:'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max'});
  const data=await read(url,signal);
  if(!data?.hourly?.time?.length||!data?.daily?.time?.length||!data.timezone)throw Error('forecast');
  cache={id:city.id,at:Date.now(),data};return data
 }
 function climate(code,day=true){
  if(!Number.isFinite(code))return ['unknown',''];
  if(code===0)return ['clear',day?'בהיר':'לילה בהיר'];
  if(code===1||code===2)return ['mixed',code===1?'בהיר לרוב':'מעונן חלקית'];
  if(code===3)return ['cloud','מעונן'];
  if(code===45||code===48)return ['fog','ערפל'];
  if(code>=95)return ['storm','סופות רעמים'];
  if(code>=71&&code<=77||code===85||code===86)return ['snow','שלג'];
  if(code===56||code===57||code===66||code===67)return ['rain','גשם קופא'];
  if(code>=51&&code<=55)return ['drizzle','טפטוף'];
  if(code>=80)return ['rain',code===82?'ממטרים חזקים':'ממטרים'];
  return ['rain',code===61?'גשם קל':code===65?'גשם חזק':'גשם']
 }
 function glyph(code,sun){
  const [kind,name]=climate(code,sun);
  const bright=sun?'<g stroke="#ffe7a2" stroke-width="1.8"><circle cx="14" cy="14" r="6.8" fill="#ffcd75"/><path d="M14 2v2m0 20v2M2 14h2m20 0h2M5.5 5.5l1.6 1.6m13.8 13.8 1.6 1.6M5.5 22.5l1.6-1.6M21 7l1.5-1.5"/></g>':'<path d="M18 4C4 1 0 24 17 25q6 0 10-7C18 21 9 11 18 4Z" fill="#ffe9bf" stroke="#fff2cf"/>';
  let body=kind==='clear'?bright:kind==='mixed'?'<g transform="translate(6 -1) scale(.76)">'+bright+'</g>':'';
  if(kind!=='clear')body+='<path d="M8 21C-1 21 1 10 8 11 9 2 22 4 22 12 29 12 29 21 22 21Z" fill="'+(/storm|rain/.test(kind)?'#c3cfe7':'#f2f8ff')+'" stroke="#fff8"/>';
  if(/rain|drizzle/.test(kind))body+='<path d="M9 23l-1.5 3m7-3L13 26m7-3-1.5 3" stroke="#88d4ff" stroke-width="2"/>';
  if(kind==='snow')body+='<path d="M9 24h.2m5 1h.2m5-1h.2" stroke="white" stroke-width="3"/>';
  if(kind==='storm')body+='<path d="m14 15-4 7h4l-1 6 7-9h-4l1-4Z" fill="#ffdb79"/>';
  if(kind==='fog')body+='<path d="M5 24h16m-13 3h12" stroke="#e4e7ff" stroke-width="1.5"/>';
  return '<svg class="wxGlyph" viewBox="0 0 28 28" role="img" aria-label="'+name+'" stroke-linecap="round">'+body+'</svg>'
 }
 function center(track,target,animate=false){
  const x=target.offsetLeft+(target.offsetWidth-track.clientWidth)/2;
  track.scrollTo({left:x,behavior:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'})
 }
 function slider(css,label){
  const strip=node('div','wxSlider '+css);
  strip.setAttribute('role','group');strip.setAttribute('aria-label',label);
  strip.onkeydown=e=>{
   if(!['ArrowRight','ArrowLeft'].includes(e.key))return;
   const next=(e.key==='ArrowRight')===(strip.dir==='ltr')?e.target.nextElementSibling:e.target.previousElementSibling;
   if(next){e.preventDefault();next.click();next.focus({preventScroll:true})}
  };
  strip.onwheel=e=>{
   if(e.deltaX||!e.deltaY||e.ctrlKey||strip.scrollWidth<=strip.clientWidth)return;
   e.preventDefault();strip.scrollLeft+=(strip.dir==='ltr'?1:-1)*e.deltaY
  };
  return strip
 }
 function credit(){
  const a=node('a','wxCredit','נתוני תחזית · Open-Meteo');
  a.href='https://open-meteo.com/';a.target='_blank';a.rel='noopener noreferrer';return a
 }
 function ask(host,q,summary,choices=[],name=''){
  const wrap=node('section','wxPicker'),form=node('form','wxLookup');
  const search=node('input');search.placeholder='עיר או יישוב';search.setAttribute('aria-label',search.placeholder);
  search.value=name;search.autocomplete='off';search.maxLength=72;search.dir='auto';
  const submit=btn('בדיקה','',null);submit.type='submit';
  form.onsubmit=e=>{e.preventDefault();if(search.value.trim())showWeather(host,{...q,place:search.value.trim(),chosen:null})};
  form.append(search,submit);
  wrap.append(node('h3','',summary),form);
  if(host.isConnected&&document.getElementById('quickText'))by('quickText').placeholder='עיר או יישוב…'
  const row=node('div','wxOptions');
  if(choices.length){
   for(const city of choices){
    const b=btn(city.name,'wxChoice',()=>showWeather(host,{...q,chosen:city,place:city.name}));
    b.append(node('small','',[city.admin1===city.name?'':city.admin1,city.country].filter(Boolean).join(' · ')));
    row.append(b)
   }
  }else{
   for(const label of new Set([last?.name,'תל אביב','ירושלים','פריז','לונדון'].filter(Boolean))){
    row.append(btn(label,'',()=>showWeather(host,{...q,place:label,chosen:last?.name===label?last:null})))
   }
  }
  wrap.append(row,node('p','','בפעם הבאה אפשר לשאול גם בלי לציין את שם המקום.'),credit());host.replaceChildren(wrap);
  const labels=choices.map(c=>[c.name,c.admin1===c.name?'':c.admin1,c.country].filter(Boolean).join(', '));
  return {status:'needs_place',summary:labels.length?summary+' '+labels.slice(0,3).join(' או '):summary,choices:labels}
 }
 function render(host,city,data,q){
  const {daily:d,hourly:h,timezone}=data,t=target(q,timezone);
  if(!d.time.includes(t.date)){
   const summary='התחזית זמינה מ־'+stamp(d.time[0])+' עד '+stamp(d.time.at(-1))+'. איזה יום לבדוק?';
   const el=node('div','wxPicker');el.append(node('h3','',summary));
   const opts=node('div','wxOptions');
   d.time.forEach((date,i)=>opts.append(btn(i>1?stamp(date):i?'מחר':'היום','',()=>render(host,city,data,{date,time:t.time}))));
   el.append(opts,credit());host.replaceChildren(el);return {status:'out_of_range',summary,place:city.name}
  }
  const root=node('section','wxView'),hero=node('div','wxHero'),hours=slider('wxHours','בחירת שעה'),facts=node('div','wxFacts');
  const title=node('div','wxWhen');
  hours.dir='ltr';
  const place=btn(null,'wxPlace',()=>ask(host,{date:focus?.date,time:focus?.time},'איפה לבדוק?'));
  place.setAttribute('aria-label','שינוי מקום · '+[city.name,city.country].filter(Boolean).join(', '));
  place.append(node('b','',city.name));
  const change=node('span');change.innerHTML=graphic('next');place.append(change);
  const lower=node('div','wxReading'),temp=node('bdi','wxTemp'),info=node('div'),cond=node('strong'),range=node('small');
  temp.dir='ltr';info.append(cond,range);lower.append(temp,info);hero.append(place,title,lower);
  const weekly=node('div','wxWeek'),weeklyTitle=node('div','wxWeekHead'),rows=node('div','wxRows');
  weekly.append(weeklyTitle,rows);
  root.append(hero,hours,weekly,facts,credit());host.replaceChildren(root);
  const weeks=[];
  function week(start){
   const end=Math.min(d.time.length,start+7);
   const lows=d.temperature_2m_min.slice(start,end),highs=d.temperature_2m_max.slice(start,end);
   const floor=Math.min(...lows),span=Math.max(1,Math.max(...highs)-floor);
   weeklyTitle.replaceChildren(node('strong','',start?'השבוע הבא':'תחזית לשבוע'));
   if(d.time.length>7)weeklyTitle.append(btn(start?'השבוע הנוכחי':'לשבוע הבא','wxMore',()=>week(start?0:7)));
   rows.replaceChildren();weeks.length=0;
   for(let j=start;j<end;j++){
    const low=d.temperature_2m_min[j],high=d.temperature_2m_max[j],prob=d.precipitation_probability_max[j];
    const item=btn(null,'wxWeekDay',()=>{choose(d.time[j],selectedTime,true);host.scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'})});
    const icon=node('span');icon.innerHTML=glyph(d.weather_code[j],true);
    item.dataset.date=d.time[j];item.setAttribute('aria-pressed',String(d.time[j]===selectedDate));
    const scale=node('span','wxScale');scale.style.setProperty('--start',100*(low-floor)/span+'%');scale.style.setProperty('--size',100*(high-low)/span+'%');
    item.append(node('strong','',dayText(j)),node('small','',stamp(d.time[j])),icon,node('bdi','wxRain',Number.isFinite(prob)?Math.round(prob)+'%':'—'),node('bdi','',degree(high)),scale,node('bdi','wxLow',degree(low)));
    item.setAttribute('aria-label',[dayText(j),stamp(d.time[j]),climate(d.weather_code[j],true)[1],'מינימום '+degree(low),'מקסימום '+degree(high),Number.isFinite(prob)?prob+'% סיכוי לגשם':''].join(', '));
    rows.append(item);weeks.push(item)
   }
  }
  let selectedDate,selectedTime=t.time||(t.date===d.time[0]?atHour(t.now):'12:00');
  const dayText=i=>i===0?'היום':i===1?'מחר':weekday(d.time[i]);
  function choose(date,time,smooth){
   const di=d.time.indexOf(date),targetHour=Number(time.slice(0,2));
   if(selectedDate!==date){
    selectedDate=date;
    if(!weeks.some(b=>b.dataset.date===date))week(di>=7?7:0);
    for(const row of weeks)row.setAttribute('aria-pressed',String(row.dataset.date===date));
    hours.replaceChildren();
    h.time.forEach((key,i)=>{
     if(!key.startsWith(date+'T')||!Number.isFinite(h.temperature_2m[i]))return;
     const hour=key.slice(-5),b=btn(null,'wxHour',()=>choose(date,hour,true));
     b.dataset.time=hour;b.dataset.i=i;
     const icon=node('span');icon.innerHTML=glyph(h.weather_code[i],!!h.is_day[i]);
     b.append(node('small','',hour),icon,node('strong','',degree(h.temperature_2m[i])));hours.append(b)
    })
   }
   const slots=[...hours.children],slot=slots.find(b=>+b.dataset.time.slice(0,2)===targetHour)||slots[0];
   if(!slot)throw Error('empty forecast');
   const i=+slot.dataset.i,day=!!h.is_day[i],tempC=h.temperature_2m[i],rain=h.precipitation_probability[i];
   selectedTime=slot.dataset.time;
   focus={date,time:selectedTime,at:Date.now()};
   for(const b of slots)b.setAttribute('aria-pressed',b===slot);
   center(hours,slot,smooth);
   const weather=climate(h.weather_code[i],day)[1];
   hero.querySelector('.opalSky')?.remove();
   const sky=node('div','opalSky');sky.innerHTML=glyph(h.weather_code[i],day);hero.prepend(sky);
   const requested=time!==selectedTime?time:null;
   title.textContent=dayText(di)+' · '+stamp(date)+' · '+(requested?requested+' לפי '+selectedTime:selectedTime+' מקומי');
   temp.textContent=degree(tempC);cond.textContent=weather;
   range.textContent='מינ׳ '+degree(d.temperature_2m_min[di])+' · מקס׳ '+degree(d.temperature_2m_max[di]);
   facts.replaceChildren();
   for(const [label,value] of [['מרגיש כמו',degree(h.apparent_temperature[i])],['סיכוי לגשם',units(rain,'%')],['לחות',units(h.relative_humidity_2m[i],'%')],['רוח',units(h.wind_speed_10m[i],' קמ״ש')]]){
    const stat=node('div');stat.append(node('small','',label),node('bdi','',value));facts.append(stat)
   }
   const hourSummary=dayText(di)+(requested?' ב־'+requested+', על סמך תחזית השעה ':' ב־')+selectedTime+' לפי השעה המקומית, '+weather+', '+degree(tempC)+(Number.isFinite(rain)?' ו־'+Math.round(rain)+'% סיכוי למשקעים.':'.');
   const dailySummary=dayText(di)+' '+climate(d.weather_code[di])[1]+', בין '+degree(d.temperature_2m_min[di])+' ל־'+degree(d.temperature_2m_max[di])+(Number.isFinite(d.precipitation_probability_max[di])?' ועד '+Math.round(d.precipitation_probability_max[di])+'% סיכוי למשקעים.':'.');
   return {status:'ok',place:city.name,country:city.country,date,time:selectedTime,timezone,summary:city.name+' · '+(!t.time&&di>0?dailySummary:hourSummary),temperatureC:Math.round(tempC),precipitationChancePercent:rain,windKmh:h.wind_speed_10m[i],humidityPercent:h.relative_humidity_2m[i],conditions:weather,...(requested?{requestedTime:requested}:{})}
  }
  return choose(t.date,selectedTime,false)
 }
 async function showWeather(host,args={}){
  controller?.abort();const request=controller=new AbortController();
  const parsed=weatherText(args.text||'');
  const q={...parsed,...args};
  if(!q.place&&parsed.place)q.place=parsed.place;
  const name=normalizeCity(q.place);
  const active=()=>host.isConnected&&host.contains(loading)&&controller===request;
  if(pending&&Date.now()-pending.at<120000&&(name||q.chosen||q.text)){
   const answer=clean(q.text).replace(/[?!.,]/g,'').trim();
   const ordinals=[/^(?:1|ה?ראשו(?:ן|נה))$/,/^(?:2|ה?שני(?:יה|ה)?)$/,/^(?:3|ה?שלישי(?:ת)?)$/,/^(?:4|ה?רביעי(?:ת)?)$/,/^(?:5|ה?חמישי(?:ת)?)$/];
   const matched=pending.options?.filter((p,i)=>ordinals[i]?.test(answer)||[p.admin1,p.country].some(n=>n&&[n,'ב'+n].includes(answer)));
   if(matched?.length===1){
    q.chosen=matched[0];q.text=pending.text||'';q.date=pending.date;q.time=pending.time;q.seconds=pending.seconds
   }
   for(const key of ['date','time','seconds'])q[key]??=pending[key]
  }
  if(!name&&!last&&!q.chosen){pending={...q,at:Date.now()};return ask(host,q,'באיזה מקום לבדוק?')}
  const loading=node('div','wxLoading','בודקת את התחזית…');loading.setAttribute('role','status');host.replaceChildren(loading);
  const timeout=setTimeout(()=>request.abort(),6800);
  try{
   let city=q.chosen||(!name||name===last?.name?last:null);
   if(!city){
    if(name.length>72||name.split(/\s+/).length>7||!/^[\p{L}\p{M}., '"-]+$/u.test(name))return ask(host,q,'מה שם היישוב?');
    const options=await locate(name,request.signal);
    if(!active())return {status:'cancelled',summary:''};
    if(options.length!==1){pending={...q,options,at:Date.now()};return ask(host,q,options.length?'לאיזה מקום התכוונת?':'לא מצאתי את היישוב. אפשר לנסות שם אחר?',options,name)}
    city=options[0]
   }
   const data=await forecast(city,request.signal);
   if(!active())return {status:'cancelled',summary:''};
   const result=render(host,city,data,q);
   if(host.isConnected&&document.getElementById('quickText'))by('quickText').placeholder='מקום, יום או שעה…';
   last=city;pending=null;
   try{localStorage.setItem(lastPlaceKey,JSON.stringify(city))}catch{}
   return result
  }catch(e){
   if(!active())return {status:'cancelled',summary:''};
   const summary='לא הצלחתי לקבל תחזית עדכנית. אפשר לנסות שוב.';
   const wrap=node('div','wxPicker'),row=node('div','wxOptions');
   row.append(btn('ניסיון נוסף','',()=>showWeather(host,q)),btn('בחירת יישוב','',()=>ask(host,q,'איפה לבדוק?')));
   wrap.append(node('h3','',summary),row);host.replaceChildren(wrap);
   return {status:'error',summary}
  }finally{clearTimeout(timeout)}
 }
 return {showWeather,weatherText}
})();
