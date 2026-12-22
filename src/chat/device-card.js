// A read-only view of one device contact. Fields stay plain text, including
// URLs and notes. Picking an SMS number changes the route, never sends.
lineArt.contactBook='M5 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2ZM3 7h4m-4 5h4m-4 5h4m8.5-8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM9 17.5c0-4.6 8-4.6 8 0';
function deviceCardView(body,card,chooseSms){
 const l=profileLabel,root=node('section','deviceCard');
 const fields=card.fields||[];
 const hero=node('div','deviceIdentity'),name=node('bdi','',card.name||l('איש קשר','Contact'));
 hero.append(iconEl('contactBook'),name);root.append(hero);
 const numbers=node('section'),list=node('div','infoBlock');
 let picking=false;
 for(const {number,label,primary} of card.phones){
  const row=chooseSms?btn(null,'deviceNumber',async e=>{
   if(!e.isTrusted||picking||!row.isConnected)return;
   picking=true;
   try{await chooseSms(number,row)}finally{picking=false}
  }):node('div','deviceNumber');
  const copy=node('span','deviceLine'),type=node('span','deviceType');
  type.append(node('bdi','',label||l('טלפון','Phone')));
  if(primary)type.append(node('span','devicePrimary',l('ראשי','Primary')));
  const phone=node('bdi','devicePhone',number);phone.dir='ltr';
  copy.append(type,phone);row.append(copy);
  if(chooseSms){
   const action=node('span','deviceSms','SMS');action.prepend(iconEl('bubble'));
   row.append(action);
   row.setAttribute('aria-label',[l('כתיבת SMS למספר','Compose SMS to'),number,type.firstChild.textContent,
    primary&&l('ראשי','Primary')].filter(Boolean).join(' '))
  }
  list.append(row)
 }
 numbers.append(sectionTitle(l('מספרי טלפון','Phone numbers')),list);root.append(numbers);
 const labels={Name:'שם',Nickname:'כינוי',Email:'דוא״ל',Company:'חברה',Title:'תפקיד',Department:'מחלקה',
  'Job description':'תיאור התפקיד',Office:'משרד',Address:'כתובת',Website:'אתר',Birthday:'יום הולדת',
  Anniversary:'יום נישואין',Date:'תאריך',Relation:'קשר',Note:'הערה'};
 const details=node('section'),values=node('dl','infoBlock');
 for(const {label,type,value} of fields){
  if(!value||label==='Name'&&value===card.name)continue;
  const row=node('div','deviceField'),key=node('dt','',l(Object.hasOwn(labels,label)?labels[label]:label,label));
  if(type)key.append(' · ',node('bdi','',type));
  const text=node('dd');text.append(node('bdi','',value));
  row.append(key,text);values.append(row)
 }
 if(values.childElementCount){
  details.append(sectionTitle(l('פרטים נוספים','Other details')),values);root.append(details)
 }
 body.replaceChildren(root);body.scrollTop=0
}
