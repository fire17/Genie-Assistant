 // A live subtitle replaces only the preview. Keep the actual nodes (including
 // formatted drafts and receipts) so clearing presence doesn't rebuild a row.
 const typingIndicator=(()=>{
  const states=new WeakMap();
  function paint(host,kind,names,inbox){
   if(!host)return;
   let state=states.get(host);
   if(state&&state.line.parentNode!==host){
    // A normal render has already supplied a newer subtitle.
    states.delete(host);delete host.dataset.activity;state=null
   }
   if(!kind){
    if(state){
     state.line.replaceWith(...state.saved);delete host.dataset.activity;states.delete(host)
    }
    return
   }
   const ltr=stage.dir==='ltr',routed=!inbox&&glass.hasAttribute('data-feed-route');
   const people=names.map(name=>String(name||'').replace(/[\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim()).filter(Boolean);
   const sig=JSON.stringify([kind,ltr,routed,people]);
   if(state?.sig===sig)return;
   if(!state){
    const line=node(inbox?'small':'span','waActivity');
    const saved=Array.from(host.childNodes).filter(n=>!inbox||!n.matches?.('.count,.marker'));
    if(!inbox)line.setAttribute('role','status');
    const person=node('span','waActivityPeople'),action=node('span','waActivityAction');
    const dots=node('span','waActivityDots');
    dots.setAttribute('aria-hidden','true');
    dots.append(node('span','','…'),node('i'),node('i'),node('i'));
    line.append(person,action,dots);
    for(const child of saved)child.remove();
    host.prepend(line);
    state={line,saved,person,action};states.set(host,state)
   }
   const {line,person,action,saved}=state;
   state.sig=sig;host.dataset.activity=kind;
   line.dir=ltr?'ltr':'rtl';line.lang=ltr?'en':'he';
   // The active send route and the latest preview can be from a different provider.
   const showSource=inbox?saved.some(n=>n.matches?.('.feedMark')):routed;
   const mark=line.querySelector('.feedMark');
   if(showSource&&!mark)line.prepend(window.chatFeeds.icon('whatsapp'));
   if(!showSource)mark?.remove();
   // A combined state belongs to different people. Never attribute both
   // activities to one contact, and keep the compact header readable.
   const named=people.length&&(kind!=='both'||inbox&&people.length>1);
   person.replaceChildren();
   if(named){
    person.append(node('bdi','',people[0]));
    if(people.length===2)person.append(ltr?' and ':' ו',node('bdi','',people[1]));
    if(people.length>2){
     const count=node('bdi','','+'+(people.length-1));count.dir='ltr';person.append(' ',count)
    }
   }
   const compact=routed||people.length;
   const verb=ltr?{typing:'Typing',recording:compact?'Recording':'Recording audio',both:'Typing and recording'}:
    {typing:'בהקלדה',recording:compact?'בהקלטה':'בהקלטת הודעה קולית',both:'בהקלדה ובהקלטה'};
   action.textContent=!named?verb[kind]:!ltr?' '+verb[kind]:
    (people.length===1?' is ':' are ')+verb[kind].toLowerCase()
  }
  return {
   header:(small,kind,names=[])=>paint(small,kind,names,false),
   row:(contact,kind,names=[])=>paint(contact?.querySelector('.summary'),kind,names,true)
  }
 })();
