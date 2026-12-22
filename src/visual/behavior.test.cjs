// Isolated synthetic surfaces. No live account, microphone or service.
const fs = require('node:fs')
const path = require('node:path')
const {chromium} = require('playwright-core')
const assert = require('node:assert/strict')
const src = file => fs.readFileSync(path.join(__dirname,file+'.js'),'utf8')

async function exercise(browser,dir) {
  const page = await browser.newPage({viewport:{width:340,height:682}, reducedMotion:'reduce'})
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{errors.push('network');return r.abort()})
  await page.setContent('<div id="stage" dir="'+dir+'"><section id="inbox">'+
    '<div class="lookup" style="position:relative"><input type="search" id="searchBox"></div>'+
    '<button id="chatKinds" aria-expanded="false">Modes</button>'+
    '<div id="chatRows"><button class="contact" data-markable><i class="face"></i><b class="about"></b></button></div>'+
    '</section><article><button>Play</button><div class="meter"></div></article></div>')
  await page.addScriptTag({content:['behavior','session','inbox'].map(src).join('\n')})
  await page.evaluate(async()=>{
    const check=(ok,msg)=>{if(!ok)throw Error(msg)}
    const root=document.querySelector('#inbox'),input=root.querySelector('input')
    const bar=input.parentElement,row=root.querySelector('.contact'),stage=root.parentElement
    const selector=root.querySelector('button')
    const styles=()=>document.querySelectorAll('style').length
    const start=styles()
    const controller=new AbortController()
    const open=()=>openVisualSession({root,regions:inboxVisualRegions,authorized:()=>true,signal:controller.signal})
    const invalidTree=(regions,error)=>{
      let caught
      try{openVisualSession({root,regions,authorized:()=>true,signal:controller.signal})}
      catch(e){caught=e.message}
      check(caught===error&&styles()===start,'invalid topology')
    }
    invalidTree({a:{parent:'b'},b:{parent:'a'}},'region-cycle')
    invalidTree({a:{parent:'outside'}},'unknown-parent')
    let v=open()
    const original=root.querySelector
    let reads=0
    root.querySelector=function(...args){reads++;return original.apply(this,args)}
    const brief=v.brief()
    const hierarchy=v.call('{"op":"catalog"}')
    check(reads===0 && hierarchy.parents.search==='shelf' && brief.search.parent==='shelf','no initial DOM read')
    brief.search.ranges.radius[0]=-100
    const branch=v.call('{"op":"inspect","name":"shelf"}')
    const leafInfo=v.call('{"op":"inspect","name":"search"}')
    check(reads===2&&branch.children.join()==='sources,search'&&leafInfo.ranges.radius[0]===0,'targeted lookup')
    check(!/searchBox|#contacts|#sourceStrip|selector"|listen"|border-radius|\.sourceRail/.test(JSON.stringify(brief)),'public fields only')
    delete root.querySelector
    let base=0
    const call=(op,fields={})=>v.call(JSON.stringify({op,base,...fields}))
    const mutate=(op,fields={})=>{
      const result=call(op,fields)
      check(result.applied&&result.revision===++base,op+': '+result.error)
    }
    const test=['all','searchFocus',['not','selectorOpen']]
    const wave={color:'#aaddff',height:3,period:1700,curve:['mul',['cos',['mul',8,'x']],['sin',['add',['mul',18,'x'],'phase']]]}
    const changes={search:{radius:6,when:[
      {if:test,set:{radius:16,effect:wave}},
      {if:['all',test,'landscape'],set:{radius:9,effect:{...wave,height:1}}}
    ]},rows:{spacing:5,when:[{if:['any','selectorOpen',['all','rtl','landscape']],set:{spacing:20}}]}}
    const radius=()=>parseFloat(getComputedStyle(bar).borderTopLeftRadius)
    const spacing=()=>parseFloat(getComputedStyle(row).columnGap)
    input.value='private fixture';input.focus();input.setSelectionRange(1,4)
    const before=call('inspect',{name:'search'})
    check(before.states.includes('searchFocus')&&!JSON.stringify(before).includes(input.value),'state privacy')
    const prepared=call('prepare',{changes})
    check(prepared.candidate&&radius()===0,'staging')
    mutate('apply',{candidate:prepared.candidate})
    check(radius()===16&&spacing()===5,'focus')
    check(getComputedStyle(bar,'::after').animationName==='none','reduced motion')
    stage.classList.add('landscape')
    check(radius()===9&&getComputedStyle(bar,'::after').height==='1px','ordered overrides')
    check(spacing()===(stage.dir==='rtl'?20:5),'direction')
    selector.setAttribute('aria-expanded','true')
    check(radius()===6&&spacing()===20&&getComputedStyle(bar,'::after').content==='none','closed')
    selector.setAttribute('aria-expanded','false')
    check(document.activeElement===input&&input.selectionStart===1&&input.selectionEnd===4,'selection')
    stage.classList.remove('landscape')
    const go=branch=>call('present',{changes:{search:{when:branch}}})
    const leaf={if:'searchFocus',set:{radius:2}}
    const bad=[
      [...Array(5).fill(leaf)], [{...leaf,if:'body *'}], [{...leaf,if:'__proto__'}],
      [{...leaf,if:['any','rtl']}], [{...leaf,if:['all','rtl','other']}],
      [{...leaf,if:['not',['not',['not',['not',['not',['not','rtl']]]]]]}],
      [{...leaf,set:{order:['left','right']}}], [{...leaf,set:{when:[leaf]}}],
      [{...leaf,set:{radius:47}}], [{...leaf,set:{opacity:0}}], [{...leaf,set:{effect:{...wave,color:'url(x)'}}}],
      [{...leaf,send:true}], [{...leaf,set:{}}], null
    ]
    for(const branch of bad){
      const result=go(branch)
      check(result.error&&result.revision===base&&radius()===16,'invalid must be atomic')
    }
    const saved=v.snapshot()
    mutate('present',{changes:{search:{when:[]}}})
    check(radius()===6,'clear condition')
    check(v.call(JSON.stringify({op:'present',base:0,changes})).error==='stale','stale')
    mutate('undo');check(radius()===16,'undo')
    mutate('redo');check(radius()===6,'redo')
    input.blur()
    v.close();check(styles()===start,'closed')
    v=open();base=0
    mutate('present',{changes:saved})
    const release=v.freeze()
    input.focus();check(radius()===16,'restored')
    release();check(radius()===0&&styles()===start,'release')
    // Switch the source and the drawing separately. Undo must never
    // resurrect old data or report whether a local record matched.
    v=open();base=0
    const pen={height:5,color:'#44ddcc',curve:['sin',['mul',15,'x']]}
    const plot=el=>getComputedStyle(el,'::before').clipPath
    const rowSize=()=>[row.offsetHeight,row.offsetWidth].join('x')
    const size=rowSize()
    row.toggleAttribute('data-draft',true)
    mutate('present',{changes:{marks:{from:'draft',effect:pen}}})
    const line=plot(row),mask=JSON.stringify(call('inspect',{name:'marks'}))
    check(line.startsWith('polygon')&&getComputedStyle(row,'::before').pointerEvents==='none','drawing')
    row.toggleAttribute('data-draft',false)
    check(plot(row)==='none'&&mask===JSON.stringify(call('inspect',{name:'marks'})),'private binding')
    const other=row.cloneNode(true)
    row.after(other)
    other.classList.add('unseen')
    const follow=['all','unread',['not','muted']]
    mutate('present',{changes:{marks:{from:follow}}})
    check(plot(other)===line&&plot(row)==='none','input changed')
    const contact=other.cloneNode(true)
    contact.removeAttribute('data-markable')
    row.after(contact)
    check(plot(contact)==='none','new contact is not a conversation')
    contact.remove()
    other.toggleAttribute('data-muted',true)
    check(plot(other)==='none','provider update')
    row.classList.add('unseen')
    mutate('present',{changes:{marks:{effect:{curve:['abs','x']}}}})
    const kept=call('inspect',{name:'marks'}).edit
    check(kept.effect.height===pen.height&&kept.effect.color===pen.color,'preserve existing stroke')
    check(plot(row)!==line&&plot(row)!=='none'&&plot(other)==='none','renderer changed')
    mutate('undo');check(plot(row)===line&&plot(other)==='none','undo drawing only')
    other.toggleAttribute('data-draft',true)
    mutate('undo');check(plot(row)==='none'&&plot(other)===line,'undo source on fresh data')
    for (const proposal of [{from:'constructor'},{from:'unread, body'},{from:['any','unread','contactName']},
          {effect:wave},{effect:{}},{effect:null},{effect:{curve:['eval']}},{effect:{color:'red'}},{order:['body']},{when:[]},{opacity:0}]){
      const result=call('present',{changes:{marks:proposal}})
      check(result.error&&result.revision===base&&plot(other)===line,'bad binding')
    }
    check(size===rowSize()&&document.activeElement===input,'geometry and focus')
    v.close();check(plot(other)==='none'&&styles()===start,'release drawing')
    // A host may deliver any local event through a payload-free subscription.
    // A second surface below uses a real DOM adapter. No account is involved.
    const listeners=new Map()
    const source=id=>({id,listen(_,notify,signal){
      listeners.set(id,notify)
      signal.addEventListener('abort',()=>listeners.delete(id),{once:true})
      if(id==='broken')throw Error('adapter')
    }})
    const events={first:source('first'),second:source('second'),broken:source('broken')}
    const regions={marker:{selector:'.lookup',decoration:6,events,states:{focus:':focus-within'}}}
    v=openVisualSession({root,regions,authorized:()=>true,signal:controller.signal})
    base=0
    const mark=()=>getComputedStyle(bar,'::after').clipPath
    const pulse=name=>['recent',name,1500]
    const change=marker=>({changes:{marker}})
    const originalIdle=window.requestIdleCallback,originalCancel=window.cancelIdleCallback
    let refine
    window.requestIdleCallback=fn=>{refine=fn;return 1}
    window.cancelIdleCallback=()=>{refine=null}
    const candidate=call('prepare',change({during:['all','focus',pulse('first')],effect:pen}))
    check(candidate.candidate&&!listeners.size,'no speculative subscription')
    mutate('apply',{candidate:candidate.candidate})
    const notify=listeners.get('first')
    notify()
    const rough=mark()
    await new Promise(resolve=>requestAnimationFrame(resolve))
    refine({timeRemaining:()=>20})
    window.requestIdleCallback=originalIdle
    window.cancelIdleCallback=originalCancel
    const path=mark()
    check(path.split(',').length>rough.split(',').length,'idle detail increased')
    check(path!=='none'&&listeners.size===1,'active pulse')
    mutate('present',change({effect:{...pen,curve:['abs','x']}}))
    check(mark()!==path&&mark()!=='none'&&listeners.get('first')===notify,'reuse subscription')
    mutate('undo')
    check(mark()===path,'undo while active')
    for(const during of [['recent','constructor',120],['recent','first',10],
       ['recent','first',5001],['recent','first',200.5],['recent','first',null],
       ['recent','first',200,0],['recent','body',500],['any',pulse('second'),pulse('broken')]]){
      const failed=call('present',change({during}))
      check(failed.error&&base===failed.revision&&mark()===path&&listeners.size===1,'failure rollback')
    }
    mutate('present',change({during:pulse('second')}))
    notify()
    check(!listeners.has('first')&&mark()==='none','late event ignored')
    listeners.get('second')()
    check(mark()===path,'same expression on another stream')
    mutate('undo')
    check(mark()==='none'&&listeners.has('first'),'no stale replay')
    listeners.get('first')()
    check(mark()===path&&document.activeElement===input,'focus and projection preserved')
    mutate('stock')
    check(!listeners.size&&mark()==='none','idle')
    v.close()
    let access=true
    const openGranted=()=>openVisualSession({root,regions,authorized:()=>access,signal:controller.signal})
    v=openGranted();base=0
    mutate('present',change({during:pulse('first'),effect:pen}))
    access=false
    listeners.get('first')()
    check(mark()==='none'&&!listeners.size&&styles()===start,'expiry before next command')
    access=true
    v=openGranted();base=0
    mutate('present',change({during:pulse('second'),effect:pen}))
    const unmount=v.freeze()
    access=false
    listeners.get('second')()
    check(mark()===path,'saved drawing retains full detail outside the live session')
    unmount.resetEvents()
    check(mark()==='none'&&listeners.size===1,'a new room clears only transient events')
    listeners.get('second')()
    check(mark()===path,'saved rule can fire in the new room')
    unmount()
    check(mark()==='none'&&!listeners.size&&styles()===start,'saved view unmounted')
    // The runtime is independent of the inbox and knows no playback command.
    const player=stage.querySelector('article')
    const playerView=openVisualSession({root:player,authorized:()=>true,signal:controller.signal,
      regions:{meter:{selector:'.meter',decoration:6,events:{seek:scrollSource('seek','button')},parameters:{gap:['padding-inline',0,16]},
        states:{playing:'[data-playing]',keyboard:':focus-within'}}}})
    check(Object.keys(playerView.brief()).join()==='meter','host scoped tree')
    const reply=playerView.call(JSON.stringify({op:'present',base:0,changes:{
      meter:{when:[{if:['all','playing',['not','keyboard']],set:{gap:7}}]}}}))
    check(reply.applied,'other surface')
    const pad=()=>parseFloat(getComputedStyle(player.lastChild).paddingInlineStart)
    player.toggleAttribute('data-playing',true);check(pad()===7,'other host signal')
    player.firstChild.focus();check(pad()===0,'local change')
    player.firstChild.blur();check(pad()===7,'local resume')
    const momentary=playerView.call(JSON.stringify({op:'present',base:1,changes:{
      meter:{during:['recent','seek',100],effect:pen}}}))
    const marker=()=>getComputedStyle(player.lastChild,'::after').clipPath
    const seek=()=>player.firstChild.dispatchEvent(new Event('scroll'))
    seek()
    check(momentary.applied&&marker()===rough,'second surface')
    await new Promise(resolve=>setTimeout(resolve,160))
    check(marker()==='none','expires without polling')
    seek()
    controller.abort()
    seek()
    check(marker()==='none'&&!player.hasAttribute('data-vpulse-seek-100'),'no events after revoke')
    check(pad()===0&&styles()===start,'revocation cleans up')
    let denied=false
    try{playerView.brief()}catch{denied=true}
    check(denied,'index requires active grant')
  })
  assert.deepEqual(errors,[])
  await page.close()
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    for (const dir of ['rtl','ltr']) await exercise(browser,dir)
    console.log('PASS · live conditions, separate hosts, focus, revisions, reduced motion, bounds, revocation')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
