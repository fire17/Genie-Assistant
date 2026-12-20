// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-restore-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now();
   window.watchScans=()=>{
    const panel=document.getElementById('glass'),scan=panel.querySelectorAll.bind(panel);
    window.scans=0;
    panel.querySelectorAll=selector=>{if(selector==='.face')window.scans++;return scan(selector)}
   };
   const photo=(color,side=12)=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
    const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,side,side);
    return {mime:'image/jpeg',bytes:canvas.toDataURL('image/jpeg').split(',')[1],ttl:100}
   };
   if(location.search==='?rolling'){
    const rows=Array.from({length:70},(_,i)=>({name:'Test '+i,jid:i+'@example',at:at-i*1000,text:'Hi'}));
    const mini=rows.map((_,i)=>({...photo('hsl('+i*5+' 90% 50%)',64),upgrade:'portrait'}));
    const sharp=rows.map((_,i)=>photo('hsl('+i*5+' 90% 60%)',256));
    window.requests=0;
    window.faces=()=>[...document.querySelectorAll('#chatRows .contact .face')].map(face=>face.firstElementChild);
    window.intact=()=>faces().length===rows.length&&faces().every((img,i)=>img?.naturalWidth&&
     +getComputedStyle(img).opacity===1&&(img.src.endsWith(mini[i].bytes)||img.src.endsWith(sharp[i].bytes)));
    window.GenieWhatsApp={request(id,raw){
     const r=JSON.parse(raw),send=v=>waReply(id,JSON.stringify(v));
     if(r.op==='state')return send({linked:true,phase:'online',avatarRev:1,rev:1});
     if(r.op==='list')return send({hasAvatars:true,chats:rows.filter(t=>!r.text||t.name===r.text)
      .map((row,i)=>i<32&&r.phase==='cached'?{...row,avatar:mini[i]}:row)});
     if(r.op==='avatar'){
      window.requests++;
      return send((r.phase==='detail'?sharp:mini)[parseInt(r.jid,10)])
     }
     send({})
    }};
    return
   }
   if(location.search==='?localSharp'){
    const mini={...photo('red'),upgrade:'portrait'},sharp=photo('blue');
    window.requests=[];window.offline=true;window.sharp=sharp.bytes;
    window.GenieWhatsApp={request(id,raw){
     const r=JSON.parse(raw),send=v=>waReply(id,JSON.stringify(v));
     if(r.op==='state')return send({linked:true,phase:offline?'connecting':'online',avatarRev:1,rev:1});
     if(r.op==='list')return send({hasAvatars:true,chats:[0,1].map(i=>({name:'Test '+i,jid:i+'@example',at:at-i*1000,text:'Hi',avatar:{...mini,stale:i===0}}))});
     if(r.op==='avatar'){
      requests.push([r.jid,r.phase,r.flag]);
      if(r.phase==='cached'&&r.flag)return send(r.jid==='0@example'?{...sharp,stale:true}:{});
      return send(r.phase==='detail'?sharp:mini)
     }
     send({})
    }};
    return
   }
   if(location.search==='?sharp'){
    window.anotherFace=()=>{
     const el=document.createElement('div');el.className='face';el.hidden=true;el.textContent='T';
     waChat.portrait({jid:'1@example'},el);document.getElementById('glass').append(el);return el
    };
    window.GenieWhatsApp={request(id,raw){
     const r=JSON.parse(raw),send=v=>waReply(id,JSON.stringify(v));
     if(r.op==='state')return send({linked:true,phase:'online',avatarRev:window.denied?2:1,avatarChanged:['1@example'],rev:1});
     if(r.op==='list')return send({chats:[{name:'Test',jid:'1@example',at,text:'Hi'}]});
     if(r.op==='avatar'){
      if(window.denied)return send({missing:true,ttl:60});
      if(r.phase==='detail'){window.detail=()=>send(photo('blue'));return}
      return send({...photo('red'),upgrade:'portrait'})
     }
     send({})
    }};
    return
   }
   if(location.search==='?long'){
    const photos=Array.from({length:33},(_,i)=>photo('hsl('+i*10+' 100% 50%)'));
    const rows=Array.from({length:200},(_,i)=>({name:'Test '+i,jid:i+'@example',at:at-i*1000,text:'Hi'}));
    window.transfers=0;
    window.GenieWhatsApp={request(id,raw){
     const r=JSON.parse(raw),send=v=>waReply(id,JSON.stringify(v));
     if(r.op==='state')return send({linked:true,phase:'online',avatarRev:1,rev:window.reverse?2:1});
     if(r.op==='list'&&r.phase==='cached'){
      window.boot=()=>{
       send({hasAvatars:true,chats:rows.map((row,i)=>i<32?{...row,avatar:{...photos[i],stale:true}}:row)});
       requestAnimationFrame(function frame(){
        if(!document.querySelector('#stage.in-chat'))return requestAnimationFrame(frame);
        window.nodes=[...document.querySelectorAll('#chatRows .contact')].slice(0,12).map(row=>row.querySelector('img'));
        window.decoded=nodes.filter((img,i)=>{
         if(!img?.complete||!img.naturalWidth||!img.src.endsWith(photos[i].bytes))return false;
         const a=img.getBoundingClientRect(),b=img.closest('.face').getBoundingClientRect();
         return a.width>0&&['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1)
        }).length
       })
      };return
     }
     if(r.op==='list')return send({chats:rows.map((row,i)=>({...row,at:at+i*1000,text:'Updated'}))});
     if(r.op==='avatar'){
      if(r.phase==='cached')return send(r.jid==='32@example'?photos[32]:{error:'miss'});
      window.transfers++;return // deliberately hold every network download
     }
     send({})
    }};
    return
   }
   const old=photo('red'),fresh=photo('blue'),other=photo('green');
   const chats=['Ada','Bob','Cal','Dan'].map((name,i)=>({name,jid:name+'@example',at:at-i*1000,text:'Hi'}));
   window.state={phase:'connecting',linked:true,rev:1,avatarRev:1};
   window.requests=[];window.waiting=[];window.current=fresh.bytes;
   window.photoAt=i=>document.querySelectorAll('#chatRows .contact .face')[i]?.querySelector('img');
   window.pulse=patch=>{Object.assign(state,patch);document.dispatchEvent(new Event('visibilitychange'))};
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);
    const answer=v=>waReply(id,JSON.stringify(v));
    if(r.op==='state')return answer(state);
    if(r.op==='list'){
     if(r.phase!=='cached')return answer({chats});
     window.boot=()=>{
      answer({hasAvatars:true,chats:[{...chats[0],avatar:{...old,stale:true}},{...chats[1],avatar:other},...chats.slice(2)]});
      requestAnimationFrame(function frame(){
       if(!document.querySelector('#stage.in-chat'))return requestAnimationFrame(frame);
       window.first=[0,1].map(i=>photoAt(i)?.complete&&photoAt(i).naturalWidth);
       window.untouched=photoAt(1)
      })
     };
     return
    }
    if(r.op==='avatar'){
     if(window.denied)return answer({missing:true,ttl:60});
     if(r.phase==='cached')return answer(r.jid==='Cal@example'?other:{error:'miss'});
     waiting.push({jid:r.jid,release:()=>answer(fresh)});return
    }
    answer({})
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.waitForFunction(()=>window.boot);
  await p.evaluate(()=>{deviceInsets(390,900,32,24,0);boot()});
  await p.waitForFunction(()=>window.first&&photoAt(2)?.naturalWidth);
  assert.deepEqual(await p.evaluate(()=>first),[12,12],'first visible inbox frame must contain both decoded photos');
  assert.deepEqual(await p.evaluate(()=>requests.filter(r=>r.op==='avatar').map(r=>[r.jid,r.phase]).sort()),
   [['Cal@example','cached'],['Dan@example','cached']]);
  await p.evaluate(()=>{window.previous=photoAt(0);pulse({phase:'online'})});
  await p.waitForFunction(()=>waiting.length>=2);
  assert.deepEqual(await p.evaluate(()=>waiting.map(x=>x.jid).sort()),['Ada@example','Dan@example']);
  assert(await p.evaluate(()=>previous===photoAt(0)&&untouched===photoAt(1)));
  await p.evaluate(()=>waiting.find(x=>x.jid==='Ada@example').release());
  await p.waitForFunction(()=>photoAt(0)?.src.endsWith(current));
  await p.evaluate(()=>pulse({avatarRev:2,avatarChanged:['Ada@example']}));
  await p.waitForFunction(()=>waiting.length>=3);
  assert(await p.evaluate(()=>!photoAt(0)&&photoAt(1)===untouched&&!!photoAt(2)));
  // A second change invalidates a still-running lookup. Its late answer
  // must not delete or fulfill the replacement job for that same contact.
  await p.evaluate(()=>pulse({avatarRev:3,avatarChanged:['Ada@example']}));
  await p.waitForFunction(()=>waiting.length>=4);
  await p.evaluate(async()=>{
   waiting[2].release();
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  });
  assert(await p.evaluate(()=>!photoAt(0)&&photoAt(1)===untouched));
  await p.evaluate(()=>waiting[3].release());
  await p.waitForFunction(()=>photoAt(0)?.src.endsWith(current));
  await p.evaluate(()=>{window.denied=true;pulse({avatarRev:5,avatarChanged:['Dan@example']})});
  await p.waitForFunction(()=>!document.querySelector('#chatRows .waPortrait'));
  await p.evaluate(()=>waiting[1].release());
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await p.locator('#chatRows .waPortrait').count(),0);
  await p.goto('https://appassets.androidplatform.net/index.html?long');
  await p.waitForFunction(()=>window.boot);
  await p.evaluate(()=>{deviceInsets(390,900,32,24,0);boot()});
  await p.waitForFunction(()=>window.decoded!=null&&transfers===3);
  assert.equal(await p.evaluate(()=>decoded),12);
  assert.equal(await p.locator('#chatRows .contact').count(),200);
  await p.locator('#chatRows .contact').nth(32).evaluate(el=>el.scrollIntoView({block:'center'}));
  await p.locator('#chatRows .contact').nth(32).locator('.face img').waitFor();
  assert.equal(await p.evaluate(()=>transfers),3,'local reads should bypass busy downloads');
  await p.evaluate(()=>{window.reverse=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>document.querySelector('#chatRows .contact').textContent.includes('Test 199'));
  assert(await p.evaluate(()=>nodes.every((img,i)=>img.isConnected&&img.closest('.contact').dataset.contact==='wa-'+i+'@example')));
  await p.goto('https://appassets.androidplatform.net/index.html?sharp');
  await p.waitForFunction(()=>window.detail&&document.querySelector('#chatRows .waPortrait'));
  await p.evaluate(()=>{
   watchScans();
   window.profileFace=anotherFace();window.gone=anotherFace();
   window.oldSrc=gone.firstElementChild.src;gone.remove();detail()
  });
  await p.waitForFunction(()=>document.querySelector('#chatRows .waFading'));
  assert(await p.evaluate(()=>{
   const imgs=document.querySelectorAll('#chatRows .waPortrait');
   return imgs.length===2&&imgs[0].src!==imgs[1].src&&imgs[0].clientWidth===imgs[1].clientWidth&&imgs[0].clientHeight===imgs[1].clientHeight
  }));
  await p.waitForFunction(()=>document.querySelectorAll('#chatRows .waPortrait').length===1);
  assert(await p.evaluate(()=>scans===0&&gone.firstElementChild.src===oldSrc&&
   profileFace.firstElementChild.src===document.querySelector('#chatRows .waPortrait').src));
  // Overflow must fall back to a complete scan, including newly opened views.
  await p.reload();
  await p.waitForFunction(()=>window.detail);
  await p.evaluate(()=>{watchScans();window.copies=Array.from({length:10},anotherFace);detail()});
  await p.waitForFunction(()=>document.querySelector('#chatRows .waFading'));
  assert(await p.evaluate(()=>scans===1&&copies.every(el=>el.firstElementChild.src===document.querySelector('#chatRows .waPortrait').src)));
  // A change of authorization wins even over an already dispatched detail.
  await p.reload();
  await p.waitForFunction(()=>window.detail);
  await p.evaluate(()=>{
   window.profileFace=anotherFace();window.denied=true;document.dispatchEvent(new Event('visibilitychange'))
  });
  await p.waitForFunction(()=>!document.querySelector('#chatRows .waPortrait')&&profileFace.textContent==='T');
  await p.evaluate(()=>{detail();return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))});
  assert(await p.evaluate(()=>!document.querySelector('#chatRows .waPortrait')&&profileFace.textContent==='T'));
  await p.goto('https://appassets.androidplatform.net/index.html?localSharp');
  await p.waitForFunction(()=>requests.length>=2&&document.querySelector('#chatRows .waPortrait')?.src.endsWith(sharp)&&!document.querySelector('.waFading'));
  assert.deepEqual(await p.evaluate(()=>requests.slice().sort()),[['0@example','cached',true],['1@example','cached',true]]);
  await p.evaluate(()=>{window.restored=document.querySelector('#chatRows .waPortrait');window.offline=false;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>[...document.querySelectorAll('#chatRows .waPortrait')].filter(el=>el.src.endsWith(sharp)).length===2&&!document.querySelector('.waFading'));
  assert(await p.evaluate(()=>restored===document.querySelector('#chatRows .waPortrait')),'same photo must not flash on reconnect');
  assert.deepEqual(await p.evaluate(()=>requests.slice(2).map(([jid,phase])=>[jid,phase||'mini']).sort()),[['0@example','mini'],['1@example','detail']]);
  await p.goto('https://appassets.androidplatform.net/index.html?rolling');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.waitForFunction(()=>faces().length===70);
  await p.evaluate(()=>watchScans());
  for(let i=0;i<70;i+=7){
   await p.evaluate(i=>document.querySelectorAll('#chatRows .contact')[i].scrollIntoView({block:'start'}),i);
   await p.waitForFunction(i=>faces().slice(i,i+7).every(img=>img?.naturalWidth===256),i)
  }
  // The completed fade must not keep the restored mini transparent.
  await p.waitForFunction(()=>faces()[0]?.naturalWidth===64&&!document.querySelector('.waFading'));
  assert(await p.evaluate(()=>intact()&&faces().filter(img=>img.naturalWidth===256).length<40));
  assert.equal(await p.evaluate(()=>scans),0,'successful detail upgrades swept unrelated faces');
  const requests=await p.evaluate(async()=>{
   const n=window.requests,box=document.getElementById('contacts');
   for(const dy of [-2,2,-3,3]){box.scrollTop+=dy;await new Promise(requestAnimationFrame)}
   box.scrollTop=0;
   return intact()?n:-1
  });
  await p.waitForFunction(()=>faces()[0]?.naturalWidth===256);
  assert.equal(await p.evaluate(()=>window.requests),requests,'warm return should reuse detail without a new request');
  await p.locator('#searchBox').fill('Test 20');
  // Distinguish an image the reader already saw from a decode started by
  // the rebuild. A result can keep its original DOM node when search clears.
  await p.waitForFunction(()=>faces().length===1&&faces()[0]?.naturalWidth===256);
  await p.evaluate(()=>{window.retainedHit=faces()[0]});
  await p.locator('#searchBox').fill('');
  await p.waitForFunction(()=>intact()&&faces()[0].naturalWidth===256);
  assert(await p.evaluate(()=>faces()[20]===retainedHit&&faces().slice(14).every(img=>img===retainedHit||img.naturalWidth===64)),
   'Clearing a single match should retain its detail without decoding other distant rows');
  // Now rebuild every row, including the previous hit, from the warm cache.
  await p.locator('#searchBox').fill('Missing result');
  await p.waitForFunction(()=>!faces().length&&!retainedHit.isConnected);
  await p.locator('#searchBox').fill('');
  await p.waitForFunction(()=>intact()&&faces()[0].naturalWidth===256);
  assert(await p.evaluate(()=>faces().slice(14).every(img=>img.naturalWidth===64)),'warm rebuild decoded offscreen detail');
  assert(await p.evaluate(()=>{waChat.trimImages();return intact()}));
  assert.deepEqual(errors,[]);
  console.log('First-frame photos, offline cache, refresh, scoped changes, late replies, portrait retention and warm restoration passed');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
