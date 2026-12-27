// Bind to the same renderer for first load, paging and replacement after sync.
// Each marker is checked for uniqueness by the installed-app builder.
module.exports=(patch,src)=>{
 patch('function addPost(post,target=stream,replacing=false){',`function addPost(post,target=stream,replacing=false){
 const row=buildMessageRow(post,target,replacing);
 window.chatSelection?.decorateShare(row,post);
 return row
}
function buildMessageRow(post,target,replacing=false){`);
 patch(' function mediaLabel(p){',[src('message-share.js'),src('press-menu.js'),src('send-to.js'),' function mediaLabel(p){'].join('\n'));
 patch(' return {bindReplySwipe,invalidate,',' return {decorateShare:webShares.decorate,iosQuote:iosMenu.quote,iosRoom:iosMenu.room,bindReplySwipe,invalidate,');
 patch(' function resetBatch(){',' function resetBatch(){\n  iosMenu.reset();webShares.reset()');
 patch(' function show(s){',' function show(s){\n  if(s.post&&bar.hidden&&shade.hidden&&valid(s)&&iosMenu.show(s,press))return;');
 patch(' return {draw,stop,float,rebind,',' return {choose,draw,stop,float,rebind,');
 patch("  if(chosen.has(key))chosen.delete(key);else chosen.set(key,s);",`  if(!iosMenu.accept(s))return;
  if(chosen.has(key))chosen.delete(key);else chosen.set(key,s);`);
 patch("  if(target?.wa)formatLinkedPreview(label,label.textContent,target.mentions);".trimStart(),
  "if(target?.wa)formatLinkedPreview(label,label.textContent,target.mentions);\n window.chatSelection?.iosQuote(target,label);");
 patch("const scrollTo=replaceRoomTimeline(t,match);","const scrollTo=replaceRoomTimeline(t,match);window.chatSelection?.iosRoom(t);");
 patch("window.chatSelection?.close();dismissChatExtras();","window.chatSelection?.iosRoom(null);window.chatSelection?.close();dismissChatExtras();");
 patch("  beginUpload,cancelInboxOpen,callHeader,activity:chatActivity,","  beginUpload,cancelInboxOpen,callHeader,activity:chatActivity,openGroupCreator,");
 // Keep the group creator's existing review and confirmation, including
 // its membership warning. Translate only static labels at build time.
 const creator=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/chat/group-create.js'),'utf8').trim();
 const labels=JSON.parse(src('group-labels.json'));
 patch(creator,creator.replace('function openGroupCreator(){','function openGroupCreator(onReady){')
  .replace("panel.dir='rtl';panel.lang='he'","panel.dir=stage.dir;panel.lang=inboxLabel('he','en')")
  .replace(/'([^'\n]*[א-ת][^'\n]*)'/g,(literal,key)=>{
   if(!labels[key])throw Error('Missing web group label '+key);
   const title='inboxLabel('+literal+','+JSON.stringify(labels[key])+')';
   return key==='פתיחת הקבוצה'?"(typeof onReady==='function'?inboxLabel('בחירת הקבוצה','Select group'):"+title+")":title
  }));
 patch("   const data=result;dismiss();","   const data=result;dismiss();\n   if(typeof onReady==='function'&&data.created&&data.cached){onReady(data);return}");
 patch('  if(commit&&d.distance>=48)replyTo(d)','  iosMenu.spring(d,commit);if(commit&&d.distance>=48)replyTo(d)');
 patch("  d.element.style.translate=Math.sign(dx)*shift+'px 0';","  d.offset=Math.sign(dx)*shift;d.element.style.translate=d.offset+'px 0';");
 patch('  bar.replaceChildren(cancel,count);',`  bar.replaceChildren(cancel,count);
  if(p&&iosMenu.batch(items,cancel))return;
  webShares.selection(items,!!p&&!section&&!preparing)`);
 patch('!quickReactions.contains(e.target)&&!bar.contains(e.target)',
  'shade.hidden&&!webShares.tray.contains(e.target)&&!quickReactions.contains(e.target)&&!bar.contains(e.target)');
 patch("  if(!bar.hidden){if(section&&!preparing){",`  if(!shade.hidden&&shade.querySelector('.ipDelete')&&returnStep){returnStep();return true}
  if(!bar.hidden){if(section&&!preparing){`);
 patch(' shade.onclick=e=>{if(e.target===shade)close()};',` shade.onclick=e=>{
  if(e.target!==shade)return;
  if(returnStep&&shade.querySelector('.ipDelete,.ipPicker'))returnStep();else close()
 };`);
 patch(' function forward(s,text=content(s.post),items=[s],resume){',` function forward(s,text=content(s.post),items=[s],resume){
  if(iosMenu.enabled()&&s.chat.wa)return sendTo(items);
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
