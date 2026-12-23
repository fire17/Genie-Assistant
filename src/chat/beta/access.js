// One decision per destination or action. The actor comes from the bound
// account or the practice session. A preference may narrow a grant only.
function genieProfileAccess({role,practice=false,development=false,grants={},arm=''}) {
 const viewer=role==='observer'||role==='helper',member=role==='member';
 const tester=role==='tester',owner=role==='owner';
 const writer=owner||tester||member;
 const beta=practice?(!member&&['observer','helper','owner','tester','offered','joining','left'].includes(role)):owner||tester||development;
 const allow={
  chat:true,projects:grants.projects!==false,wishes:grants.wishes!==false,
  calls:grants.calls!==false,beta,agents:!viewer&&grants.agents!==false,
  manage:owner,report:tester||owner
 };
 for(const [action,area] of [['send','chat'],['plan','projects'],['wish','wishes'],['dial','calls']]){
  allow[action]=writer&&allow[area]&&grants[action]!==false
 }
 const variant=['A','B'].includes(arm)?arm:'';
 const can=key=>Object.hasOwn(allow,key)&&allow[key]===true;
 const tabs=['chat','wishes','projects','beta','calls'].filter(can);
 return {can,tabs,variant,quick:variant==='B'}
}

// Seed data and writes are local to one rehearsal identity. The operation
// boundary accepts no network address, native action, executable or account.
function genieProfileWorkspace(person,access,op,value={},now=Date.now,seed={}){
 const target=Array.isArray(person.apps?.messages)?person.apps:
  {messages:[],projects:structuredClone(seed.projects||[]),wishes:structuredClone(seed.wishes||[]),calls:[]};
 const requireAllowed=key=>{if(!access.can(key))throw Error('profile-denied')};
 const text=()=>{if(typeof value.text!=='string'||!value.text.trim()||value.text.length>900)throw Error('profile-text');return value.text.trim()};
 const contact=()=>{
  if(!['maya','daniel','genie'].includes(value.contact))throw Error('profile-contact');
  if(value.contact==='genie')requireAllowed('agents');
  return value.contact
 };
 if(op==='read'){
  return {
   messages:target.messages.filter(m=>access.can('agents')||m.contact!=='genie'),
   projects:access.can('projects')?target.projects:[],
   wishes:access.can('wishes')?target.wishes:[],
   calls:access.can('calls')?target.calls.filter(m=>m.contact!=='genie'||access.can('agents')):[]
  }
 }
 switch(op){
  case 'send':
   requireAllowed('send');target.messages.push({text:text(),contact:contact(),at:now()});break;
  case 'call':
   requireAllowed('dial');target.calls.unshift({contact:contact(),at:now()});break;
  case 'wish':
   requireAllowed('wish');target.wishes.push({title:text(),done:false});break;
  case 'complete':
   requireAllowed('wish');
   if(!Number.isInteger(value.index)||!target.wishes[value.index])throw Error('profile-wish');
   target.wishes[value.index].done=!target.wishes[value.index].done;break;
  case 'project':
   requireAllowed('plan');target.projects.push({title:text(),items:[]});break;
  case 'task':
  case 'check':{
   requireAllowed('plan');
   if(!Number.isInteger(value.index)||!target.projects[value.index])throw Error('profile-project');
   const {items}=target.projects[value.index];
   if(op==='task')items.push([text(),0]);
   else{
    if(!Number.isInteger(value.item)||!items[value.item])throw Error('profile-item');
    items[value.item][1]=+!items[value.item][1]
   }
   break
  }
  default:throw Error('profile-command')
 }
 person.apps=target
}
