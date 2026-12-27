// Bind to the same renderer for first load, paging and replacement after sync.
// Each marker is checked for uniqueness by the installed-app builder.
module.exports=(patch,src)=>{
 patch('function addPost(post,target=stream,replacing=false){',`function addPost(post,target=stream,replacing=false){
 const row=buildMessageRow(post,target,replacing);
 window.chatSelection?.decorateShare(row,post);
 return row
}
function buildMessageRow(post,target,replacing=false){`);
 patch(' function mediaLabel(p){',src('message-share.js')+'\n function mediaLabel(p){');
 patch(' return {bindReplySwipe,invalidate,',' return {decorateShare:webShares.decorate,bindReplySwipe,invalidate,');
 patch(' function resetBatch(){',' function resetBatch(){\n  webShares.reset()');
 patch('  bar.replaceChildren(cancel,count);',`  bar.replaceChildren(cancel,count);
  webShares.selection(items,!!p&&!section&&!preparing)`);
 patch('!quickReactions.contains(e.target)&&!bar.contains(e.target)',
  '!webShares.tray.contains(e.target)&&!quickReactions.contains(e.target)&&!bar.contains(e.target)');
 patch(' function forward(s,text=content(s.post),items=[s],resume){',` function forward(s,text=content(s.post),items=[s],resume){
  const initialText=text,unchanged=webShares.guard(items);`);
 patch('      forward(s,text,items,state)',`      if(!unchanged())return close();
      forward(s,initialText,items,state)`);
 patch("  const source=s.chat.wa?window.waChat.rows:chats;",`  const source=s.chat.wa?window.waChat.rows:chats;
  webShares.sheet(list);`);
 patch('     const state={query:field.value,top:list.scrollTop,recipient};',`     const state={query:field.value,top:list.scrollTop,recipient};
     const address=recipient.jid;`);
 patch('     review.append(preview,confirm,previous)',`     webShares.sheet(review,recipient);
     review.append(preview);
     if(!label)webShares.addNote(review,text,value=>text=value);
     review.append(confirm,previous)`);
 patch('if(!items.every(valid)||label&&(!recipient.wa||',
  'if(!unchanged()||!webShares.canForward(items)||recipient.jid!==address||label&&(!recipient.wa||');
 patch('  if(media||canText&&!values.some(x=>mediaLabel(x)))tool(\'forward\',',
  '  if(webShares.canForward(items)&&(media||canText&&!values.some(x=>mediaLabel(x))))tool(\'forward\',');
};
