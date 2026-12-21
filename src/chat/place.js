// Static coordinates only. The map-like marker is drawn locally. Nothing is
// fetched, and a browser fix can only be requested by pressing its own key.
function showPlace(t,destination){
 const direct=destination!=='whatsapp';
 if(sharing)return notice(l('שיתוף כבר מתבצע','Sharing in progress'));
 const pane=node('div','selPane waPlace'),head=node('div','selHead'),info=node('div','selDescription');
 const title=l('שיתוף מיקום','Share location');
 const recipient=node('small');recipient.append(l('אל ','To '),node('bdi','',t.name));
 info.append(node('strong','',title),recipient);
 const close=btn('','selClose',back);close.setAttribute('aria-label',l('סגירה','Close'));close.append(iconEl('x'));
 head.append(avatar(t),info,close);
 const form=node('form','selList'),preview=node('div','waPlacePreview'),name=node('strong'),address=node('span'),coords=node('bdi');
 const marker=iconEl('waPlacePin','waMarker');
 name.dir=address.dir='auto';coords.dir='ltr';
 preview.append(marker,name,address,coords);form.append(preview);
 const pair=node('div','waCoords');
 function field(parent,key,label,placeholder,required){
  const wrap=node('label','',label),input=node('input');
  input.name=key;input.dir=required?'ltr':'auto';input.required=required;
  input.autocomplete='off';input.spellcheck=false;
  input.placeholder=placeholder;input.maxLength=required?64:1024;
  wrap.append(input);parent.append(wrap);return input
 }
 const lat=field(pair,'lat',l('קו רוחב','Latitude'),'−90 … 90',true);
 const lon=field(pair,'lon',l('קו אורך','Longitude'),'−180 … 180',true);
 const status=node('div','waPlaceStatus');
 status.setAttribute('role','status');
 const heading=l('מיקום קבוע','Static location'),hint=l('אפשר להדביק צמד קואורדינטות בשדה אחד','Paste a coordinate pair into either field');
 const send=btn(direct?viaGenie():l('שיתוף מיקום','Share location'),'selPrimary',submit);
 let serial=0,fix;
 const present=()=>pane.isConnected&&active===t&&window.waChat.live;
 if(window.GenieWhatsApp?.desktop&&window.isSecureContext&&navigator.geolocation?.getCurrentPosition){
  fix=btn(l('שימוש חד־פעמי במיקום הנוכחי','Use current location once'),'waLocate',e=>{
   if(!e.isTrusted||!present()||sharing||fix.disabled)return;
   const token=++serial;
   fix.disabled=true;status.textContent=l('מאתר מיקום…','Locating…');
   const finish=position=>{
    if(!present()||serial!==token)return;
    fix.disabled=false;
    if(!position){status.textContent=l('המיקום לא זמין. אפשר להזין קואורדינטות','Location unavailable. Enter coordinates instead.');return}
    lat.value=String(position.coords.latitude);lon.value=String(position.coords.longitude);refresh()
   };
   try{navigator.geolocation.getCurrentPosition(finish,()=>finish(null),{maximumAge:0,timeout:15000})}catch{finish(null)}
  });
  form.append(fix)
 }
 form.append(pair);
 const place=field(form,'title',l('שם המקום','Place name'),l('לא חובה','Optional'));
 const street=field(form,'address',l('כתובת','Address'),l('לא חובה','Optional'));
 function coordinate(input,max){
  const s=input.value.trim().replace('−','-');
  if(!s||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s))return null;
  const n=Number(s);
  return Number.isFinite(n)&&Math.abs(n)<=max?n:null
 }
 function refresh(event){
  if([lat,lon].includes(event?.target)){
   serial++;if(fix)fix.disabled=false;
   const values=event.target.value.trim().split(/\s*[,;]\s*/);
   if(values.length===2&&values.every(Boolean))[lat.value,lon.value]=values
  }
  const a=coordinate(lat,90),b=coordinate(lon,180);
  const good=a!==null&&b!==null,bad=!!(lat.value&&a===null||lon.value&&b===null);
  const title=place.value.trim(),line=street.value.trim();
  name.textContent=title||heading;address.textContent=line;address.hidden=!line;
  coords.textContent=good?a+', '+b:'— , —';
  send.disabled=!good||sharing;
  status.textContent=bad?l('יש לבדוק את טווח הקואורדינטות','Check the coordinate ranges'):good?
   direct?l('יישלח קישור למיקום קבוע ב־Google Maps','Shares a Google Maps link to this static pin'):l('יישלח מיקום קבוע ללא מעקב','One static pin. No live tracking.'):hint;
  return good?{lat:a,lon:b,name:title,address:line}:null
 }
 async function submit(e){
  e.preventDefault();
  if(!present()||sharing)return;
  const value=refresh();
  if(!value||!matches(t,destination))return;
  sharing=true;serial++;form.inert=true;send.disabled=true;
  status.textContent=l('בשליחה…','Sending…');
  let result;
  try{
   result=await shareItem(t,destination,status,fileLabel('waPlacePin',value.name||heading),()=>
    direct?directText(t,destination,[value.name,value.address,
     'https://maps.google.com/?q='+value.lat+','+value.lon].filter(Boolean).join('\n')):window.waChat.sharePlace(t,value))
  }
  finally{sharing=false}
  if(!present())return;
  if(direct&&result.error){
   form.inert=false;if(fix)fix.disabled=false;
   refresh();status.textContent=l('המסירה לא אושרה. כדאי לבדוק את השיחה לפני ניסיון נוסף.','Delivery unconfirmed. Check the chat before retrying.');return
  }
  if(result.error==='cancelled'){
   form.inert=false;if(fix)fix.disabled=false;
   refresh();send.focus({preventScroll:true});return
  }
  hideTray();
  if(!result.error)return notice(result.cached===false?l('נשלח, העותק המקומי לא נשמר','Sent without a local copy'):l('המיקום נשלח','Location shared'));
  if(['uncertain','connection','timeout'].includes(result.error))return notice(l('מצב השליחה לא ידוע. יש לבדוק את השיחה לפני ניסיון נוסף','Delivery uncertain. Check the chat before trying again.'));
  notice(l('לא ניתן לשתף מיקום כעת','Unable to share this location'))
 }
 if(!direct)bindWhatsAppTap?.(send,()=>present()&&{op:'sendPlace',jid:t.jid,place:refresh()});
 form.oninput=refresh;form.onsubmit=submit;
 pane.append(head,form,status,send);shade.replaceChildren(pane);
 shade.setAttribute('aria-label',title);shade.dataset.tray='place';shade.hidden=false;
 by('room').inert=true;by('photo').setAttribute('aria-expanded','true');
 refresh();close.focus({preventScroll:true})
}
