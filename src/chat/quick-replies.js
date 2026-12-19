// The host retains the opaque reply IDs. A tap identifies a choice on the
// exact received message, independently of the composer and its send route.
const answering=new Set();
// A search or a long scroll can put the requested row outside the live
// sync window. On a history change, re-read only that row from local storage.
let awaitingButtons=null;
async function recoverButtons(t){
 const job=awaitingButtons,index=t.posts.findIndex(p=>p.id===job.id),post=t.posts[index];
 if(!post||post.quickReplies||post.kind!=='text'||job.until<Date.now()){
  awaitingButtons=null;return
 }
 const result=await readWindow('thread',{jid:t.jid,id:post.id,phase:'buttons'});
 if(active!==t||job!==awaitingButtons||t.posts[index]!==post)return;
 const fresh=result.messages?.find(p=>p.id===post.id);
 if(!fresh?.quickReplies||fresh.mine||fresh.text!==post.text)return;
 awaitingButtons=null;
 const row=[...stream.querySelectorAll('.post')].find(el=>el.chatPost===post);
 if(!row)return;
 post.quickReplies=fresh.quickReplies;post.quickReplyRevision=fresh.quickReplyRevision;
 row.replaceWith(addPost(post,document.createDocumentFragment(),true))
}
function renderQuickReplies(post,bubble){
 const {jid,id,quickReplies:labels,quickReplyRevision:revision}=post;
 if(post.mine||post.kind!=='text'||!jid||!id||!Array.isArray(labels)||!labels.length||
    !/^[a-f0-9]{64}$/.test(revision)||!labels.every(s=>typeof s==='string'&&s.trim()))return;
 const group=node('div','waQuickReplies');
 group.dataset.revision=revision;
 group.setAttribute('role','group');
 group.setAttribute('aria-label',stage.dir==='ltr'?'Quick replies':'תגובות מהירות');
 const key=JSON.stringify([jid,id]);
 function setBusy(group,busy){
  group.setAttribute('aria-busy',String(busy));
  for(const b of group.querySelectorAll('button'))b.disabled=busy
 }
 async function answer(e,offset){
  e.stopPropagation();
  const t=active;
  if(!live||!t?.wa||t.jid!==jid||!stream.contains(group)||answering.has(key))return;
  answering.add(key);
  setBusy(group,true);
  try{
   const result=await ask('quickReply',{jid,id,offset,revision});
   if(!live)return;
   if(result.error||!result.id){
    if(active!==t)return;
    if(result.error==='changed'){
     notice(inboxLabel('האפשרויות השתנו. יש לבדוק את ההודעה','Options changed. Check the message.'));
     changed()
    }else if(result.error==='uncertain'||result.error==='timeout'){
     notice(inboxLabel('יש לבדוק ב־WhatsApp לפני ניסיון נוסף','Check WhatsApp before trying again.'))
    }else if(result.error!=='cancelled')notice(inboxLabel('התגובה לא נשלחה. נסו שוב','Reply failed. Try again.'));
    return
   }
   changed();
   if(active!==t)return;
   if(t.historical&&result.cached){await messages(t,'open');return}
   if(!t.posts.some(p=>p.id===result.id)){
    const sent={wa:true,jid,id:result.id,at:result.at,mine:true,kind:'text',text:labels[offset],
     reply:post.text,replyId:id,replyMine:false,replyAuthor:post.sender};
    t.posts.push(sent);addPost(sent);stream.scrollTop=stream.scrollHeight
   }
  }finally{
   answering.delete(key);
   // A receipt or edit may replace the original row during the send.
   if(group.isConnected)setBusy(group,false);
   else if(active?.jid===jid)for(const el of stream.querySelectorAll('.waQuickReplies'))
    if(el.closest('.post')?.dataset.waId===id)setBusy(el,false)
  }
 }
 labels.forEach((label,index)=>{
  const option=button('',e=>answer(e,index),'waQuickReply');
  option.dataset.waAnswer=String(index);
  const title=node('bdi','',label);title.dir='auto';
  option.append(iconEl('draftBack'),title);
  group.append(node('div','waReplyRule'),option)
 });
 if(answering.has(key))setBusy(group,true);
 bubble.classList.remove('inlineStamp');
 bubble.append(group)
}
