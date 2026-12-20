// Suggest a new search, never a recipient. No message bodies, external
// services or persistent search index. Only scan a settled empty result.
const nameHints=(()=>{
 // Geresh, gershayim and their keyboard variants join letters. Hyphens
 // and Hebrew maqaf separate words, including inside compound surnames.
 const clean=s=>s.normalize('NFD').replace(/[\p{M}׳״’‘ʼ'“”"]/gu,'').toLowerCase();
 const fold=s=>s.replace(/[^a-zא-ת]+/g,' ').trim();
 const enough=s=>s.replace(/ /g,'').length>=3?s:'';
 const en='ertyuiopasdfghjkl;zxcvbnm,.',he='קראטוןםפשדגכעיחלךףזסבהנמצתץ';
 function swap(q){
  const [keys,out]=/[א-ת]/.test(q)?[he,en]:[en,he];
  let word='';
  for(const c of q){
   if(c===' '){word+=c;continue}
   const i=keys.indexOf(c);
   if(i<0)return '';
   word+=out[i]
  }
  return fold(word)
 }
 // One dropped, added, replaced or transposed character. Linear in the
 // shorter word with no edit-distance matrix on the UI thread.
 function close(a,b){
  if(a.length<4||Math.abs(a.length-b.length)>1)return false;
  if(a.length>b.length)[a,b]=[b,a];
  let i=0;
  while(i<a.length&&a[i]===b[i])i++;
  if(a.length!==b.length)return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1)||
   a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2)
 }
 let frame=0;
 function cancel(){cancelAnimationFrame(frame);frame=0}
 function suggest(candidates){
  const empty=chatRows.querySelector('.empty'),raw=search.value.trim(),keys=clean(raw);
  if(!empty||!/^[a-zא-ת;,.\s־‐‑-]+$/u.test(keys)||!/[a-zא-ת]/.test(keys))return;
  // A comma types ת on the Hebrew keyboard. Count letters in each
  // layout separately, after normalizing accent and vowel marks.
  const q=enough(fold(keys)),alternate=enough(swap(keys)),results=[];
  if(!q&&!alternate)return;
  function check(name){
   if(!name||(search.maxLength>0&&name.length>search.maxLength)||results.some(r=>r.name===name))return;
   const normal=fold(clean(name));
   if(!normal)return;
   // Require the start of a word, even for a phrase after the given name.
   const words=' '+normal+' ';
   const score=q&&words.includes(' '+q+' ')?0:
    alternate&&words.includes(' '+alternate+' ')?1:
    q&&words.includes(' '+q)?2:
    alternate&&words.includes(' '+alternate)?3:
    q&&(q.includes(' ')?close(q,normal):normal.split(' ').some(s=>close(q,s)))?4:5;
   if(score===5||name.trim()===raw||results.length===3&&score>=results[2].score)return;
   results.push({name,score});results.sort((a,b)=>a.score-b.score);
   if(results.length>3)results.pop()
  }
  function step(){
   frame=0;
   if(!empty.isConnected||document.hidden||active||search.value.trim()!==raw)return;
   const start=performance.now();
   for(let i=0;;i++){
    const next=candidates.next();
    if(next.done)break;
    check(next.value);
    if(i%32===31&&performance.now()-start>2){frame=requestAnimationFrame(step);return}
   }
   if(!results.length)return;
   const hints=node('div','nameHints'),label=inboxLabel('אולי התכוונת ל…','Did you mean…');
   hints.setAttribute('role','group');hints.setAttribute('aria-live','polite');hints.setAttribute('aria-label',label);
   hints.append(node('span','',label));
   const keyboard=inboxLabel('שפת מקלדת אחרת','Other keyboard');
   const reasons=[inboxLabel('אותן אותיות','Matching letters'),keyboard,
    inboxLabel('תחילת שם','Name prefix'),keyboard,inboxLabel('כתיב דומה','Similar spelling')];
   for(const {name,score} of results){
    const option=btn(null,'',()=>{
     if(!option.isConnected||search.value.trim()!==raw)return;
     search.value=name;search.focus({preventScroll:true});
     search.dispatchEvent(new Event('input',{bubbles:true}))
    });
    option.append(node('bdi','',name),node('small','',reasons[score]));hints.append(option)
   }
   empty.lastElementChild.before(hints)
  }
  frame=requestAnimationFrame(step)
 }
 return {cancel,suggest}
})();
