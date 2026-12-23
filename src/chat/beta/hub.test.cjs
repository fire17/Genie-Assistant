// Exercise the actual hub commands against a tree of action labels. No screen,
// account, browser, native host, network calls or timers are required.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=['program','access','profiles','workspace','hub'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n');
const settled=()=>new Promise(resolve=>setImmediate(resolve));
function commands(records,rtl){
 let page,hub;
 const node=(tag,cls='',text='')=>({
  tag,cls,text,set textContent(t){this.text=t},children:[],dataset:{},style:{setProperty(){}},classList:{add(){},toggle(){}},
  append(...items){this.children.push(...items)},add(){},prepend(){},before(){},setAttribute(){},removeAttribute(){},toggleAttribute(){},remove(){},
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
 return {hub,has,click,fill,field:()=>walk(page).find(v=>v.tag==='textarea')?.value}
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
 assert.equal(records.size,1)
});
