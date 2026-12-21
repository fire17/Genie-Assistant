// Never load a remote map preview, or look up a shared number before a tap.
 function sharedItems(p,bubble){
  const card=node('div','waShared'),en=stage.dir==='ltr';
  const entry=(title,subtitle,isPlace)=>{
   const item=node('div','waCardEntry'),tag=iconEl(isPlace?'pin':'people','waCardIcon');
   const name=node('strong','',title),details=node('div','waCardInfo');
   name.dir='auto';details.append(name);
   if(subtitle){const sub=node('div','waCardSub',subtitle);sub.dir=isPlace?'auto':'ltr';details.append(sub)}
   item.append(tag,details);card.append(item);return details
  };
  function action(label,run){
   const key=button(label,e=>{
    e.stopPropagation();
    if(!e.isTrusted||!key.isConnected||glass.dataset.picking||active?.jid!==p.jid)return;
    run(key)
   },'waCardAction');
   card.append(key)
  }
  const place=p.shared.place;
  if(place){
   const coord=place.lat.toFixed(5)+', '+place.lon.toFixed(5);
   const details=entry(place.name||(en?'Shared location':'מיקום משותף'),place.address,true);
   const line=node('div','waCardSub',coord);line.dir='ltr';details.append(line);
   action(en?'Open in Maps':'פתיחה במפות',async key=>{
    const url='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(place.lat+','+place.lon);
    if(typeof host?.openWeb==='function')host.openWeb(url);
    else if(await window.genieConsent({title:en?'Open this location in Google Maps?':'לפתוח את המיקום במפות Google?',
     detail:coord,dir:'ltr',action:en?'Open in Maps':'פתיחה במפות',trigger:key,
     valid:()=>active?.jid===p.jid&&!glass.dataset.picking}))
     window.open(url,'_blank','noopener,noreferrer')
   })
  }else{
   let offset=0;
   const contacts=p.shared.contacts;
   function next(key){
    key?.remove();
    for(const c of contacts.slice(offset,offset+3)){
     entry(c.name,c.phone,false);
     if(c.phone)action(p.direct?(en?'Open chat in WhatsApp':'פתיחת שיחת WhatsApp'):(en?'Message':'שליחת הודעה'),btn=>selectContact(btn,{phone:c.phone},active));
     offset++
    }
    if(contacts.length>offset)action((en?'More contacts':'עוד אנשי קשר')+' ('+(contacts.length-offset)+')',next)
   }
   next()
  }
  bubble.append(card)
 }
