// Exercise the authenticated foreground protocol with an in-memory peer.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
const transport=String.raw`
 export default async function(){}
 export const IrohLink={async bind(){
  let accept;
  window.connectTree=()=>{
   const raw=atob(window.invite.split('GC1-')[1].slice(0,64).replace(/-/g,'+').replace(/_/g,'/'));
   const claim=Array.from(raw.slice(32),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
   const frames=[];let resume;
   function push(data){
    const body=new TextEncoder().encode(JSON.stringify(data)),size=new Uint8Array(4);
    new DataView(size.buffer).setUint32(0,body.length);frames.push(size,body);
    resume?.();resume=null
   }
   push({kind:'hello',v:1,id:'1'.repeat(32),claim,greeting:'Ready to work',subagents:true,
    profile:{name:'Studio',scope:'agent',harness:'Codex',via:'codex'}});
   window.postTree=(state='running',archived=true,extra=0)=>{
    const row=(id,name,parent='',state='idle',archived=false)=>({id:id.repeat(32),parent:parent.repeat(32),state,archived,name,role:'Researcher'});
    const items=[row('a','Research','',state),row('b','Design'),row('c','Review','a','approval')];
    if(archived)items.push(row('d','Previous work','','unloaded',true),row('e','First pass','a','idle',true));
    for(let n=0;n<extra;n++)items.push(row(String(n),'Sample '+n));
    push({kind:'subagents',available:true,items})
   };
   window.testPacket=push;
   accept({remoteId:()=>'a'.repeat(64),async readExact(){
    if(!frames.length)await new Promise(resolve=>resume=resolve);
    return frames.shift()
   },close(){},write(bytes){const m=JSON.parse(new TextDecoder().decode(bytes.slice(4)));window.writes.push(m)}})
  };
  return {nodeId:()=>'e'.repeat(64),accept:()=>new Promise(resolve=>accept=resolve),close(){accept?.(null)}}
 }}
`;
async function run(browser,dir,width){
 const p=await browser.newPage({viewport:{width,height:860},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
 await p.route('**/*',r=>{
  if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',body:markup});
  if(r.request().url().endsWith('/irohman_web.js'))return r.fulfill({contentType:'text/javascript',body:transport});
  return r.abort()
 });
 await p.addInitScript(()=>{
  window.writes=[];
  window.WebSocket=class{constructor(){throw Error('unexpected connection')}};
  Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){window.invite=text}}})
 });
 await p.goto('https://example.invalid/?phone&messages');
 const q=s=>p.locator(s),tap=s=>q(s).tap();
 await q('#stage.in-chat').waitFor();
 await q('#stage').evaluate((e,d)=>e.dir=d,dir);
 await tap('#compose');await tap('#chatRows .feedConnect');await tap('.gcPrimary:enabled');
 await p.evaluate(()=>window.connectTree());
 await q('#stage[data-peer=chat]').waitFor();
 await p.waitForFunction(()=>writes.some(m=>m.kind==='welcome'&&m.subagents)&&writes.some(m=>m.kind==='foreground'&&m.enabled));
 await p.evaluate(()=>postTree());
 await tap('#agentPanel .gcBack');
 const group=q('#chatRows .agentRow+.gcTree');
 await group.waitFor();
 const rows=()=>group.locator('bdi').allTextContents();
 assert.deepEqual((await rows()).filter(r=>['Research','Review','Design'].includes(r)),['Research','Review','Design']);
 await group.locator('.gcArchive').first().tap();
 assert.equal((await rows())[2],'Previous work');
 await group.locator('.gcArchive').last().tap();
 assert.equal((await rows())[5],'First pass');
 const nested=group.getByText('Review',{exact:true});
 const depth=await nested.boundingBox(),root=await group.getByText('Research',{exact:true}).boundingBox();
 assert(dir==='rtl'?depth.x+depth.width<root.x+root.width:depth.x>root.x);
 const prior=await group.locator('.gcParent').elementHandle();
 await p.evaluate(()=>postTree('input'));
 await group.locator('[data-state=input]').waitFor();
 assert(await prior.evaluate(b=>b.isConnected),'same parent during live state change');
 await group.locator('.gcParent').tap();assert.equal(await nested.count(),0);
 await p.evaluate(()=>postTree('error',false));
 await group.locator('[data-state=error]').waitFor();
 assert.equal(await group.locator('.gcArchive').count(),0);
 assert.equal(await nested.count(),0);
 await group.locator('.gcParent').tap();
 await nested.waitFor();
 assert(await group.evaluate(el=>[...el.querySelectorAll('button')].every(b=>b.offsetWidth>=b.scrollWidth-1)));
 await tap('.gcRoot');assert.equal((await rows()).length,1);
 await tap('.gcRoot');
 await p.evaluate(()=>postTree('idle',false,8));
 await group.locator('.gcMore').tap();
 assert.equal((await rows()).length,13);
 await q('#searchBox').fill('No match');
 await group.waitFor({state:'detached'});
 await q('#searchBox').fill('');
 await group.waitFor();
 await p.evaluate(()=>testPacket({kind:'subagents',available:false,items:[]}));
 await group.locator('.gcRoot[data-state=offline]').waitFor();
 assert.equal(await group.locator('[data-state=running]').count(),0);
 await p.evaluate(()=>testPacket({kind:'subagents',available:true,items:[]}));
 await group.waitFor({state:'detached'});
 assert.equal(await q('.agentRow').first().evaluate(b=>b.chatPerson.posts.length),1);
 assert.equal(await p.evaluate(()=>writes.some(m=>['text','reaction','read'].includes(m.kind))),false);
 assert.deepEqual(errors,[]);await p.close()
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{await run(browser,'ltr',390);await run(browser,'rtl',320)}
 finally{await browser.close()}
 console.log('Agent nesting, archive visibility, state changes, stale and empty snapshots, expand and filter passed')
})().catch(e=>{console.error(e);process.exitCode=1});
