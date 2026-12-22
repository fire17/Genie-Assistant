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
  const source=['session','discovery'].map(name=>readFileSync(join(__dirname,name+'.js'),'utf8')).join('\n')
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
  assert.deepEqual(errors,[])
  await page.close()
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'})
  try{
    for(const dir of ['rtl','ltr'])await test(browser,dir)
    console.log('PASS · new semantic screens, privacy, scope, undo, restore, bounded discovery and cleanup in RTL and LTR')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
