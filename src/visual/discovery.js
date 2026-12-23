// This runs only inside a host-granted UI root. A region is a family of
// presentation primitives, never a record or an instance in a list. Untrusted
// renderers and non-semantic credential/editor panels must mark their boundary
// data-visual-private. The host alone chooses the root and owns those markers.
const discoverVisualRegions = (() => {
  // Native semantics and their ARIA equivalents share one presentation type.
  // Never derive a name, selector or capability from application data.
  const kinds = {
    banner: 'header:not([role]),[role="banner"]',
    navigation: 'nav:not([role]),[role="navigation"]',
    toolbar: '[role="toolbar"]',
    tabs: '[role="tablist"]',
    panel: '[role="tabpanel"]',
    group: '[role="group"]',
    region: 'section:not([role]),[role="region"]',
    sidebar: 'aside:not([role]),[role="complementary"]',
    main: 'main:not([role]),[role="main"]',
    footer: 'footer:not([role]),[role="contentinfo"]'
  }
  const families = Object.entries(kinds).map(([name,parts]) => [name,':is('+parts+')'])
  const landmark = Object.values(kinds).join(',')
  const controls = ':is(button:not([role]),[role="button"],[role="tab"])'
  const protectedRoles = [
    'alert','alertdialog','dialog','form','textbox','searchbox','combobox',
    'log','feed','article','list','listitem','listbox','option','grid','gridcell',
    'row','tree','treegrid','treeitem','table','menu','menuitem','status'
  ].map(role => '[role~="'+role+'"]').join(',')
  const blocked = ':is('+[
    '[hidden]','[inert]','[aria-hidden="true"]','[aria-modal="true"]','[contenteditable]',
    '[data-visual-private]','[data-private]','[data-auth]','[data-app-protected]','[data-visual-editor]',
    'dialog','form','fieldset','input','textarea','select','output','label',
    'article','ul','ol','li','table','iframe','object','embed','svg','canvas',
    'video','audio','template','script','style','[popover]',protectedRoles,
    ':has(> :is(input[type="password"],input[autocomplete~="one-time-code"],input[autocomplete~="current-password"],input[autocomplete~="new-password"]))'
  ].join(',')+')'
  const leaves = ':is(a,button,[role="button"],[role="tab"])'
  // Recheck boundaries in the installed sheet too. A node can move or become
  // private after discovery, including after a local design has been saved.
  const safe = ':not(:where('+blocked+','+blocked+' *,'+leaves+' *))'
  const radius = Object.freeze(['border-radius',0,24])
  const spacing = Object.freeze(['column-gap',0,8])
  // This fixed vocabulary describes semantic controls as a class. It
  // neither samples the current state nor derives names from instance data.
  const signals=Object.freeze({
    active:':is([aria-pressed="true"],[aria-selected="true"],[aria-current]:not([aria-current="false"],[aria-current=""]))',
    expanded:'[aria-expanded="true"]',
    disabled:':is(:disabled,[aria-disabled="true"])',
    held:':active'
  })
  function port(role,selector,group,indicator) {
    return {role, selector:selector+safe, privateGeometry:true,...(indicator?{indicator}:{}),
      parameters:group ? {radius,spacing} : {radius}}
  }
  return function discoverVisualRegions(root,restoreKeys=[],inputs=null) {
    const indicator=inputs?{signals,events:inputs.events,states:inputs.states}:null
    const regions = {}
    if (!root?.isConnected || !root.matches) return regions
    const found = new Set(), buttons = new Set(), strips=[]
    // Only a semantic path, rooted at this grant, can be a qualified
    // family. Generic layout wrappers may be traversed but never addressed.
    // Only this compiler emits CSS, including when restoring a local design.
    const nested=new Map()
    function qualify(path){
      if(!inputs?.strips||path.length<2||path.length>7||
         path.filter(k=>k!=='layer').length<2)return
      const key='in_'+path.join('_')+'_buttons'
      if(nested.has(key)||nested.size>=12)return
      const steps=[]
      for(const type of path){
        if(type==='layer')steps.push(':not(:is('+landmark+'))')
        else{
          const role=families.find(([name])=>type===name)
          if(!role)return
          steps.push(role[1])
        }
      }
      if(!inputs.strips.admitPath(key))return
      const ancestry=path.filter(k=>k!=='layer')
      nested.set(key,{...port('nested buttons','> '+steps.join(' > ')+' > '+controls,false,indicator),
        within:ancestry,parent:ancestry.at(-1)})
      for(const type of ancestry)found.add(type)
    }
    // Only the local restore path may supply dormant keys. An arbitrary saved
    // name cannot mint a new selector, role or permission.
    if (Array.isArray(restoreKeys)) {
      const saved = new Set(restoreKeys.slice(0,32))
      if(inputs?.strips)for(const name of saved){
        if(typeof name==='string'&&name.length<=96&&name.startsWith('in_')&&name.endsWith('_buttons'))
          qualify(name.slice(3,-8).split('_'))
      }
      if (saved.has('rootButtons')) buttons.add('root')
      for (const [name] of families) {
        if (saved.has(name+'Buttons')) buttons.add(name)
        if (saved.has(name)||buttons.has(name)) found.add(name)
      }
    }
    // Inspect structural primitives only. Limit depth, fanout and total work
    // independently. No global walk, observers, node annotations or layout.
    const queue = root.closest(blocked+','+leaves) ? [] : [[root,0,null,[]]]
    let remaining = 160
    for (let i=0;i<queue.length && remaining>0;i++) {
      const [parent,depth,kind,path] = queue[i]
      let width = 0
      for (let child=parent.firstElementChild;child && width<20 && remaining>0;child=child.nextElementSibling) {
        width++;remaining--
        if (child.matches(blocked)) continue
        if (child.matches(controls)) {
          if(inputs?.strips)qualify(path)
          if (kind) buttons.add(kind)
          else if (parent===root) buttons.add('root')
          continue
        }
        if (child.matches(leaves)) continue
        const name = child.matches(landmark) && families.find(([,selector])=>child.matches(selector))?.[0]
        if (name) found.add(name)
        if (inputs?.strips && name==='group' && parent===root) {
          const key=inputs.strips.identity(child)
          if(key)strips.push(key)
        }
        if (depth<7 && child.firstElementChild) queue.push([child,depth+1,name,inputs?.strips?[...path,name||'layer']:path])
      }
    }
    // Canonical order and names are invariant under localization, reordering,
    // repeated instances and remounts. Selectors never cross the grant root.
    if (buttons.has('root')) regions.rootButtons=port('buttons','> '+controls,false,indicator)
    for (const [name,selector] of families) {
      if (!found.has(name)) continue
      regions[name]=port(name,selector,true)
      if (buttons.has(name)) regions[name+'Buttons']={
        ...port(name+'Buttons',selector+' > '+controls,false,indicator),parent:name
      }
    }
    if(inputs?.strips){
      Object.assign(regions,Object.fromEntries(nested),inputs.strips.project(strips,target=>
        port('control strip',target+' > '+controls,false,indicator),indicator,controls,safe))
    }
    return regions
  }
})()
