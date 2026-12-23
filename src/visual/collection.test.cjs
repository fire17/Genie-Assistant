// No production data, server or phone required.
const {chromium}=require('playwright-core')
const fs=require('node:fs')
const path=require('node:path')
;(async()=>{
 const browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:744,height:570}})
  await page.route('**/*',route=>route.abort())
  await page.setContent('<div id="host"><div data-visual-private class="pageList"></div></div>')
  const files=['behavior','session','discovery','collection']
  await page.addScriptTag({content:files.map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')})
  await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../chat/realtime.css'),'utf8')})
  const result=await page.evaluate(async()=>{
   const check=(ok,task)=>{if(!ok)throw Error(task)}
   const host=document.querySelector('#host'),list=host.firstChild
   const controller=new AbortController()
   let reads=0,authorized=true
   const categories={first:['One'],middle:['Two'],last:['Three']}
   const collection=visualCollection({domain:'newDomain',host,local:first=>first,dimensions:{
    region:{title:['Region'],labels:{north:['North'],south:['South']},project:item=>item.tag==='middle'?'south':'north'},
    buckets:{title:['Sections'],labels:categories,project:item=>{reads++;return item.tag}},
    split:{title:['Split'],labels:{a:['Left'],b:['Right']},project:item=>{reads++;return item.other}}
   }})
   const many=Array.from({length:4000},(_,index)=>({tag:index%2?'first':'last',other:index%4?'a':'b',secret:'PRIVATE-MARK'}))
   const count=()=>[...host.querySelectorAll('.rtOverValue')].map(e=>e.textContent).join(',')
   const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
   const settle=async()=>{for(let i=0;i<100&&!host.querySelector('.rtOverview');i++)await wait(10)}
   const session=openVisualSession({root:host,collection,authorized:()=>authorized,signal:controller.signal})
   let revision=0
   const call=(op,args={})=>{
    const answer=session.call(JSON.stringify({op,base:revision,...args}))
    check(!JSON.stringify(answer).includes('PRIVATE-MARK'),'exposure')
    revision=answer.revision
    return answer
   }
   const edit=overview=>call('present',{changes:{overview}})
   check(!call('catalog').regions.includes('overview'),'unavailable')
   collection.publish(list,many)
   check(call('catalog').regions.includes('overview'),'available')
   const staged=call('prepare',{changes:{overview:{by:'buckets'}}})
   check(!count()&&!reads,'idle and preparation')
   call('apply',{candidate:staged.candidate})
   check(reads===256&&!count(),'first frame bounded')
   collection.publish(list,[{tag:'first'},{tag:'middle'},{tag:'last'}])
   await wait(60)
   check(reads===259&&count()==='1,1,1','old work cancelled')
   edit({format:'percent',chart:'bars'})
   check(count()==='34%,33%,33%'&&reads===259,'stable rounding, no second scan')
   const stable=session.snapshot()
   check(!edit({by:'raw'}).applied&&JSON.stringify(session.snapshot())===JSON.stringify(stable),'last good design')
   collection.publish(list,[])
   check(!count()&&host.querySelector('.rtOverEmpty'),'empty data')
   collection.publish(list,many)
   edit({by:'split',format:'count'})
   await settle()
   check(count()==='3000,1000'&&reads===259+256+4000,'cancel first mapping, finish replacement')
   const after=reads
   edit({chart:'numbers',order:'smallest'})
   check(reads===after&&count()==='1000,3000','alternate order, same input')
   collection.publish(list,[{other:'a',tag:'last'}])
   check(count()==='0,1','fresh input, same order')
   call('undo')
   check(count()==='1,0'&&host.querySelector('.rtOverTrack'),'undo on latest values')
   const stored=JSON.stringify(session.snapshot())
   check(!stored.includes('PRIVATE')&&!stored.includes('1000'),'recipe only')
   collection.publish(list,many)
   const frame=reads
   controller.abort()
   await wait(50)
   check(!count()&&reads===frame&&!host.hasAttribute('data-visual-preview'),'abort leaves no subscription')
   collection.publish(list,many)
   await wait(10)
   check(reads===frame,'stays idle after close')
   // An unlisted renderer with its own DOM, direction, selection and
   // handlers must not need a new voice tool or any app-specific selector.
   const shell=document.createElement('main'),deck=document.createElement('article')
   deck.className='pageList'
   deck.style.width='680px'
   shell.append(deck);document.body.append(shell)
   const model=visualCollection({domain:'other',dimensions:{},host:shell,local:a=>a})
   let taps=0
   function tile(){
    const b=document.createElement('button')
    b.setAttribute('data-rt-tile','')
    b.addEventListener('click',()=>taps++)
    b.textContent='PRIVATE-MARK'
    deck.append(b)
    return b
   }
   const a=tile(),b=tile(),c=tile()
   model.publish(deck,[])
   const life=new AbortController()
   let grant=true
   const other=openVisualSession({root:shell,collection:model,authorized:()=>grant,signal:life.signal})
   const step=(op,base,changes)=>other.call(JSON.stringify({op,base,changes}))
   const patch={layout:{rows:[[2,1],[1]],gap:12}}
   const width=n=>n.getBoundingClientRect().width
   const firstWidth=width(a)
   b.focus()
   const choice=step('prepare',0,patch)
   check(choice.candidate&&width(a)===firstWidth,'staging does not paint')
   const entry=other.call(JSON.stringify({op:'apply',base:0,candidate:choice.candidate}))
   check(entry.applied&&width(a)>width(b)*2&&width(c)>width(a)&&document.activeElement===b,'relative widths')
   const add=tile()
   check(Math.abs(width(add)-width(a))<1,'new item participates without rediscovery')
   shell.dir='rtl'
   check(a.getBoundingClientRect().left>b.getBoundingClientRect().left,'native direction')
   const from=width(a)
   check(!step('present',0,{layout:{rows:[[1]]}}).applied&&width(a)===from,'stale layout rejected')
   check(!step('present',1,{layout:{gap:9},overview:{by:'missing'}}).applied&&width(a)===from,'atomic rejection')
   check(!JSON.stringify(other.snapshot()).includes('PRIVATE-MARK'),'layout hides local content')
   b.click()
   check(taps===1,'one original handler')
   grant=false
   check(!step('present',1,{layout:{rows:[[1]]}}).applied,'authority lost')
   life.abort()
   check(width(b)===firstWidth&&!shell.hasAttribute('data-visual-preview'),'close removes styling')
   // A fresh grant exercises independent producer, predicate and drawing
   // swaps, using only synthetic records. No producer is callable via voice.
   let permit=true,started=0,cancelled=0
   const open=()=>openVisualSession({root:host,collection,authorized:()=>permit,signal:new AbortController().signal})
   collection.publish(list,[{tag:'first',other:'a'},{tag:'middle',other:'b'}])
   const live=open()
   const change=(base,overview)=>live.call(JSON.stringify({op:'present',base,changes:{overview}}))
   const wrap=items=>({domain:'newDomain',version:1,length:items.length,read:i=>items[i]})
   const incoming=[{tag:'first',other:'b'},{tag:'middle',other:'b'},{tag:'last',other:'a'},{tag:'first',other:'b'}]
   const hold=()=>{
    let finish
    const job=live.replaceSource({prepare:({domain,version,signal})=>{
     check(domain==='newDomain'&&version===1,'adapter contract')
     started++
     signal.addEventListener('abort',()=>cancelled++,{once:true})
     return new Promise(done=>{finish=done})
    }})
    return {job,resolve:data=>finish(data)}
   }
   check(change(0,{by:'buckets',where:{split:['b']}}).applied&&count()==='0,1,0','select subset')
   const old=hold(),latest=hold()
   check((await old.job).error==='cancelled'&&cancelled===1,'cancel stale stalled request')
   const original=host.querySelector('.rtOverview')
   check(count()==='0,1,0','old snapshot retained during load')
   check(change(1,{chart:'bars'}).applied,'presentation progresses independently')
   latest.resolve(wrap(incoming))
   check((await latest.job).applied&&count()==='2,1,0','new source uses latest view')
   old.resolve(wrap([]))
   await wait(10)
   check(cancelled===2&&host.querySelectorAll('.rtOverTrack').length===3&&count()==='2,1,0','stale completion has no effect')
   check(!original.isConnected&&host.querySelectorAll('.rtOverview').length===1,'one live card')
   const kept=host.querySelector('.rtOverview')
   for(const bad of [()=>{throw Error('PRIVATE-MARK')},()=>({...wrap(incoming),domain:'wrong'}),
    ()=>({...wrap(incoming),version:99}),()=>({...wrap(incoming),length:999999}),
    ()=>wrap([{tag:'first',other:'bad'}]),()=>({...wrap(incoming),read:()=>{throw Error('PRIVATE-MARK')}})]){
    const result=await live.replaceSource({prepare:bad})
    check(result.error==='source-unavailable'&&kept===host.querySelector('.rtOverview'),'failed source preserves the exact renderer')
   }
   for(const where of [{},'',{split:['b','b']},{split:['secret']},{split:[42]},{split:[]},{split:'b'},{text:['a']},
     {constructor:['b']},JSON.parse('{"__proto__":["b"]}')]){
    check(!change(2,{where}).applied&&count()==='2,1,0','reject ungranted projection')
   }
   check(change(2,{where:{buckets:['first']}}).error==='group-filter-conflict'&&kept===host.querySelector('.rtOverview'),'reject filtering the comparison axis')
   check(change(2,{where:{split:['a','b'],region:['north']}}).applied&&count()==='2,0,1','any within and across dimensions')
   check(change(3,{where:null}).applied&&count()==='2,1,1','clear only the predicate')
   const nextSource=hold()
   collection.publish(list,[{tag:'last',other:'a'}])
   check((await nextSource.job).error==='cancelled','host publication wins')
   nextSource.resolve(wrap(incoming))
   check(live.call(JSON.stringify({op:'undo',base:4})).applied&&count()==='0,0,1','undo never revives old records')
   check(!JSON.stringify(live.snapshot()).includes('PRIVATE-MARK'),'only persist recipe')
   const abort=new AbortController()
   let read=0
   const chunk=live.replaceSource({signal:abort.signal,prepare:()=>({...wrap(many),read:i=>{
    read++
    if(i===272)abort.abort()
    return many[i]
   }})})
   check((await chunk).error==='cancelled'&&read===273&&count()==='0,0,1','abort midway leaves previous view')
   const big=await live.replaceSource({prepare:()=>wrap(many)})
   check(big.applied&&count()==='2000,0,2000','bounded categorical snapshot keeps weights')
   const group=hold()
   const retire=live.freeze()
   check((await group.job).error==='cancelled','freeze releases stalled source')
   group.resolve(wrap([]))
   collection.publish(list,incoming)
   check(count()==='2,0,1','saved local view follows new scope')
   retire()
   const revoked=open()
   const stalled=revoked.replaceSource({prepare:async()=>{permit=false;return wrap(incoming)}})
   check((await stalled).error==='cancelled'&&!host.querySelector('.rtOverview'),'revoke during preparation')
   permit=true
   const denied=open()
   const request=denied.call(JSON.stringify({op:'replaceSource',base:0}))
   check(!request.applied&&!JSON.stringify(denied.brief()).includes('replaceSource'),'voice has no adapter authority')
   denied.close()
   check(started===cancelled,'adapter lifetimes balanced')
   return {firstBatch:256,rows:many.length,checks:'pass'}
  })
  console.log('Collection',result)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
