// Synthetic and offline. No real content, microphone or provider is used.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {chromium} = require('playwright-core')

async function test(browser,dir) {
  const page = await browser.newPage({viewport:{width:360,height:740}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{errors.push('network');return route.abort()})
  await page.setContent('<div dir="'+dir+'"><div id="scope"></div><nav><button>Other</button></nav></div>')
  const source=['strips','behavior','session','discovery','tree'].map(name=>readFileSync(join(__dirname,name+'.js'),'utf8')).join('\n')
  await page.addScriptTag({content:source})
  await page.evaluate(()=>{
    const check=(ok,what)=>{if(!ok)throw Error(what)}
    const root=document.querySelector('#scope'), outside=root.nextElementSibling.firstChild
    const initialStyles=document.querySelectorAll('style').length
    check(!Object.keys(discoverVisualRegions(root)).length,'empty mount')
    const liveController=new AbortController()
    const live=openVisualSession({root,authorized:()=>true,signal:liveController.signal})
    const request=(op,params={})=>live.call(JSON.stringify({op,...params}))
    const before=request('catalog')
    // A new screen and labels selected after loading the engine.
    const secret='opaque'+Math.random().toString(36).slice(2)
    const screen=document.createElement('section')
    screen.id=secret
    screen.innerHTML='<nav><button>'+secret+'</button></nav>'+
      '<div role="toolbar"><button></button></div><div role="tablist"><span role="tab"></span></div>'
    root.append(screen)
    const nav=screen.firstChild, button=nav.firstChild
    button.setAttribute('aria-label',secret)
    nav.className=secret
    const after=request('catalog')
    check(after.revision===before.revision+1 && after.regions.includes('toolbarButtons') &&
      !JSON.stringify(after).includes(secret),'discover mounted controls')
    const changesLive={toolbarButtons:{radius:11}}
    const tool=screen.children[1].firstChild
    const was=getComputedStyle(tool).borderTopLeftRadius
    check(request('present',{base:before.revision,changes:changesLive}).error==='stale','previous screen')
    check(request('present',{base:after.revision,changes:changesLive}).applied &&
      getComputedStyle(tool).borderTopLeftRadius==='11px','new control edit')
    check(request('undo',{base:after.revision+1}).applied &&
      getComputedStyle(tool).borderTopLeftRadius===was,'new control undo')
    liveController.abort()
    check(request('catalog').error,'revoked access')
    let actions=0
    button.onclick=()=>actions++
    const privateHosts=[
      '<form>', '<dialog open>', '<div role="dialog">','<div role="log">','<article>', '<div role="list">',
      '<div hidden>', '<div inert>', '<div aria-hidden="true">', '<div contenteditable>',
      '<div data-visual-private>', '<div data-auth>', '<div data-visual-editor>',
      '<div><input type="password">', '<div><input autocomplete="one-time-code">'
    ].map(mark=>{
      const wrap=document.createElement('div')
      wrap.innerHTML=mark+'<aside><nav><button>Secret</button></nav></aside>'
      root.append(wrap)
      return wrap.querySelector('aside')
    })
    function guard(node,key){
      Object.defineProperty(node,key,{configurable:true,get(){throw Error('read '+key)}})
    }
    for(const node of [screen,nav,button])for(const key of ['className','id','textContent','innerHTML','innerText'])guard(node,key)
    for(const node of root.querySelectorAll('input'))guard(node,'value')
    let reads=0
    root.querySelector=()=>{reads++;throw Error('read target')}
    root.querySelectorAll=()=>{reads++;throw Error('walked tree')}
    const regions=discoverVisualRegions(root)
    check(Object.keys(regions).join()==='navigation,navigationButtons,toolbar,toolbarButtons,tabs,tabsButtons,region','unknown screen')
    check(privateHosts.every(host=>!Object.keys(discoverVisualRegions(host)).length),'protected roots')
    check(!JSON.stringify(regions).includes(secret),'host values in descriptors')
    const open=roles=>{
      const controller=new AbortController()
      const view=openVisualSession({root,regions:roles,authorized:()=>true,signal:controller.signal})
      const call=(op,params={})=>view.call(JSON.stringify({op,...params}))
      return {view,call,controller}
    }
    const {view,call,controller}=open(regions)
    const catalog=call('catalog')
    const details=catalog.regions.map(name=>call('inspect',{name}))
    const projection=JSON.stringify([catalog,view.brief(),details])
    check(!reads && !projection.includes(secret) && !/selector|column-gap|border-radius|password|screen|data-/.test(projection),'projection leak')
    check(details.every(d=>d.bounds===null && !d.direction) && catalog.parents.tabsButtons==='tabs','private geometry')
    const radius=n=>getComputedStyle(n).borderTopLeftRadius
    const old=radius(button),other=radius(outside)
    const edit=changes=>call('present',{base:0,changes})
    for(const invalid of [{navigation:{spacing:999}}, {navigationButtons:{radius:-1}},
      {navigation:{order:['x']}},{navigation:{onclick:'click'}},{navigation:{selector:'*'}},
      {navigation:{effect:{}}},{sidebar:{radius:7}},{[secret]:{radius:1}}]){
      check(edit(invalid).error && radius(button)===old,'unsafe edit')
    }
    button.focus()
    const changes={navigation:{spacing:5},navigationButtons:{radius:17},tabsButtons:{radius:12}}
    check(edit(changes).applied && document.activeElement===button && !actions,'activation')
    check(radius(button)==='17px' && getComputedStyle(nav).columnGap==='5px' &&
      radius(screen.lastChild.firstChild)==='12px','presentation')
    check(radius(outside)===other && privateHosts.every(x=>radius(x.querySelector('button'))===old),'outside grant')
    const next=document.createElement('button')
    nav.append(next)
    check(radius(next)==='17px' && Object.keys(discoverVisualRegions(root)).join()===Object.keys(regions).join(),'repeated nodes')
    nav.setAttribute('data-visual-private','')
    check(radius(next)===old && !discoverVisualRegions(root).navigation,'live exclusion')
    nav.removeAttribute('data-visual-private')
    const slot=privateHosts[0].querySelector('nav')
    slot.append(next)
    check(radius(next)===old,'moved out of grant')
    check(call('undo',{base:1}).applied && radius(button)===old,'undo')
    check(call('redo',{base:2}).applied && radius(button)==='17px','redo')
    controller.abort()
    check(call('catalog').error==='expired' && radius(button)===old && !actions,'revoke')
    root.replaceChildren()
    const restore=discoverVisualRegions(root,['navigationButtons',secret,'__proto__','constructor'])
    check(Object.keys(restore).join()==='navigation,navigationButtons','restore allowlist')
    const saved=open(restore)
    check(saved.call('present',{base:0,changes:{navigationButtons:{radius:14}}}).applied,'absent target restore')
    const release=saved.view.freeze()
    const remount=document.createElement('div')
    remount.innerHTML='<div role="navigation"><button>New</button></div>'
    root.append(remount)
    const restored=remount.firstChild.firstChild
    check(radius(restored)==='14px','restored after remount')
    release()
    check(radius(restored)===old && document.querySelectorAll('style').length===initialStyles &&
      !root.hasAttribute('data-visual-preview'),'clean release')
    const original=Element.prototype.matches
    let visited=new Set()
    Element.prototype.matches=function(...args){visited.add(this);return original.apply(this,args)}
    try {
      root.innerHTML='<button>Action</button>'+'<div>'+('<div>'.repeat(40)+'<nav></nav>'+'</div>'.repeat(40)).repeat(300)+'</div>'
      const bounded=discoverVisualRegions(root)
      check(visited.size<=160 && bounded.rootButtons && !bounded.navigation,'bounded structure')
      const direct=open(bounded)
      check(direct.call('present',{base:0,changes:{rootButtons:{radius:20}}}).applied &&
        radius(root.firstChild)==='20px','direct controls')
      direct.view.close()
    } finally {Element.prototype.matches=original}
    check(root.attributes.length===1 && document.querySelectorAll('style').length===initialStyles,'clean discovery')
  })
  await page.evaluate(async dir=>{
    const check=(ok,what)=>{if(!ok)throw Error(what)}
    const root=document.createElement('div')
    document.body.append(root)
    root.dir=dir
    const secret='personal'+Math.random().toString(36).slice(2)
    root.innerHTML='<input><nav><button aria-current="page"></button></nav>'+
      '<div role="toolbar"><button aria-expanded="true"></button></div>'+
      '<div role="tablist"><button role="tab" aria-selected="true"></button></div>'+
      '<div role="group"><button aria-pressed="true"></button><button></button></div>'
    const [nav,tool,tab,a,b]=root.querySelectorAll('button')
    a.setAttribute('aria-label',secret)
    const field=root.firstChild
    field.value=secret;field.focus();field.setSelectionRange(1,4)
    let calls=0
    root.onclick=()=>calls++
    const signal=new AbortController().signal
    const authorize={root,authorized:()=>true,signal}
    const ungranted=openVisualSession(authorize)
    const base={from:['all','active',['not','disabled']],color:'#8050E0',edges:['start']}
    const changes={groupButtons:{indicator:base}}
    check(ungranted.call(JSON.stringify({op:'present',base:0,changes})).error==='unsupported-indicator','no grant')
    ungranted.close()
    let allowed=true,live=0,total=0
    const events={},pulse={}
    for(const id of ['enter','leave'])events[id]={id,listen(_,send,signal){
      pulse[id]=send;live++;total++
      signal.addEventListener('abort',()=>live--,{once:true})
    }}
    const grant={...authorize,authorized:()=>allowed,indicatorInputs:{events}}
    const view=openVisualSession(grant)
    const call=(op,args={})=>view.call(JSON.stringify({op,...args}))
    const cat=()=>call('catalog')
    const write=(indicator,other={})=>call('present',{base:cat().revision,changes:{...other,groupButtons:{indicator}}})
    const style=node=>getComputedStyle(node).boxShadow
    const lit=node=>style(node).includes('128, 80, 224')
    const guide=view.brief().groupButtons.indicator
    check(guide.signals.join()==='active,expanded,disabled,held'&&guide.version===1,'capabilities')
    const other={toolbarButtons:{indicator:{...base,from:'expanded'}},
      navigationButtons:{indicator:base},tabsButtons:{indicator:base}}
    const start=write({...base,during:['until','enter','leave']},other)
    check(start.applied&&[nav,tool,tab].every(lit)&&!lit(a)&&live===2,'controls '+JSON.stringify(start))
    pulse.enter()
    check(lit(a)&&!lit(b)&&style(a).includes(dir==='rtl'?'-2px':' 2px'),'logical direction '+style(a))
    const before=JSON.stringify([view.brief(),cat(),call('inspect',{name:'groupButtons'})])
    a.setAttribute('aria-pressed','false');b.setAttribute('aria-pressed','true')
    check(!lit(a)&&lit(b),'choice changed')
    b.disabled=true;check(!lit(b),'expression')
    b.disabled=false;b.closest('[role=group]').setAttribute('data-visual-private','')
    check(!lit(b),'boundary on')
    b.parentNode.removeAttribute('data-visual-private')
    check(lit(b)&&!before.includes(secret)&&before===JSON.stringify([view.brief(),cat(),call('inspect',{name:'groupButtons'})]),'local state')
    const baseline=style(b)
    const oldLeave=pulse.leave
    const switchInput=await view.replaceInput({region:'groupButtons',event:'leave',
      prepare:async()=>({version:1,listen:events.leave.listen})})
    check(switchInput.applied&&cat().revision===1&&live===2&&total===3,'indicator input replacement')
    oldLeave()
    check(style(b)===baseline,'retired input')
    pulse.leave();check(!lit(b),'replacement input')
    pulse.enter();check(style(b)===baseline,'paint preserved')
    check((await view.replaceInput({region:'groupButtons',event:'private',
      prepare:async()=>({version:1,listen:events.enter.listen})})).error==='unsupported','unknown input')
    for(const invalid of [{color:'#987123\n'},{from:'input'},{edges:['padding']},{layers:[]},{layers:[{scale:1,css:'x'}]},
      {from:['all','active','denied']},{during:['recent','private',200]},{action:'click'}]){
      check(write(invalid).error&&style(b)===baseline&&cat().revision===1,'failed atomically')
    }
    const replacement=prepare=>view.replaceRenderer({region:'groupButtons',prepare})
    const recipe={version:1,kind:'inset',layers:[{scale:.5,softness:1,opacity:.65},{scale:1}]}
    let resolve,disposed=0
    const slow=()=>replacement(args=>new Promise(done=>{
      check(Object.keys(args).sort().join()==='kind,signal,version','isolated factory')
      args.signal.addEventListener('abort',()=>disposed++,{once:true})
      resolve=done
    }))
    const older=slow()
    const winner=await replacement(async()=>recipe)
    resolve({...recipe,layers:[{scale:.55}]})
    const updated=style(b)
    check((await older).error==='cancelled'&&disposed===1&&winner.applied&&updated!==baseline&&lit(b),'stale renderer')
    check((await replacement(async()=>({...recipe,version:2}))).error==='incompatible','version')
    check((await replacement(async()=>({...recipe,layers:[{scale:4}]}))).error,'invalid program')
    check((await replacement(async()=>{throw Error('private')})).error==='renderer-unavailable','exception')
    check(style(b)===updated&&total===3&&cat().revision===2,'kept working')
    const losing=slow()
    check(call('undo',{base:2}).applied&&style(b)===baseline,'undo on live data')
    check((await losing).error==='cancelled'&&disposed===2,'edit wins')
    resolve(recipe)
    check(call('redo',{base:3}).applied&&style(b)===updated,'redo')
    const warm=call('prepare',{base:4,changes:{groupButtons:{indicator:{edges:['bottom']}}}})
    check(warm.candidate&&style(b)===updated,'inactive preparation')
    check(call('apply',{base:4,candidate:warm.candidate}).applied&&lit(b)&&style(b)!==updated,'prepared paint')
    pulse.leave();check(!lit(b),'until stop')
    const saved=view.snapshot()
    pulse.enter()
    check(write(null).applied&&!lit(b)&&live===0,'clear')
    check(field===document.activeElement&&field.selectionStart===1&&field.selectionEnd===4&&field.value===secret&&!calls,'untouched')
    view.close()
    const restored=openVisualSession({...grant,restoreKeys:Object.keys(saved)})
    check(restored.call(JSON.stringify({op:'present',base:0,changes:saved})).applied&&!lit(b),'restored')
    pulse.enter()
    check(lit(b)&&!lit(a),'saved rule on current data')
    const waiting=restored.replaceRenderer({region:'groupButtons',prepare:()=>new Promise(done=>resolve=done)})
    allowed=false
    resolve(recipe)
    check((await waiting).error&&!lit(b)&&!live,'revoked during preparation')
    check(!root.hasAttribute('data-visual-preview'),'detached')
    root.remove()
  },dir)
  await page.evaluate(()=>{
    const check=(ok,name)=>{if(!ok)throw Error(name)}
    const root=document.createElement('div')
    document.body.append(root)
    const add=(codes,where=root)=>{
      const node=document.createElement('div')
      node.setAttribute('role','group')
      node.innerHTML='<button aria-pressed="true">hidden-name</button><button></button>'
      visualStrips.declare(node,codes)
      where.append(node)
      return node
    }
    const first=add(['red','blue']),second=add(['start','stop'])
    const denied=document.createElement('div')
    denied.setAttribute('data-visual-private','')
    root.append(denied)
    add(['private','state'],denied)
    const strips=visualStrips.session()
    const owner=new AbortController()
    const grant={root,authorized:()=>true,signal:owner.signal,indicatorInputs:{strips}}
    const view=openVisualSession(grant)
    const send=(op,args={})=>view.call(JSON.stringify({op,...args}))
    const changed=el=>getComputedStyle(el.firstChild).borderTopLeftRadius==='21px'
    const cat=send('catalog'),brief=view.brief()
    check(cat.regions.filter(n=>n.startsWith('strip')).length===2,'two safe controls')
    check(brief.stripBButtons.strip.order===2&&!/hidden-name|start-stop|private-state|blue-red/.test(JSON.stringify(brief)),'scoped index')
    const changes={stripBButtons:{radius:21}}
    const staged=send('prepare',{base:cat.revision,changes})
    root.prepend(second)
    check(send('apply',{base:cat.revision,candidate:staged.candidate}).error==='stale','reject reorder')
    const reordered=send('catalog')
    check(view.brief().stripBButtons.strip.order===1,'new order')
    check(send('present',{base:reordered.revision,changes}).applied&&changed(second)&&!changed(first),'intended branch')
    const twin=add(['stop','start'])
    check(!changed(twin)&&!changed(second),'ambiguous identities suppressed')
    twin.remove()
    check(changed(second),'unique again')
    second.setAttribute('inert','')
    check(!changed(second),'revoke presentation')
    second.removeAttribute('inert')
    const saved=strips.save(view.snapshot())
    check(Object.keys(saved)[0]==='@strip/start-stop','local key')
    second.remove()
    const newGroup=add(['cold','warm'])
    check(!changed(newGroup),'replacement isolated')
    view.close()
    const restored=visualStrips.session(saved)
    const re=openVisualSession({...grant,indicatorInputs:{strips:restored},restoreKeys:Object.keys(restored.initial)})
    check(re.call(JSON.stringify({op:'present',base:0,changes:restored.initial})).applied,'dormant restore')
    check(!changed(newGroup)&&!changed(first),'safe replay')
    const fresh=add(['stop','start'])
    check(changed(fresh),'same contract at a new position')
    owner.abort()
    check(!changed(fresh),'strip lifetime')
    for(const bad of ['stripAButtons','@strip/stop-start]button','@strip/','@strip/x-'+'y'.repeat(50)]){
      let rejected=false
      try{visualStrips.session({[bad]:{radius:21}})}catch{rejected=true}
      check(rejected,'bad identity')
    }
    root.remove()
  })
  await page.evaluate(()=>{
    const check=(ok,why)=>{if(!ok)throw Error(why)}
    const root=document.createElement('div')
    document.body.append(root)
    const strips=visualStrips.session()
    const key='in_main_layer_navigation_buttons'
    const inputs={strips}
    const contracts=discoverVisualRegions(root,[key,'in_style_input_buttons','in_main_#secret_buttons'],inputs)
    check(contracts[key]&&!contracts.in_style_input_buttons&&!contracts['in_main_#secret_buttons'],'typed restoration')
    check(!discoverVisualRegions(root,[key])[key],'restore requires grant')
    const signal=new AbortController().signal
    const restored=openVisualSession({root,authorized:()=>true,signal,indicatorInputs:inputs,restoreKeys:[key]})
    const changes={[key]:{radius:23}}
    check(restored.call(JSON.stringify({op:'present',changes,base:0})).applied,'restore before mount')
    const stop=restored.freeze()
    root.innerHTML='<main><div><nav><button>fixture-private</button></nav></div></main>'
    const button=root.querySelector('button')
    const changed=()=>getComputedStyle(button).borderTopLeftRadius==='23px'
    check(changed(),'restored into matching scope')
    const wrapper=root.querySelector('div')
    for(const attr of ['data-private','data-auth','inert','hidden','contenteditable']){
      wrapper.setAttribute(attr,'')
      check(!changed(),'became private '+attr)
      wrapper.removeAttribute(attr)
    }
    const credential=document.createElement('input')
    credential.type='password'
    wrapper.append(credential)
    check(!changed(),'password inserted during use')
    credential.remove()
    check(changed(),'public again')
    wrapper.setAttribute('role','toolbar')
    check(!changed(),'wrapper acquired a semantic role')
    wrapper.removeAttribute('role')
    stop()
    check(!changed(),'release')
    root.innerHTML=['header','nav','aside','section','footer'].map(tag=>'<'+tag+'>'+
      ['toolbar','group','tablist','tabpanel','navigation'].map(role=>
       '<div role="'+role+'"><button></button></div>').join('')+'</'+tag+'>').join('')
    const all=Object.keys(discoverVisualRegions(root,[],inputs))
    check(all.filter(k=>k.startsWith('in_')).length===12,'scope budget')
    check(!Object.keys(discoverVisualRegions(root)).some(k=>k.startsWith('in_')),'private discovery stays opt-in')
    const stored=visualStrips.session({'@strip/a-b':{indicator:{during:['until',['@tap/z-y','browse'],'@tap/a-b']}}})
    check(JSON.stringify(stored.initial.stripAButtons.indicator.during)==='["until",["tapB","browse"],"tapA"]','translate source independently')
    check(JSON.stringify(stored.save(stored.initial)['@strip/a-b'].indicator.during)==='["until",["@tap/z-y","browse"],"@tap/a-b"]','save ordered inputs')
    for(const event of ['tapB','@tap/secret','@tap/a-b]','@tap/#oops']){
      let error
      try{visualStrips.session({groupButtons:{indicator:{during:['recent',event,100]}}})}catch(e){error=e}
      check(!!error,'reject bad event')
    }
    root.remove()
  })
  await page.evaluate(()=>{
    const check=(ok,why)=>{if(!ok)throw Error(why)}
    // Recheck a single requested page without walking the rest of the tree.
    const other=document.createElement('aside')
    document.body.append(other)
    other.innerHTML='<nav>'+Array.from({length:23},(_,i)=>'<button data-visual-key="test'+i+'"></button>').join('')+
      '</nav><footer></footer>'
    const row=other.firstElementChild
    let grant=true
    const open=()=>openVisualSession({root:other,authorized:()=>grant,signal:new AbortController().signal})
    let session=open()
    const call=(op,extra={})=>session.call(JSON.stringify({op,...extra}))
    const branch=call('tree').children[0].name
    const first=call('tree',{name:branch})
    check(first.children.length===16&&first.more===16,'bounded page')
    const last=call('tree',{name:branch,start:first.more})
    const since=last.cursor
    check(last.children.length===7,'remaining page')
    last.children[0].box[0]=-100
    const sample=row.children[0].getBoundingClientRect.bind(row.children[0])
    let wrong=0
    row.children[0].getBoundingClientRect=()=>{wrong++;return sample()}
    check(call('tree',{since}).unchanged&&!wrong,'no rescan, copied values')
    row.children[17].style.transform='translateX(6px)'
    const next=call('tree',{since})
    check(next.diff?.updated?.length===1&&next.diff.updated[0].name==='part_test17'&&!wrong,'one geometry change')
    const repeated=call('tree',{since:next.cursor})
    check(repeated.unchanged&&repeated.cursor===next.cursor,'fixed point')
    const child=row.children[17]
    child.replaceWith(child.cloneNode(true))
    check(call('tree',{since:next.cursor}).error==='tree-expired','same key, different instance')
    const present=()=>call('present',{base:call('catalog').revision,changes:{part_test17:{style:{'letter-spacing':'5px'}}}})
    check(present().error==='stale-node','failed diff must not silently bind a replacement')
    check(call('tree',{name:branch,start:16}).children[1].name==='part_test17'&&present().applied,'explicit rediscovery')
    const stale=call('tree').cursor
    for(let i=0;i<4;i++)call('tree')
    check(call('tree',{since:stale}).error==='tree-expired','bounded history')
    const active=call('tree').cursor
    session.close()
    session=open()
    check(call('tree',{since:active}).error==='tree-expired','another grant cannot replay')
    const fresh=call('tree')
    grant=false
    let result
    try{result=session.readChange(fresh.cursor,fresh.revision)}catch{}
    check(!result,'check authorization again for a local refresh')
    session.close()
    other.remove()
  })
  await page.evaluate(()=>{
    const check=(ok,why)=>{if(!ok)throw Error(why)}
    const root=document.createElement('section')
    document.body.append(root)
    root.innerHTML='<nav><button data-visual-key="example">Private name</button></nav><section data-visual-private><button>record</button></section>'
    const nav=root.firstElementChild,button=nav.firstElementChild
    const raw=()=>getComputedStyle(button).letterSpacing
    const old=raw()
    const open=(saved={})=>openVisualSession({root,restoreKeys:Object.keys(saved),authorized:()=>true,
      signal:new AbortController().signal,indicatorInputs:{states:{wide:'.wider'}}})
    let view=open()
    const call=(op,p={})=>view.call(JSON.stringify({op,...p}))
    const page=call('tree')
    const rootEdit=call('present',{base:page.revision,changes:{[page.self]:{style:{'border-radius':'13px'}}}})
    check(rootEdit.applied&&getComputedStyle(root).borderTopLeftRadius==='13px','whole surface')
    check(call('undo',{base:rootEdit.revision}).applied,'restore surface')
    check(page.children.length===1&&!JSON.stringify(page).includes('Private'),'private branch')
    const parent=page.children[0].name
    const name=call('tree',{name:parent}).children[0].name
    check(name==='part_example','stable identity')
    const style={'letter-spacing':'2px','background-color':'#123456'}
    const propose=(style,op='present')=>call(op,{base:call('catalog').revision,changes:{[name]:{style}}})
    const first=propose(style,'prepare')
    check(first.candidate&&raw()===old&&!button.hasAttribute('data-visual-'+name),'no stage side effect')
    nav.setAttribute('data-visual-lock','')
    check(call('apply',{base:first.revision,candidate:first.candidate}).error==='stale'&&raw()===old,'late lock on ancestor')
    check(propose(style).error==='locked','branch lock')
    nav.removeAttribute('data-visual-lock')
    const accent=()=>getComputedStyle(button).backgroundColor
    const original=accent()
    check(propose(style).applied&&raw()==='2px'&&accent()==='rgb(18, 52, 86)','visual result')
    button.setAttribute('data-visual-lock-style','background-color')
    check(raw()==='2px'&&accent()===original,'selective lock retroactive')
    check(propose({background:'#ffffff'}).error==='locked','shorthand blocked')
    check(propose({'letter-spacing':'3px'}).applied&&raw()==='3px'&&accent()===original,'other field editable')
    button.removeAttribute('data-visual-lock-style')
    const r=call('catalog').revision
    check(call('present',{base:r,changes:{[name]:{when:[{if:'wide',set:{style:{'letter-spacing':'5px'}}},
      {if:'inside',set:{style:{'letter-spacing':'7px'}}}]}}}).applied,'new rule')
    root.classList.add('wider')
    check(raw()==='5px','conditional effect')
    root.classList.remove('wider')
    check(raw()==='3px','conditional reversal')
    button.focus()
    check(raw()==='7px','implicit focus input')
    button.blur()
    check(raw()==='3px','focus exit')
    for(const bad of [{background:'url(//host)'},{'background-image':'image-set(url(x) 1x)'},{position:'fixed'},
      {content:'attr(title)'},{'pointer-events':'auto'}, {color:'var(--secret)'},{color:'red;}body{color:pink'}])
      check(propose(bad).error==='style'&&raw()==='3px','no network, actions or CSS injection')
    const spec=view.snapshot(),release=view.freeze()
    check(raw()==='3px','retained')
    nav.setAttribute('data-visual-lock','')
    check(raw()===old,'lock survives save')
    nav.removeAttribute('data-visual-lock')
    release()
    check(raw()===old&&!button.hasAttribute('data-visual-'+name),'release')
    view=open(spec)
    check(call('present',{base:0,changes:spec}).applied&&raw()==='3px','restore keyed view')
    const other=document.createElement('div')
    root.append(other)
    const handle=call('tree').children.at(-1).name
    const staged={op:'present',base:call('catalog').revision,changes:{[handle]:{style}}}
    view.preflight(JSON.stringify(staged))
    other.replaceWith(document.createElement('div'))
    check(call('present',staged).error==='stale','replacement after preflight')
    check(call('tree',{name:handle}).error==='stale-node','identity revoked')
    check(getComputedStyle(root.lastElementChild).letterSpacing===old,'no positional retarget')
    view.close()
    root.remove()
  })
  assert.deepEqual(errors,[])
  await page.close()
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'})
  try{
    for(const dir of ['rtl','ltr'])await test(browser,dir)
    console.log('PASS · portable paints, late swaps, live input, new semantic screens, privacy, scope, undo, restore, bounded discovery and cleanup in RTL and LTR')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
