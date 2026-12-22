// Synthetic data only, on the same HTML as the phone. No account or service.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const build=require('../build.cjs');
function demoAgents(){
 const key='a'.repeat(64),id='b'.repeat(32),time=Date.now()-500000;
 const posts=Array.from({length:205},(_,n)=>({id:(n+1).toString(16).padStart(32,'0'),mine:n%2===0,
  at:time+n*1100,provider:'codex',status:'done',text:(n%4<2?'Beach ': 'Meet at 17:30 · ')+n}));
 const peer={key,scope:'agent',name:'Test agent',harness:'Codex',unread:0,posts};
 window.geniePeerStorage={async item(k){if(k==='contacts')return [key];if(k==='p:'+key)return peer}};
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,agentAllow:()=>key,agentNext:()=>''};
 window.actions=[];
 window.GenieProviders={request(ticket,raw){
  const {op}=JSON.parse(raw);actions.push(op);
  const out=op==='state'?{chatTools:true,agentTools:true,providers:[{id:'codex',status:'ready'}],rooms:[{id,provider:'codex',title:'Test room',at:time}]}:
   op==='thread'?{messages:posts.slice(-46),pending:false}:{error:'unexpected'};
  queueMicrotask(()=>genieProviderReply(ticket,JSON.stringify(out)))
 }}
}
async function run(){
 const html=build().replace('})();\n</script>',()=>`;
 window.loadZoomData=rows=>{
  active.posts=rows;replaceRoomTimeline(active);stream.scrollTop=stream.scrollHeight;
 };
 window.appendZoomPost=p=>addPost(p);
 window.zoomTestBack=goBack;
 })();\n</script>`);
 const browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||undefined,args:['--no-first-run','--disable-background-networking','--disk-cache-size=1000000']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(4500);
  const errors=[],net=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('websocket',()=>net.push('ws'));
  const url='https://example.invalid/?phone&messages';
  await p.route('**/*',r=>{
   if(r.request().url()===url)return r.fulfill({contentType:'text/html',body:html});
   // The paired fixture imports its offline transport at startup.
   if(r.request().url()==='https://example.invalid/device/irohman_web.js')return r.abort();
   net.push(r.request().resourceType());return r.abort()
  });
  const c=await p.context().newCDPSession(p);
  async function touch(type,x,y){
   await c.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x:195-x,y,id:1},{x:195+x,y,id:2}]:[]});
   await p.waitForTimeout(48)
  }
  const level=()=>p.locator('.zlBar input').evaluate(el=>+el.value);
  const set=value=>p.locator('.zlBar input').evaluate((el,x)=>{el.value=x;el.dispatchEvent(new Event('input'))},value);
  async function pinch(sel,dir){
   const area=await p.locator(sel).boundingBox(),y=Math.round(area.y+area.height*.57);
   await touch('touchStart',135,y);await touch('touchMove',91,y);await touch('touchMove',72,y);
   await touch('touchEnd');await p.waitForTimeout(70);
   assert(Math.abs(await level()-1.18*Math.log2(135/72))<.01);
   assert.equal(await p.locator('.zl').getAttribute('dir'),dir);
   assert.equal(await p.locator('.zl').getAttribute('data-style'),'union');
   await p.locator('.zlBar [data-style="weave"]').tap();
   await set(1.95);
   assert((await p.locator('.zlPath g').count())>=1);
   const rail=p.locator('.zlMark').last();await rail.tap();assert.equal(await rail.getAttribute('aria-pressed'),'true');
   await rail.tap();
   for(const z of [.36,.54,.8,1,1.4,1.95,2.5,3]){
    await set(z);
    assert(await p.locator('.zl').evaluate(el=>el.querySelector('.zlBar').getBoundingClientRect().width<=el.getBoundingClientRect().width+1&&
      !el.innerHTML.includes('NaN')&&el.querySelector('.zlScroll').scrollWidth<=el.clientWidth+1))
   }
   await p.locator('.zlBar [data-style=fan]').tap();await set(.55);
   await p.locator('.zlBar [data-style=union]').tap();await set(1)
  }
  await p.goto(url);await p.locator('#chatRows [data-contact]').first().click();await p.waitForTimeout(340);
  const rows=Array.from({length:26},(_,i)=>({id:String(i),text:(i%3===0?'Beach':'Meet at 17:30')+' · '+i,
   mine:i%2===0,at:Date.now()-500000+i*5000}));
  rows[20].text='<img src=x onerror=alert(1)>';
  Object.assign(rows[16],{feed:'telegram',text:'SecretSpoiler',entities:[{type:'spoiler',offset:0,length:13}]});
  Object.assign(rows[17],{once:true,text:'SecretOnce'});
  rows[22].wa=true;rows[22].jid='test@example.invalid';
  rows[23].feed='telegram';
  await p.evaluate(rows=>{loadZoomData(rows);document.querySelector('#stage').dir='rtl'},rows);
  assert.equal(await p.locator('#history .tgSpoiler').count(),1);
  await p.locator('#history .caption').last().evaluate(el=>{
   const hidden=document.createElement('span');hidden.hidden=true;hidden.textContent='SecretHidden';el.append(hidden)
  });
  await pinch('#history','rtl');
  assert(!/Secret(?:Spoiler|Once|Hidden)/.test(await p.locator('.zl').textContent()));
  assert.equal(await p.locator('.zl img').count(),0);
  const card=p.locator('.zlMoment').nth(-2);
  await card.scrollIntoViewIfNeeded();
  const point=await card.boundingBox();
  await p.mouse.move(point.x+point.width/2,point.y+point.height/2);await p.mouse.down();
  await p.waitForSelector('.zlPeek');await p.mouse.up();
  await p.waitForSelector('.zlPeek',{state:'detached'});
  assert.equal(await level(),1);
  assert(await p.locator('#history').evaluate(el=>el.inert));
  await touch('touchStart',105,410);await touch('touchMove',80,410);
  assert(await level()>1.25);await touch('touchMove',105,410);await touch('touchEnd');
  assert(Math.abs(await level()-1)<.01);
  assert((await p.locator('.zl').textContent()).includes('· 22'));
  assert((await p.locator('.zl').textContent()).includes('· 23'));
  await p.evaluate(()=>appendZoomPost({text:'Updated to 18:45',id:'tail',at:Date.now()+4000000}));
  await p.waitForFunction(()=>document.querySelector('.zl')?.textContent.includes('18:45'));
  await p.setViewportSize({width:719,height:390});await p.waitForTimeout(120);
  assert(await p.locator('.zl').evaluate(el=>Math.abs(el.getBoundingClientRect().top-document.querySelector('#history').getBoundingClientRect().top)<2));
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(100);
  await p.locator('.zlMoment').last().click();await p.waitForSelector('#history [data-zl-focus]');
  assert.equal(await p.locator('.zl').count(),0);
  assert(!await p.locator('#history').evaluate(el=>el.inert));
  assert.equal(await p.locator('#history [data-zl-focus]').evaluate(e=>e.parentElement.chatPost.id),'tail');
  await pinch('#history','rtl');await p.locator('#leaveRoom').tap();assert.equal(await p.locator('.zl').count(),0);
  assert.equal(await p.locator('#history [style*="--zl-"]').count(),0);
  await pinch('#history','rtl');await p.evaluate(()=>zoomTestBack());
  assert.equal(await p.locator('.zl').count(),0);
  assert(await p.locator('#glass.thread #history').isVisible());
  assert(!await p.locator('#history').evaluate(el=>el.inert));
  console.log('shared stream, mixed sources, pinch, selection, live tail, rotation and return passed');
  await p.addInitScript(demoAgents);await p.reload();
  await p.locator('#stage.in-chat').evaluate(el=>el.dir='ltr');
  for(const [row,host] of [['agent-a','.gcStream'],['pr-phone-b','#providerHistory']]){
   await p.locator('.agentRow[data-contact^="'+row+'"]').tap();
   await p.locator(host+' > .received').first().waitFor();
   await p.waitForTimeout(150);
   const ops=await p.evaluate(()=>actions.length);
   await pinch(host,'ltr');
   assert((await p.locator('.zlLine').count())<=180);
   assert.equal(await p.evaluate(()=>actions.length),ops);
   if(host==='.gcStream')await p.keyboard.press('Escape');else await p.evaluate(()=>zoomTestBack());
   assert.equal(await p.locator('.zl').count(),0);assert(await p.locator(host).isVisible());
   await p.locator('.gcBack').tap();
   console.log(host,'passed')
  }
  assert.deepEqual(errors,[]);assert.deepEqual(net,[])
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,450),e.stack.split('\n').slice(-4));process.exitCode=1});
