// Send display values only. Do not pass peers, poll option IDs, voter lists,
// location access hashes or contact vCards through the shared feed.
const label=value=>typeof value==='string'?value.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,'').trim():'';
const count=n=>Number.isSafeInteger(n)&&n>=0;

export function describeCard(message){
 try{
  if(message.isContentProtected||message.ttlPeriod||message.raw?.media?.ttlSeconds)return;
  const m=message.media;
  if(!m||m.ttlSeconds||m.hasSpoiler)return;
  if(m.type==='poll'){
   const question=label(m.question);
   if(!question)return;
   const closed=!!m.isClosed,visible=closed||!m.hideResultsUntilClose;
   // The SDK's convenience getters return 0 even when results are hidden.
   // Use the matched per-answer result, which also handles shuffled answers.
   const options=m.answers.map(answer=>{
    const text=label(answer.text),votes=answer.result?.voters;
    return visible&&count(votes)?{text,votes}:{text}
   });
   if(!options.length||options.some(o=>!o.text))return;
   const card={kind:'poll',question,options,closed,quiz:!!m.isQuiz};
   if(visible&&count(m.results?.totalVoters))card.total=m.results.totalVoters;
   return card
  }
  if(m.type==='contact'){
   const name=[label(m.firstName),label(m.lastName)].filter(Boolean).join(' ');
   const raw=label(m.phoneNumber);
   const phone=/^\+?[0-9() .-]+$/.test(raw)&&/\d/.test(raw)?raw:'';
   if(name||phone)return {kind:'contact',name,phone}
  }
  if(m.type==='location'||m.type==='venue'){
   const {latitude,longitude}=m.type==='venue'?m.location:m;
   if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180)return;
   const card={kind:'location',latitude,longitude};
   if(m.type==='venue'){card.title=label(m.title);card.address=label(m.address)}
   return card
  }
 }catch{} // An unsupported share must not suppress the surrounding messages.
}
