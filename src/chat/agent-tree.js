// Session metadata stays in memory. A child is never a messaging destination,
// inbox selection, unread item or independently draggable conversation.
function createAgentTrees(t){
 const views=new WeakMap(),unavailable=new WeakSet(),limit=1024;
 const labels={
  running:['בעבודה','Working'],idle:['בהמתנה','Idle'],unloaded:['לא פעיל','Inactive'],
  approval:['דרוש אישור','Needs approval'],input:['דרוש מענה','Needs input'],
  error:['שגיאה','Error'],unknown:['לא ידוע','Unknown'],offline:['לא מחובר','Offline']
 };
 function parse(items){
  if(!Array.isArray(items)||items.length>limit)return;
  const root={id:'',depth:0,children:[]},byID=new Map([['',root]]);
  const clean=s=>typeof s==='string'?s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,64):'';
  for(const item of items){
   if(!item||typeof item.id!=='string'||!/^[\da-f]{32}$/.test(item.id)||byID.has(item.id)||
      typeof item.archived!=='boolean'||typeof item.state!=='string'||!Object.hasOwn(labels,item.state))return;
   const row={id:item.id,parent:item.parent,archived:item.archived,state:item.state,children:[],
    name:clean(item.name),role:clean(item.role)};
   byID.set(row.id,row)
  }
  for(const item of items){
   const parent=byID.get(item.parent);
   if(!parent)return;
   parent.children.push(byID.get(item.id))
  }
  const seen=[root];
  for(const row of seen)for(const child of row.children){
   child.depth=row.depth+1+Number(child.archived);
   if(child.depth>64)return;
   seen.push(child)
  }
  if(seen.length===byID.size)return {root,byID}
 }
 function makeView(){
  const el=node('section','gcTree');
  return {el,buttons:new Map(),folded:new Set(),archives:new Set(),detail:new Set(),expanded:new Set()}
 }
 function draw(v){
  const {el,index,buttons}=v,keep=new Set();
  const title=t('סוכני משנה','Subagents');
  const pending=t('מצב לא זמין','Status unavailable');
  el.setAttribute('aria-label',title+' · '+v.owner);
  let cursor=el.firstElementChild;
  function line(key,depth,kind,name,state,label,open,click,detail){
   let b=buttons.get(key);
   if(b&&!b.classList.contains(kind)){if(cursor===b)cursor=b.nextElementSibling;b.remove();b=null}
   if(!b){
    b=btn('','gcBranch '+kind);
    b.append(iconEl(kind==='gcArchive'?'archive':'agents','gcGlyph'),node('bdi'),node('span','gcStateTag'),iconEl('next','gcArrow'));
    if(kind==='gcRoot')b.querySelector('.gcStateTag').setAttribute('aria-live','polite');
    buttons.set(key,b)
   }
   keep.add(key);
   if(b!==cursor)el.insertBefore(b,cursor);
   cursor=b.nextElementSibling;
   const signature=[stage.dir,depth,name,state,label,open,detail].join('\u0000');
   b.onclick=click;
   if(signature===b.signature)return;
   b.signature=signature;b.dataset.state=state;
   b.style.setProperty('--branch-indent',Math.min(depth,4)*13+'px');
   const [,copy,tag,arrow]=b.children;
   copy.textContent=name;
   if(tag.textContent!==label)tag.textContent=label;
   tag.hidden=!label;
   if(detail)copy.append(node('small','',detail));
   b.setAttribute('aria-expanded',String(open));arrow.hidden=kind==='gcLeaf';
   if(kind==='gcLeaf')b.classList.toggle('gcDetail',open)
  }
  const flip=(set,id)=>()=>{
   if(set.has(id))set.delete(id);else set.add(id);
   draw(v)
  };
  function children(parent){
   const archived=parent.children.filter(c=>c.archived);
   if(archived.length){
    const open=v.archives.has(parent.id);
    line('a'+parent.id,parent.depth+1,'gcArchive',t('בארכיון','Archived'),'archived',String(archived.length),open,flip(v.archives,parent.id));
    if(open){
     for(const c of archived.slice(0,v.expanded.has('a'+parent.id)?archived.length:6))render(c);
     if(archived.length>6)more(parent.id,parent.depth+2,archived.length-6,true)
    }
   }
   const live=parent.children.filter(c=>!c.archived);
   const count=v.expanded.has(parent.id)?live.length:6;
   for(const c of live.slice(0,count))render(c);
   if(live.length>6)more(parent.id,parent.depth+1,live.length-6,false)
  }
  function more(parent,depth,n,archived){
   const key=archived?'a'+parent:parent,open=v.expanded.has(key);
   line('m'+key,depth,'gcMore',open?t('פחות','Show fewer'):t('עוד '+n,'Show '+n+' more'),
    'more','',open,flip(v.expanded,key))
  }
  function render(item){
   const branch=item.children.length>0;
   const state=v.live?item.state:'offline';
   const open=branch?!v.folded.has(item.id):v.detail.has(item.id);
   const name=item.name||item.role||t('סוכן משנה','Subagent');
   const detail=branch?'':open&&(item.role&&item.role!==name?item.role:t('שייך ל־','Under ')+(index.byID.get(item.parent)?.name||v.owner));
   line('c'+item.id,item.depth,branch?'gcParent':'gcLeaf',name,state,t(...labels[state]),open,flip(branch?v.folded:v.detail,item.id),detail);
   if(branch&&open)children(item)
  }
  const total=index.byID.size-1,working=[...index.byID.values()].filter(x=>x.state==='running'&&!x.archived).length;
  const state=!v.live?'offline':working?'running':'idle';
  const summary=v.live?(working?t(working+' בעבודה',working+' working'):String(total)):pending;
  line('root',0,'gcRoot',title+(working&&v.live?' · '+total:''),state,summary,!v.folded.has(''),flip(v.folded,''));
  if(!v.folded.has(''))children(index.root);
  for(const [key,b] of buttons)if(!keep.has(key)){b.remove();buttons.delete(key)}
 }
 function paint(v,p){
  v.owner=p.name;v.dir=stage.dir;draw(v)
 }
 function update(p,packet){
  if(p?.scope!=='agent')return;
  const index=packet?.available===true&&parse(packet.items);
  if(packet&&(!index||packet.available!==true))unavailable.add(p);else unavailable.delete(p);
  let v=views.get(p);
  if(!index&&!v)return;
  if(!v){v=makeView();views.set(p,v)}
  v.live=!!index;
  if(index){
   v.index=index;
   for(const set of [v.folded,v.archives,v.detail,v.expanded])for(const id of set){
    const key=id.length===1||id.length===33?id.slice(1):id;
    if(!index.byID.has(key))set.delete(id)
   }
  }
  if(v.frame)return;
  v.frame=requestAnimationFrame(()=>{
   v.frame=0;
   if(views.get(p)!==v)return;
   const rows=[...chatRows.children];
   const parent=rows.find(b=>b.chatPerson?.peer&&b.chatPerson.key===p.key&&!b.dataset.stack);
   const restore=parent&&parent.offsetTop+(v.el.offsetHeight||0)<box.scrollTop?inboxAnchor(rows):null;
   if(!parent||mode==='new'||v.index.byID.size===1)v.el.remove();
   else{
    paint(v,p);
    if(parent.nextElementSibling!==v.el)parent.after(v.el)
   }
   restore?.()
  })
 }
 function attach(rows,peers){
  for(let i=rows.length-1;i>=0;i--){
   const b=rows[i],ref=b.chatPerson;
   if(!ref?.peer||ref.providerRoom||b.dataset.stack)continue;
   const p=peers.get(ref.key),v=views.get(p);
   if(!v||v.index.byID.size===1)continue;
   if(v.dir!==stage.dir||v.owner!==p.name)paint(v,p);
   rows.splice(i+1,0,v.el)
  }
 }
 function remove(p){
  const v=views.get(p);
  if(v){cancelAnimationFrame(v.frame);v.el.remove();views.delete(p)}
 }
 function status(p){
  const v=views.get(p);
  return unavailable.has(p)?t('מידע לא זמין','Status unavailable'):v?.live?
   (v.index.byID.size>1?t('סנכרון פעיל','Live'):t('אין עדיין','None yet')):t('מתבצע סנכרון','Syncing')
 }
 return {update,attach,remove,status}
}
