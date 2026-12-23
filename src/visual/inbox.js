// Host-owned surface bindings. Unknown surfaces stay on their signed renderer.
// Match only ordinary inbox entries. Keep the release banner outside custom ordering.
// Delegate at the stable host boundary so replacing a list never leaves a
// listener on the old node. No text, scroll position or raw event escapes.
function scrollSource(id,selector) {return visualEventSource(id,'scroll',selector)}
function visualEventSource(id,type,selector) {
  return {id,listen(root,pulse,signal) {
    root.addEventListener(type,event=>{
      if(!event.target.matches?.(selector))return
      if(type==='scroll'&&typeof visualReflows!=='undefined'&&visualReflows.has(event.target)){
        const at=visualReflows.get(event.target)
        visualReflows.delete(event.target)
        if(at===event.target.scrollTop)return
      }
      pulse()
    },{capture:true,passive:true,signal})
  }}
}
const inboxEvents=Object.freeze({
  listScroll:scrollSource('list','#contacts'),
  sourceScroll:scrollSource('sources','.sourceRail'),
  searchFocus:visualEventSource('search','focusin','#searchBox'),
  searchBlur:visualEventSource('blur','focusout','#searchBox')
})
const inboxVisualRegions = {
  shelf: {
    role:'inbox navigation', needsGrid:true, selector:'.sourceShelf:has(> #sourceStrip:not([hidden])):not(:has(#releaseBanner:not([hidden])))',
    axis:'rows', slots:{sources:{selector:'#sourceStrip'}, search:{selector:'.releaseTop .lookup'}},
    observeStyle:true,parameters:{spacing:['row-gap',0,10]}
  },
  sources: {
    parent:'shelf', role:'source navigation', selector:'#sourceStrip:not([hidden])', axis:'columns',
    slots:{main:{selector:'button[data-inbox-source="main"]',track:'minmax(42px,auto)'},
      rail:{selector:'.sourceRail',track:'minmax(0,1fr)'}, grid:{selector:'#sourceGridKey',track:'42px'}},
    observeStyle:true,parameters:{spacing:['column-gap',0,12]}
  },
  search: {
    parent:'shelf', role:'search input container',textTarget:'.lookup > input#searchBox[type=search]', selector:'.lookup:has(> #searchBox)',
    events:inboxEvents,
    observeStyle:true,parameters:{radius:['border-radius',0,24]}, decoration:6
  },
  rows: {
    role:'conversation summary', selector:'#chatRows > button.contact:has(> .face):has(> .about):not(:has(> :nth-child(3)))',
    axis:'columns', slots:{avatar:{selector:'.face'},content:{selector:'.about',track:'minmax(0,1fr)'}},
    parameters:{spacing:['column-gap',3,22], inset:['padding-inline',8,24]}, divider:true
  }
}

// The same paint program can follow different host-projected records.
// Each new or recycled row is matched locally. No values enter the index.
inboxVisualRegions.marks = {
  parent:'rows', role:'row edge drawing', selector:inboxVisualRegions.rows.selector+'[data-markable]',
  decoration:6, edge:'start', events:inboxEvents, signals:Object.freeze({
    unread:'.unseen', pinned:'[data-pinned]', muted:'[data-muted]', draft:'[data-draft]'
  })
}

// No live values cross the bridge. A state contract belongs to one surface.
// Keep :has() selectors shallow. The host controls all IDs and attributes.
const inboxVisualStates = Object.freeze({
  searchFocus:':has(#searchBox:focus)',
  selectorOpen:':has(#chatKinds[aria-expanded="true"])',
  landscape:':is(#stage.landscape *)',
  rtl:':is(#stage[dir="rtl"] *)'
})
for (const region of Object.values(inboxVisualRegions)) if (!region.signals) region.states = inboxVisualStates
