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
    // The presentation can change without rewriting the data or function.
    const band={low:['sub',['mul',0.62,'y'],0.32],high:['add',['mul',0.62,'y'],0.32]}
    const projection=call('prepare',{changes:{marks:{band}}})
    check(projection.candidate&&plot(other)===line,'new representation stays staged')
    mutate('apply',{candidate:projection.candidate})
    const contour=plot(other)
    const model=call('inspect',{name:'marks'})
    check(contour!==line&&contour.startsWith('polygon')&&model.band.version===1&&
      JSON.stringify(model.edit.effect)===JSON.stringify(pen)&&model.edit.from==='draft','representation and signal are independent')
    mutate('present',{changes:{marks:{from:follow}}})
    check(plot(row)===contour&&plot(other)==='none','new data with same renderer')
    other.removeAttribute('data-draft')
    mutate('undo')
    check(plot(row)==='none'&&plot(other)==='none','undo reads current data')
    other.toggleAttribute('data-draft',true)
    check(plot(other)===contour,'retained contour')
    for(const bad of [true,'css',{},[],{low:0},{low:'x',high:'secret'},
      {...band,html:'unsafe'}, {...band,low:['mul',1e30,'y']}]){
      const result=call('present',{changes:{marks:{band:bad}}})
      check(result.error&&result.revision===base&&plot(other)===contour,'broken renderer cannot replace active')
    }
    check(call('present',{changes:{marks:{effect:{curve:'y'}}}}).error,'mapped coordinate is not a raw signal')
    mutate('present',{changes:{marks:{band:null}}})
    check(plot(other)===line,'legacy representation restored')
    for (const proposal of [{from:'constructor'},{from:'unread, body'},{from:['any','unread','contactName']},
          {effect:wave},{effect:{}},{effect:null},{effect:{curve:['eval']}},{effect:{color:'red'}},{order:['body']},{when:[]},{opacity:0}]){
      const result=call('present',{changes:{marks:proposal}})
      check(result.error&&result.revision===base&&plot(other)===line,'bad binding')
    }
    check(size===rowSize()&&document.activeElement===input,'geometry and focus')
    v.close();check(plot(other)==='none'&&styles()===start,'release drawing')
    // One workflow can gate both a search drawing and the current rows.
    // Usable data, event order and the renderer change independently.
    v=open();base=0
    const list=document.createElement('div'),rail=document.createElement('div')
    list.id='contacts';rail.className='sourceRail';root.append(list,rail)
    const scroll=el=>el.dispatchEvent(new Event('scroll'))
    const reset=()=>input.dispatchEvent(new FocusEvent('focusin',{bubbles:true}))
    const visible=()=>getComputedStyle(bar,'::after').clipPath!=='none'
    const order=['until',['listScroll','sourceScroll'],'searchFocus']
    const two=call('prepare',{changes:{
      search:{radius:8,effect:pen,during:order,when:[{if:['all',order,['not','selectorOpen']],set:{radius:18}}]},
      marks:{from:'draft',effect:pen,during:order}
    }})
    check(two.candidate,'prepared an ordered local workflow')
    scroll(list)
    mutate('apply',{candidate:two.candidate})
    scroll(rail)
    check(!visible()&&plot(other)==='none','preparation and reversed order are inert')
    scroll(list);reset();scroll(rail)
    check(!visible(),'stop resets a partial sequence')
    const privacy=JSON.stringify(call('inspect',{name:'marks'}))
    selector.setAttribute('aria-expanded','false')
    const installed=JSON.stringify(v.display())
    const detached=v.display();detached[0].conditions[0][1][1][0]='changed'
    check(radius()===8&&JSON.stringify(v.display())===installed,'receipt and idle geometry')
    const badOrder=call('present',{changes:{search:{when:[{if:['until',['listScroll','unknown'],'searchFocus'],set:{radius:21}}]}}})
    check(badOrder.error&&badOrder.revision===base&&radius()===8,'failed conditional binding is inert')
    scroll(list);scroll(list);scroll(rail)
    check(visible()&&plot(other)===line&&plot(row)==='none','one rule across hosts')
    check(privacy===JSON.stringify(call('inspect',{name:'marks'})),'no workflow state is exported')
    check(radius()===18&&JSON.stringify(v.display())===installed,'one ordered expression drives shape and decoration privately')
    selector.setAttribute('aria-expanded','true')
    check(radius()===8&&visible(),'local state changes only its own projection')
    selector.setAttribute('aria-expanded','false')
    mutate('present',{changes:{marks:{from:follow}}})
    check(visible()&&plot(other)==='none'&&plot(row)===line,'active program on new data')
    mutate('present',{changes:{marks:{effect:{curve:['abs','x']}}}})
    check(visible()&&plot(row)!==line&&plot(row)!=='none','redraw preserves state')
    mutate('undo')
    check(plot(row)===line,'undo with live inputs')
    for(const test of [[],['listScroll'],[['listScroll','listScroll'],'searchFocus'],
      ['constructor','searchBlur'],[[],'searchFocus'],['listScroll','listScroll'],
      [['listScroll','sourceScroll','searchFocus','searchBlur','other'],'searchBlur'],
      ['listScroll','send'],['listScroll','searchBlur',true]]){
      const bad=call('present',{changes:{marks:{during:['until',...test]}}})
      check(bad.error&&bad.revision===base&&plot(row)===line,'reject invalid event sequence')
    }
    reset();scroll(list)
    const retained=v.freeze()
    scroll(rail)
    check(visible()&&plot(row)!=='none','save retained partial progress')
    retained.resetEvents()
    check(!visible()&&plot(row)==='none'&&radius()===8,'navigation clears sticky state')
    scroll(rail)
    check(!visible(),'old room sequence cannot complete')
    scroll(list);scroll(rail)
    check(visible(),'next room can start a fresh sequence')
    retained()
    check(!visible()&&plot(row)==='none'&&styles()===start,'release all workflow bindings')
    // Swap the host adapter while its first event has already happened.
    // The same logical input drives a conditional style and two decorations.
    {
      v=open();base=0
      const eventController=new AbortController()
      const order=['until',['listScroll','sourceScroll'],'searchFocus']
      const entry=()=>({region:'search',event:'sourceScroll'})
      const install=(prepare,signal)=>v.replaceInput({...entry(),prepare,signal})
      const registered=()=>!!root.querySelector('.lookup')
      let hits=0,oldPulse,newPulse,late,oldGrant
      const adapter=save=>({version:1,listen(node,emit,signal){
        hits++;save(emit,signal);emit()
      }})
      check((await install(()=>adapter(()=>{}))).error==='inactive'&&!hits,'no preparation while idle')
      check((await v.replaceInput({...entry(),event:'private',prepare:()=>{hits++}})).error==='unsupported'&&!hits,'not a port')
      mutate('present',{changes:{search:{radius:7,during:order,effect:pen,
        when:[{if:order,set:{radius:15}}]},marks:{from:'draft',effect:pen,during:order}}})
      check(call('replaceInput',entry()).error&&base===1,'transport cannot bind executable inputs')
      scroll(list)
      const slow=install(({signal})=>new Promise(resolve=>{
        signal.addEventListener('abort',()=>{late=true})
        oldPulse=resolve
      }))
      scroll(rail)
      check(visible()&&radius()===15,'current implementation works during load')
      reset();scroll(list)
      const fast=await install(()=>adapter((fn,signal)=>{newPulse=fn;oldGrant=signal}))
      check(fast.applied&&(await slow).error==='cancelled'&&late&&hits===1&&!visible(),'newer input wins without a speculative event')
      oldPulse(adapter(()=>{}))
      await Promise.resolve()
      scroll(rail)
      check(!visible()&&hits===1,'late preparation and retired callback inert')
      mutate('present',{changes:{search:{band}}})
      newPulse()
      check(visible()&&radius()===15&&plot(other)!=='none','new listener resumes old progress across renderer change')
      const previous=call('inspect',{name:'search'})
      const failed=await install(()=>({version:1,listen(node,emit,signal){
        emit();signal.addEventListener('abort',()=>{hits++});throw Error('private')
      }}))
      check(failed.error==='event-unavailable'&&visible()&&hits===2&&!oldGrant.aborted,'failure leaves previous input live')
      const invalid=await install(()=>({version:2,listen(){hits++}}))
      check(invalid.error==='incompatible'&&hits===2&&!oldGrant.aborted,'contract version checked before connecting')
      const waiting=install(()=>new Promise(()=>{}),eventController.signal)
      eventController.abort()
      check((await waiting).error==='cancelled'&&!oldGrant.aborted,'cancelled prepare can ignore cancellation')
      reset();scroll(list);newPulse()
      check(visible()&&registered()&&JSON.stringify(previous)===JSON.stringify(call('inspect',{name:'search'})),'no workflow history in inspector')
      reset();scroll(list)
      const suspended=install(()=>new Promise(()=>{}))
      const detached=v.freeze()
      check((await suspended).error==='cancelled'&&oldGrant.aborted,'save revokes temporary adapters')
      newPulse()
      check(!visible(),'post-save callback ignored')
      scroll(rail)
      check(visible()&&radius()===15,'saved view uses host default and keeps progress')
      detached()
      check(!visible()&&styles()===start,'saved view released')
      v=open();base=0
      mutate('present',{changes:{search:{effect:pen,during:order}}})
      const obsolete=install(()=>new Promise(()=>{}))
      mutate('stock')
      check((await obsolete).error==='cancelled','source removal aborts pending work')
      mutate('undo')
      const pending=install(()=>new Promise(()=>{}))
      v.close()
      check((await pending).error==='cancelled'&&styles()===start,'revocation aborts pending work')
    }
    list.remove();rail.remove()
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
    // A single input adapter can feed a timed and an ordered condition.
    const during=['any',pulse('first'),['until','first','second']]
    mutate('present',change({during}))
    check(listeners.size===2&&listeners.get('first')===notify,'fanout shares one listener')
    notify()
    const stop=listeners.get('second')
    const badSource=call('present',change({during:['until','first','broken']}))
    check(badSource.error&&listeners.get('first')===notify&&listeners.get('second')===stop&&
      listeners.size===2&&mark()===path,'broken input preserves the existing workflow')
    mutate('undo')
    stop()
    check(!listeners.has('second')&&mark()===path,'retired callback ignored')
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
    // Grant preview selection separately. A normal stream cannot acquire
    // this port by knowing its command or reusing another view's revision.
    {
      const variants=[
        {marker:{effect:pen,during:pulse('first')}},
        {marker:{effect:pen,during:pulse('second')}},
        {marker:{effect:pen,during:pulse('broken')}}
      ]
      access=true;v=openGranted();base=0
      check(!call('catalog').commands.includes('compare')&&call('compare',{variants}).error&&
        call('choose',{choice:1}).error,'ordinary stream stays read-only for selection')
      v.close()
      v=openVisualSession({root,regions,authorized:()=>access,allowCompare:true,signal:controller.signal})
      base=0
      const read=choice=>call('inspect',{choice,name:'marker'}).edit
      const saved=call('prepare',change({effect:pen})).candidate
      const bad=call('compare',{variants:[variants[1],{marker:{command:'send'}}]})
      check(bad.error&&!listeners.size&&styles()===start+1&&base===0,'bad sibling leaves pending and live version unchanged')
      mutate('apply',{candidate:saved})
      mutate('compare',{variants})
      check(call('catalog').comparison.selected===1&&read(2).during[1]==='second'&&!read(0).during,'independent siblings')
      check(listeners.size===1&&listeners.has('first'),'only selected option listens')
      const emit=listeners.get('first')
      emit()
      const rendered=mark(),kept=styles()
      check(rendered!=='none'&&call('choose',{choice:3}).error==='event-unavailable'&&mark()===rendered&&
        listeners.get('first')===emit&&styles()===kept,'failed startup preserves active option')
      check(call('choose',{choice:1,base:0}).error==='stale'&&call('choose',{choice:4}).error==='unknown-choice','old or invalid gesture rejected')
      mutate('choose',{choice:2})
      emit()
      check(mark()==='none'&&listeners.size===1&&listeners.has('second'),'retired callback ignored')
      mutate('present',change({effect:{...pen,color:'#bb4466'}}))
      check(read(2).effect.color==='#bb4466'&&read(1).effect.color===pen.color,'edit one sibling')
      mutate('undo')
      check(read(2).effect.color===pen.color&&call('catalog').comparison.selected===2,'undo keeps alternatives')
      mutate('redo')
      for(let i=0;i<100;i++)mutate('choose',{choice:(i%2)+1})
      check(styles()<=kept+1&&listeners.size===1,'no sheet or listener growth during browsing')
      mutate('undo');mutate('undo')
      check(!call('catalog').comparison&&!listeners.size&&v.snapshot().marker.effect.color===pen.color,'one comparison in history')
      mutate('redo')
      mutate('choose',{choice:0})
      check(mark()!=='none'&&!listeners.size,'original retains its own rule')
      mutate('choose',{choice:2})
      const snap=JSON.stringify(v.snapshot())
      check(!/choice|options|first|broken/.test(snap)&&snap.includes('second'),'only current recipe persists')
      const detach=v.freeze()
      check(styles()===start+1&&listeners.size===1&&listeners.has('second'),'unselected views released on save')
      detach()
      check(styles()===start&&!listeners.size,'comparison disposed')
      v=openVisualSession({root,regions,authorized:()=>access,allowCompare:true,signal:controller.signal});base=0
      mutate('compare',{variants})
      access=false
      check(call('choose',{choice:2}).error==='expired'&&!listeners.size&&styles()===start,'revocation precedes activation')
      access=true
    }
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
  // An unrelated, unprivileged fixture gets a port only through the host.
  // App-level visual grants alone cannot issue shortcuts or read selection.
  // A previously unknown host grants two static style checks. No selector,
  // state bit or host exception may be carried in the result.
  await page.evaluate(()=>{
    const root=document.createElement('section')
    root.innerHTML='<div class="ribbon"></div><div class="tray"></div><div class="sensitive"></div>'
    document.body.append(root)
    const [ribbon,tray]=root.children
    const check=(ok,why)=>{if(!ok)throw Error(why)}
    let allowed=true,opened=0,stopped=0,reads=0,probe='normal'
    const host=document.querySelectorAll('style').length
    const trigger={id:'ping',listen(_,pulse,signal){
      opened++;signal.addEventListener('abort',()=>stopped++)
      root.addEventListener('ping',pulse,{signal})
    }}
    const region={role:'ribbon',parameters:{curve:['border-radius',0,24]},observeStyle:true,
      states:{active:'.active'},events:{ping:trigger}}
    const view=openVisualSession({root,allowCompare:true,authorized:()=>allowed,signal:new AbortController().signal,
      regions:{ribbon:{...region,selector:'.ribbon'},tray:{role:'tray',selector:'.tray',observeStyle:true,
        parameters:{distance:['column-gap',0,18]}},sensitive:{...region,privateGeometry:true,selector:'.sensitive'}}})
    const query=root.querySelector.bind(root)
    root.querySelector=selector=>{
      reads++
      if(probe==='throw')throw Error('private-host-payload')
      if(probe==='revoke')allowed=false
      return query(selector)
    }
    let base=0
    const run=(op,patch={})=>{
      const result=view.call(JSON.stringify({op,base,...patch}),true)
      if(result.applied)base++
      check(result.revision===base,'incorrect revision after '+op)
      return result
    }
    const apply=changes=>run('present',{changes})
    const radius=()=>getComputedStyle(ribbon).borderTopLeftRadius
    const start=apply({ribbon:{curve:6,when:[{if:['recent','ping',2000],set:{curve:12}}]},sensitive:{curve:8}})
    check(start.applied&&!start.checked&&!reads&&opened===1,'conditional/private style probe')
    const changes={ribbon:{when:[],curve:7},tray:{distance:4}}
    const first=run('prepare',{changes})
    check(first.candidate&&!reads,'prepare must not observe')
    root.dispatchEvent(new Event('ping'))
    check(radius()==='12px','prior binding')
    tray.style.setProperty('column-gap','17px','important')
    const previous=root.getAttribute('data-visual-preview')
    for(let i=0;i<5;i++){
      check(apply(changes).error==='style-conflict','batch rejection')
      check(view.call('{"op":"catalog"}').history.canRedo===false,'failed change in history')
    }
    check(!stopped&&opened===1&&radius()==='12px'&&root.getAttribute('data-visual-preview')===previous,'preserve subscriptions')
    check(document.querySelectorAll('style').length===host+2,'do not leak failed candidates')
    const sheet=document.head.querySelector('style:last-of-type')
    const before=reads
    sheet.sheet.disabled=true
    check(run('apply',{candidate:first.candidate}).error==='style-blocked'&&before===reads,'inactive staged sheet')
    sheet.sheet.disabled=false
    sheet.media='not all'
    check(run('apply',{candidate:first.candidate}).error==='style-blocked'&&before===reads,'restricted staged sheet')
    sheet.media=''
    tray.style.removeProperty('column-gap')
    const committed=run('apply',{candidate:first.candidate})
    check(committed.checked?.length===2&&committed.checked[1].key==='distance'&&radius()==='7px'&&stopped===1,'atomic retry')
    sheet.sheet.disabled=true
    let blocked=false
    try{view.snapshot()}catch(e){blocked=e.message==='style-blocked'}
    check(blocked,'prevent a detached design entering local storage')
    sheet.sheet.disabled=false
    check(view.snapshot().tray.distance===4,'recovered design')
    probe='throw'
    const hidden=run('adjust',{delta:1})
    check(hidden.error==='unavailable'&&!JSON.stringify(hidden).includes('private-host-payload'),'host message leaked')
    probe='normal'
    const comparison=run('compare',{variants:[{ribbon:{curve:10}},{tray:{distance:11}}]})
    check(comparison.checked?.[0].key==='curve'&&radius()==='10px','check selected alternative')
    tray.style.setProperty('column-gap','3px','important')
    check(run('choose',{choice:2}).error==='style-conflict'&&radius()==='10px','alternative rollback')
    tray.style.removeProperty('column-gap')
    check(run('choose',{choice:2}).checked?.[0].key==='distance','retry alternative')
    check(run('undo').applied&&radius()==='7px','one undo after alternatives')
    const empty=run('prepare',{changes:{sensitive:{curve:13}}})
    const truncated=document.head.querySelector('style:last-of-type').sheet
    truncated.deleteRule(0)
    check(run('apply',{candidate:empty.candidate}).error==='style-blocked'&&radius()==='7px','incomplete private layer')
    probe='revoke'
    check(apply({ribbon:{curve:4}}).error==='expired'&&!root.hasAttribute('data-visual-preview')&&
      document.querySelectorAll('style').length===host,'revoked access must close')
    root.remove()
  })
  await page.addScriptTag({content:src('surface')})
  await page.evaluate(()=>{
    const root=document.querySelector('article')
    root.innerHTML='<form><div class="query"><textarea>local text</textarea></div></form>'
    const input=root.querySelector('textarea')
    const regions={other:{selector:'.query',textTarget:'.query > textarea',privateGeometry:true,parameters:{radius:['border-radius',0,20]}}}
    const controller=new AbortController(),signal=controller.signal
    let grant=true,base=0
    const open=port=>openVisualSession({root,regions,authorized:()=>grant,port,signal})
    const apply=(shortcut,op='present')=>{
      const result=view.call(JSON.stringify({op,base,changes:{other:{shortcut}}}))
      base=result.revision
      return result
    }
    const start={action:'caretStart'},end={action:'caretEnd'}
    let view=open()
    if(view.brief().other.shortcut||apply(start).error!=='unsupported-shortcut')throw Error('no host port')
    view.close()
    view=open(visualControlPort((he,en)=>en))
    input.focus()
    input.setSelectionRange(3,6)
    const button=()=>root.querySelector('.rtShortcut')
    if(!apply(start,'prepare').candidate||button())throw Error('premature offer')
    if(!apply(start).applied||!button())throw Error('no control')
    const first=button()
    for(const candidate of [{action:'send'},{action:'__proto__'},{action:'caretStart',target:'textarea'},
      {action:'caretEnd',version:2},{action:'caretStart',during:'text'},false,[],{}]){
      if(!apply(candidate).error||button()!==first)throw Error('invalid shortcut replaced a working one')
    }
    if(JSON.stringify(view.brief()).includes('textarea')||JSON.stringify(view.display()).includes('local text'))throw Error('private host data')
    if(!view.call(JSON.stringify({op:'invoke',base})).error)throw Error('invoked command')
    window.setOffer=(endRequested)=>apply(endRequested?end:start).applied
    window.revoke=()=>{grant=false}
    window.range=()=>[input.selectionStart,input.selectionEnd,input.value]
    window.resetControl=()=>controller.abort()
  })
  const button=page.locator('.rtShortcut')
  const box=await button.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  await page.mouse.down()
  assert.equal(await page.evaluate(()=>window.setOffer(true)),true)
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(()=>window.range()),[3,6,'local text'])
  await button.click()
  assert.deepEqual(await page.evaluate(()=>window.range()),[10,10,'local text'])
  await page.evaluate(()=>{window.setOffer(false);window.revoke()})
  await button.click()
  assert.deepEqual(await page.evaluate(()=>window.range()),[10,10,'local text'])
  assert.equal(await button.count(),0)
  await page.evaluate(()=>window.resetControl())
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
