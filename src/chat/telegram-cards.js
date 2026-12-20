// Read-only Telegram shares. Reuse the same card styles as WhatsApp without
// importing contacts, opening a map or interpreting the content as markup.
window.telegramCards=(()=>{
 const tr=(en,he)=>stage.dir==='ltr'?en:he;
 function poll(c){
  const card=node('div','waShared tgPoll'),type=c.quiz?tr('Quiz','חידון'):tr('Poll','סקר');
  const status=c.closed?tr('Closed','הסתיים'):tr('Read only','לקריאה בלבד');
  const header=node('div','tgPollStatus',type+' · '+status);
  header.prepend(iconEl('poll'));
  card.append(header,node('bdi','tgQuestion',c.question));
  const choices=node('ul','tgOptions');
  for(const option of c.options){
   const row=node('li','tgOption');
   row.append(node('bdi','',option.text));
   if(Number.isSafeInteger(option.votes)){
    row.append(node('bdi','tgVotes',String(option.votes)));
    if(c.total>0){
     const bar=node('span','pollBar');
     bar.style.setProperty('--votes',Math.min(100,100*option.votes/c.total)+'%');
     row.append(bar)
    }
   }
   choices.append(row)
  }
  card.append(choices);
  if(Number.isSafeInteger(c.total))card.append(node('div','waCardSub',tr('Voters','מצביעים')+' · '+c.total));
  return card
 }
 function render(post,bubble){
  const c=post.card;
  if(!c)return;
  if(c.kind==='poll'){bubble.append(poll(c));return}
  const place=c.kind==='location';
  if(!place&&c.kind!=='contact')return;
  const card=node('div','waShared'),entry=node('div','waCardEntry'),info=node('div','waCardInfo');
  const title=place?c.title||tr('Shared location','מיקום משותף'):c.name||tr('Contact','איש קשר');
  const name=node('strong','',title);name.dir='auto';info.append(name);
  if(place&&c.address){
   const address=node('div','waCardSub',c.address);address.dir='auto';info.append(address)
  }
  const sub=place?c.latitude.toFixed(5)+', '+c.longitude.toFixed(5):c.phone;
  if(sub){const value=node('div','waCardSub',sub);value.dir='ltr';info.append(value)}
  entry.append(iconEl(place?'pin':'people','waCardIcon'),info);
  card.append(entry);bubble.append(card)
 }
 return {render}
})();
