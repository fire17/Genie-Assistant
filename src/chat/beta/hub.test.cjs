// Exercise the actual hub commands against a tree of action labels. No screen,
// account, browser, native host, network calls or timers are required.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=['program','access','profiles','workspace','hub'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n');
const settled=()=>new Promise(resolve=>setImmediate(resolve));
function commands(records,rtl){
 let page,hub;
 const node=(tag,cls='',text='')=>({
  tag,cls,text,focus(){},set textContent(t){this.text=t},children:[],dataset:{},style:{setProperty(){}},classList:{add(){},toggle(){}},
  append(...items){this.children.push(...items)},add(){},prepend(){},before(){},setAttribute(k,v){this[k]=v},removeAttribute(){},toggleAttribute(){},remove(){},
  replaceChildren(...items){this.children=items},get isConnected(){return walk(page).includes(this)},
  querySelector(s){return s==='.betaPage'||s==='.betaInput:focus'?null:node('i')},getBoundingClientRect(){return {height:40}}
 });
 const btn=(text,cls,onclick)=>Object.assign(node('button',cls,text),{onclick});
 const walk=n=>n?[n,...(n.children||[]).flatMap(walk)]:[];
 const add=n=>{page.append(n);return n};
 const calls=node('button');calls.dataset.dock='calls';
 const tabs=node('div');tabs.querySelector=()=>calls;
 const store=async(key,value)=>{
  if(value)records.set(JSON.stringify(key),structuredClone(value));
  return structuredClone(records.get(JSON.stringify(key)))
 };
 const ctx={
  node,btn,tab:'chat',crypto,structuredClone,iconEl:()=>node('i'),stage:{dir:rtl?'rtl':'ltr'},inboxLabel:(h,e)=>rtl?h:e,
  window:{genieLab:{betaAccount:()=>'account'},GenieHost:{developmentUpdates:()=>true},addEventListener(){}},
  document:{addEventListener(){},createElementNS:()=>node('svg')},MutationObserver:class{observe(){}},Option:class{},
  requestAnimationFrame:fn=>queueMicrotask(fn),setTimeout:()=>0,clearTimeout(){},displayTime:()=>'',avatar:()=>node('i'),
  by:()=>({querySelector:()=>tabs}),dockKeys:[calls],pageTitles:{chat:'Chats',beta:'Beta'},glass:node('div'),
  notice(msg){throw Error(msg)},pageTitle:t=>add(node('title','',t)),pageList:()=>add(node('div')),
  betaStore:()=>store,betaTransport:(api,{changed})=>({data:api.fresh(),account(){changed(true)},refresh(){},change(){throw Error('real dispatch')}}),
  renderDock(){ctx.page=page=node('root');hub.render()},
  switchDock(next){ctx.tab=next;ctx.renderDock()}
 };
 hub=require('node:vm').runInNewContext(source+'\ncreateBetaHub()',ctx);
 const has=text=>walk(page).some(v=>v.text===text);
 const click=async text=>{
  const b=walk(page).find(v=>v.onclick&&walk(v).some(c=>c.text===text));
  assert(b&&!b.disabled,'Missing action '+text+' in '+walk(page).map(x=>x.text).filter(Boolean).join(' / '));
  b.onclick();await settled()
 };
 const fill=text=>{const input=walk(page).find(v=>v.tag==='textarea');assert(input);input.value=text;input.oninput()};
 const fillName=text=>{const el=walk(page).find(v=>v.tag==='input'&&v.cls.includes('betaName'));assert(el);el.value=text;el.oninput()};
 const choose=async(label,value)=>{const el=walk(page).find(v=>v.tag==='select'&&v['aria-label']===label);assert(el,label);el.value=value;el.onchange();await settled()};
 return {hub,has,click,fill,fillName,choose,field:()=>walk(page).find(v=>v.tag==='textarea')?.value}
}
for(const rtl of [true,false])test('tester → exit → manager → reply → relaunch → same tester '+(rtl?'RTL':'LTR'),async()=>{
 const records=new Map(),l=(h,e)=>rtl?h:e;
 const maya=l('מאיה','Maya'),exit=l('יציאה','Exit');
 const a=commands(records,rtl);
 a.hub.open();await settled();
 await a.click(l('סימולציית פרופילים','Simulate profiles'));await a.click(maya);
 await a.click(l('הודעה למנהל','Message manager'));
 a.fill('Please fix it');await a.click(l('שליחה למנהל','Send to manager'));
 assert(a.has(l('התקבל בתיבת המנהל','In the manager inbox')));
 await a.click(exit);
 assert(a.has('Please fix it'));assert(a.has(maya));
 await a.click(l('לענות כמנהל','Reply as manager'));
 assert(a.has('Please fix it'));assert(a.has(l('מנהל ראשי','Superadmin')));
 a.fill('Fixed');await a.click(l('שליחה','Send'));
 assert(a.has('Fixed'));await a.click(exit);
 const b=commands(records,rtl);b.hub.open();await settled();
 await b.click(l('לראות את התשובה בתור ','Read reply as ')+maya);
 assert(b.has('Fixed')&&b.has('Please fix it')&&b.has(maya));
 await b.click(l('לענות כמנהל','Reply as manager'));
 b.hub.back();await settled();
 assert(b.has('Fixed'));
 assert.equal(records.size,1)
});

test('a saved local chat can be recovered and deliberately submitted as a separate feedback ticket',async()=>{
 const records=new Map(),a=commands(records,false);
 a.hub.open();await settled();
 await a.click('Simulate profiles');await a.click('Maya');
 assert(a.hub.onDock('chat'));await a.click('Daniel');
 a.fill('Sample text');await a.click('Send locally');await a.click('Exit');
 assert(!a.has('Sample text'));assert(!a.has('Reply as manager'));
 await a.click('Practice chat · Maya');assert(a.has('Sample text'));
 await a.click('Turn into a ticket');assert.equal(a.field(),'Sample text');
 a.fill('Edited feedback');await a.click('Send to manager');
 await a.click('Manager inbox');
 assert(a.has('Edited feedback'));assert(!a.has('Sample text'));
 assert(a.has('Superadmin'));
 await a.click('Edited feedback');await a.click('View as Maya');
 assert(a.has('Edited feedback'));
 await a.click('Exit');
 assert(a.has('Edited feedback'));
 await a.click('Practice chat · Maya');assert(a.has('Sample text'));
 assert.equal(records.size,1)
});

async function inbox(){
 const a=commands(new Map(),false);a.hub.open();await settled();
 await a.click('Simulate profiles');await a.click('Maya');
 await a.click('Message manager');a.fill('Microphone lost');await a.click('Send to manager');
 await a.click('Manager inbox');return a
}
test('drill down to a ticket, label it, check the result as Maya, return to the same topic',async()=>{
 const a=await inbox();
 await a.click('Topics');await a.click('Voice and audio');await a.click('Microphone lost');
 await a.click('Voice and audio');a.fillName('Call quality');await a.click('Save grouping');
 assert(a.has('Call quality'));
 await a.choose('Ticket stage','ready');await a.click('View as Maya');
 assert(a.has('How did the fix work?'));await a.click('Still happens');
 await a.click('Manager inbox');await a.click('Topics');await a.click('Outcome');
 await a.click('Returned after a fix');await a.click('Microphone lost');
 await a.choose('Ticket stage','ready');await a.click('View as Maya');await a.click('Fixed');
 await a.click('Manager inbox');await a.click('Topics');await a.click('Outcome');
 await a.click('Tester confirmed');assert(a.has('Microphone lost'));
 a.hub.back();await a.click('Goal');await a.click('Call quality');assert(a.has('Microphone lost'))
});
test('create helper from a ticket, review their suggestion and edit it before Maya sees it',async()=>{
 const a=await inbox();await a.click('Microphone lost');await a.click('Create collaborator');
 a.fillName('Alex');await a.click('Create and return to ticket');
 assert(a.has('Microphone lost'));await a.click('Assign for 1 h · Alex');await a.click('View as collaborator');
 await a.click('Microphone lost');a.fill('Proposed only');await a.click('Send to manager');
 await a.click('Review as manager');await a.click('Edit before replying');assert.equal(a.field(),'Proposed only');
 a.fill('Edited by manager');await a.click('Send');await a.click('View as Maya');
 assert(a.has('Edited by manager'));assert(!a.has('Proposed only'));assert(!a.has('Revoke access'))
});
test('exit after a fix returns directly to retest, with the tester decision on the home card',async()=>{
 const a=await inbox();await a.click('Microphone lost');
 await a.choose('Ticket stage','ready');await a.click('Exit');
 await a.click('Test the fix as Maya');await a.click('Fixed');await a.click('Exit');
 await a.click('View as manager');assert(a.has('Resolved'));
 await a.click('Inbox');await a.click('People');await a.click('Maya');assert(a.has('Microphone lost'))
});
