// Small, deterministic fallback for an unpaired device. Interpret only
// explicit standalone instructions. Other phrases are literal dictation.
function deviceEdit(heard,draft,selection,caret){
 const raw=heard.trim(),cmd=raw.replace(/[.?!。]+$/u,'').trim();
 if(/^(undo|בטל|בטלי)$/iu.test(cmd))return {action:'undo'};
 if(/^(redo|בצע שוב|בצעי שוב)$/iu.test(cmd))return {action:'redo'};
 if(/^(read (it |that )?back|read (the )?(whole )?(draft|message)|תקריאי? (לי )?(את )?(ההודעה|הטיוטה))$/iu.test(cmd))return {action:'read',text:'@all'};
 if(/^(read (the )?last sentence|תקריאי? (את )?המשפט האחרון)$/iu.test(cmd))return {action:'read',text:'@last:1:sentences'};
 const scope=selection?draft.slice(...selection):draft;
 const swap=cmd.match(/^(?:change|replace) (.+?) (?:to|with) (.+)$/iu)||cmd.match(/^(?:תשני|תשנה|תחליפי|תחליף) (?:את )?(.+?) (?:ב|ל)[־-]?(.+)$/u);
 if(swap){
  const matches=[...scope.matchAll(new RegExp('(?<![\\p{L}\\p{N}])'+swap[1].replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','giu'))];
  if(matches.length!==1)return {action:'ask',text:matches.length?'Select the occurrence to replace.':'Select the words to change and try again.'};
  const index=(selection?.[0]||0)+matches[0].index;
  return {action:'write',text:draft.slice(0,index)+swap[2]+draft.slice(index+matches[0][0].length)}
 }
 const [a,b]=selection||[caret,caret];
 const phrase=/^(?:add (?:a )?red heart(?: emoji)?|תוסי(?:ף|פי) לב אדום)$/iu.test(cmd)?'❤️':
   /^(?:new line|שורה חדשה)$/iu.test(cmd)?'\n':raw.replace(/^(?:write literally|תכתבי? בדיוק)[, ]+/iu,'');
 if(!phrase)return {action:'keep'};
 const start=draft.slice(0,a),end=draft.slice(b);
 const space=start&&!/\s$/u.test(start)&&!/^[\s,!.?]/u.test(phrase)?' ':'';
 const post=end&&!/^[\s,!.?]/u.test(end)&&!/\s$/u.test(phrase)?' ':'';
 // Insert at the caret, without changing the characters on either side.
 return {action:'write',text:start+space+phrase+post+end,caret:a+space.length+phrase.length}
}
