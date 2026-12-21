const {test}=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),{join}=require('node:path');
// Use the real source IDs and archive overrides without opening a browser.
const code=['inbox-archive','inbox-sources','superlist-rules']
 .map(name=>readFileSync(join(__dirname,name+'.js'),'utf8')).join('\n');
const create=new Function('window','localStorage','inboxLabel','localRead','btn','chatRows','superLists',
 code+'\nreturn {rules:superListRules,archive:inboxArchive}');
function setup(data=new Map()){
 const window={listeners:[],addEventListener(type,fn){if(type==='storage')this.listeners.push(fn)}},storage={
  getItem:key=>data.get(key)??null,
  setItem:(key,value)=>data.set(key,value),
  removeItem:key=>data.delete(key)
 };
 const read=(key,defaultValue)=>data.has(key)?JSON.parse(data.get(key)):defaultValue;
 const overview={count:0,refresh(){this.count++}};
 return {data,storage,window,overview,...create(window,storage,()=>'',read,()=>({}),{before(){}},overview)}
}
const wa=(jid='contact',archiveOwner='one')=>({wa:true,id:'wa-'+jid,jid,archiveOwner});
const direct=(address='peer')=>({feed:'genie',account:'one',sourceID:'contact',address,
 id:JSON.stringify(['genie','one','contact',address])});
const telegram=(account='two')=>({feed:'telegram',account,sourceID:'thread',id:'telegram-thread'});
const overview=(rules,rows)=>Object.fromEntries(rules.lists(rows).map(({id,items})=>[id,items]));

test('family is the ordered union of explicit labels, persists per account and stores no chat content',()=>{
 const {rules,data}=setup(),a=wa(),b=telegram(),c={id:'demo'};
 for(const row of [a,b,c])for(const field of ['name','posts','preview','draftPreview'])
  Object.defineProperty(row,field,{get(){assert.fail('accessed '+field)}});
 assert.deepEqual(overview(rules,[a,b,c]).family,[]);
 assert.ok(rules.assign(new Map([[a,['senior']],[b,['kids','senior','beta']],[c,['kids']]])));
 const after=setup(data).rules;
 const lists=overview(after,[b,c,a,telegram('other'),wa('contact','other')]);
 assert.deepEqual(lists.family,[b,c,a]);assert.equal(lists.family[0],b);
 assert.deepEqual(lists.kids,[b,c]);assert.deepEqual(lists.senior,[b,a]);
 assert.deepEqual(lists.beta,[b]);
 const labels=after.roles(a);labels.push('beta');
 assert.deepEqual(after.roles(a),['senior']);
 assert.ok(after.assign(new Map([[a,[]],[b,[]],[c,[]]])));
 assert.equal(data.size,0)
});

test('unifying, filtering and splitting do not copy old labels to hidden or newly linked routes',()=>{
 const {rules,data}=setup(),a=wa(),b=telegram(),d=direct();
 const unified={...a,root:a,archiveMembers:[a,b],mainMembers:[a,b,d]};
 const directOnly={...a,root:a,archiveMembers:[a],mainMembers:[d]};
 assert.ok(rules.assign(new Map([[a,['kids']],[b,['senior']]])));
 assert.deepEqual(rules.roles(directOnly),[]);
 assert.deepEqual(rules.roles(unified),['kids','senior']);
 assert.deepEqual(overview(rules,[unified]).family,[unified]);
 assert.ok(rules.assign(new Map([[unified,['kids','beta']]])));
 const after=setup(data).rules;
 assert.deepEqual(after.roles(a),['kids','beta']);
 assert.deepEqual(after.roles(b),['beta']);
 assert.deepEqual(after.roles(directOnly),['beta']);
 assert.deepEqual(after.roles(direct('different')),[]);
 assert.ok(after.assign(new Map([[directOnly,[]]])));
 assert.deepEqual(after.roles(a),['kids','beta'])
});

test('automatic beta membership requires a matching live pairing and exact Lab account',()=>{
 const {rules,window,data}=setup(),a=wa(),d=direct(),b=telegram();
 let link={account:'one',address:'peer'},enabled=true;
 window.genieProviders={genie:{lookup:jid=>jid===a.jid?link:null}};
 window.genieLab={isTester:(account,peer)=>enabled&&account==='one'&&peer==='peer'};
 assert.deepEqual(rules.autoRoles(a),['beta']);assert.deepEqual(rules.roles(a),[]);
 assert.deepEqual(rules.autoRoles(d),['beta']);
 for(const t of [wa('other'),wa('contact','other'),b,direct('other'),{...a,group:true}])
  assert.deepEqual(rules.autoRoles(t),[]);
 assert.equal(data.size,0);
 assert.ok(rules.assign(new Map([[a,['beta']],[b,['beta']]])));
 assert.deepEqual(overview(rules,[a,b]).beta,[a,b]);
 enabled=false;assert.deepEqual(rules.autoRoles(a),[]);
 enabled=true;link=null;
 assert.deepEqual(rules.autoRoles(a),[]);assert.deepEqual(rules.autoRoles(d),[]);
 assert.deepEqual(overview(rules,[a,b,d]).beta,[a,b])
});

test('groups, channels, agents, favorites, unread and the archive use current metadata',()=>{
 const {rules,archive}=setup();
 const a={...wa('team@g.us'),unread:1},b={...telegram(),group:true,fav:true};
 const channel={...b,id:'channel',sourceID:'stream',broadcast:true,unread:2,fav:false};
 const agent={agent:true,id:'agent',fav:true},archived={...wa('archived'),archived:true,fav:true};
 const group={feed:'instagram',sourceID:'team',account:'team-owner',group:true};
 const rows=[a,b,channel,agent,archived,group];
 const lists=overview(rules,rows);
 assert.deepEqual(lists.groups,[a,b,group]);
 assert.deepEqual(lists['groups:whatsapp'],[a]);
 assert.deepEqual(lists['groups:telegram'],[b]);
 assert.deepEqual(lists['groups:instagram'],[group]);
 assert.ok(!lists['groups:messenger']);
 assert.deepEqual(lists.channels,[channel]);assert.deepEqual(lists.agents,[agent]);
 assert.deepEqual(lists.unread,[a,channel]);assert.deepEqual(lists.favorites,[b,agent]);
 assert.ok(archive.write([archive.snapshot(archived)],false));
 assert.ok(archive.write([archive.snapshot(a)],true));
 b.fav=false;channel.unread=0;
 const updated=overview(rules,rows);
 assert.deepEqual(updated.favorites,[agent,archived]);
 assert.deepEqual(updated.unread,[]);assert.ok(!updated['groups:whatsapp'])
});

test('paired agents and provider rooms keep distinct labels and the active overview follows storage changes',()=>{
 const {rules,data,window,overview}=setup(),writer=setup(data).rules;
 const peer={peer:true,agent:true,key:'agent-key',id:'agent'};
 const room={...peer,providerRoom:'chat',archiveOwner:'owner'};
 const device={...peer,providerRoom:'phone:chat',archiveOwner:'device'};
 assert.ok(writer.assign(new Map([[peer,['kids']],[room,['senior']],[device,['beta']]])));
 assert.deepEqual(rules.roles(peer),[]);
 for(const fn of window.listeners)fn({key:[...data.keys()][0]});
 assert.equal(overview.count,1);
 assert.deepEqual(rules.roles(peer),['kids']);
 assert.deepEqual(rules.roles({...peer,key:'other-key'}),[]);
 assert.deepEqual(rules.roles(room),['senior']);
 assert.deepEqual(rules.roles({...room,archiveOwner:'other'}),[]);
 assert.deepEqual(rules.roles(device),['beta']);
 assert.equal(rules.canAssign({...room,archiveOwner:null}),false)
});

test('service, account, thread and grant boundaries survive reloading without carrying display names',()=>{
 const {rules,data}=setup(),sms={feed:'sms',sourceID:'thread'};
 const gmail={feed:'gmail',sourceID:'grant-thread'};
 const meta={feed:'messenger',account:'first',sourceID:'thread',name:'private-display-name'};
 assert.ok(rules.assign(new Map([[sms,['kids']],[gmail,['senior']],[meta,['beta']]])));
 assert.ok(![...data.values()].join('').includes(meta.name));
 const after=setup(data).rules;
 assert.deepEqual(after.roles({...meta,name:'changed'}),['beta']);
 for(const t of [{...sms,sourceID:'other'},{...gmail,sourceID:'replacement-grant-thread'},
   {...meta,feed:'instagram'},{...meta,account:'second'},{...meta,sourceID:'other'}])
  assert.deepEqual(after.roles(t),[]);
 assert.deepEqual(overview(after,[meta]).family,[]);
 assert.deepEqual(overview(after,[sms,gmail]).family,[sms,gmail])
});

test('assignment excludes groups and unscoped chats, and failures leave the whole batch untouched',()=>{
 const {rules,data,storage}=setup(),a=wa(),b=telegram();
 for(const t of [{id:'person'},a,b,direct(),{feed:'sms',sourceID:'device-thread'},{feed:'gmail',sourceID:'grant-thread'}])
  assert.ok(rules.canAssign(t));
 for(const t of [wa('contact',''),telegram(''),{...a,group:true},{...b,broadcast:true},
   {id:'agent',agent:true},{id:'peer',peer:true},{id:'lab',lab:true},{},null])
  assert.equal(rules.canAssign(t),false);
 assert.ok(rules.assign(new Map([[a,['kids']]])));
 const changed=new Map([[a,[]],[b,['beta']]]);
 assert.equal(rules.assign(new Map([[a,[]],[b,['unknown']]])),false);
 assert.deepEqual(rules.roles(a),['kids']);
 storage.setItem=()=>{throw new Error('full')};
 assert.equal(rules.assign(changed),false);
 assert.deepEqual(rules.roles(a),['kids']);assert.deepEqual(rules.roles(b),[]);
 const [key]=data.keys();data.set(key,'invalid');
 const recovered=setup(data).rules;
 assert.deepEqual(recovered.roles(a),[]);
 assert.ok(recovered.assign(changed));assert.deepEqual(recovered.roles(b),['beta'])
});
