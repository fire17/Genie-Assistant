const test=require('node:test'),assert=require('node:assert/strict');
const history=require('../src/chat/release-history.cjs');
const note=version=>({version,title:{en:'Changes',he:'שינויים'},changes:{en:['Offline'],he:['ללא רשת']}});

test('old releases are unchanged and a designation applies to exactly one version',()=>{
 const source=[note(5),{...note(3),stage:'development'},note(2)];
 const result=history(source,{3:{stage:'qa'}});
 assert.deepEqual(result,[note(5),{...note(3),stage:'qa'},note(2)]);
 assert.equal(source[1].stage,'development');
 assert.throws(()=>history(source,{4:{stage:'stable'}}),/matching version/);
 assert.throws(()=>history(source,{'03':{stage:'beta-ready'}}),/matching version/);
 assert.throws(()=>history([note(2),note(2)]),/distinct/);
 assert.throws(()=>history([{...note(2),changes:{en:['OK']}}]),/Missing release notes/)
});

test('only explicit stages are valid and a later review drops the previous cohort',()=>{
 for(const stage of ['development','qa','beta-ready','stable','experiment']){
  const entry={...note(1),stage};
  assert.deepEqual(history([entry]),[entry]);
  assert.deepEqual(history([note(1)],{1:{stage}}),[entry])
 }
 const experiment={...note(1),stage:'experiment',cohort:'B2'};
 assert.deepEqual(history([experiment]),[experiment]);
 assert.deepEqual(history([experiment],{1:{stage:'stable'}}),[{...note(1),stage:'stable'}]);
 for(const data of [{stage:'beta'},{stage:'constructor'},{stage:null},{cohort:'A'},{stage:'stable',cohort:'B'},
   ...['','a','Team','A000','123456','B\n','<b>','a@b',17,null].map(cohort=>({stage:'experiment',cohort}))]){
  assert.throws(()=>history([{...note(1),...data}]));
  assert.throws(()=>history([note(1)],{1:data}))
 }
 assert.throws(()=>history([note(1)],{1:{stage:'qa',owner:'private'}}),/Invalid designation/)
});

test('shared page embeds the validated Android history and web has its own history',()=>{
 const bundled=require('../src/chat/build.cjs')().match(/^const releaseNotes=(.*);$/m);
 assert.deepEqual(JSON.parse(bundled[1]),history(require('../src/chat/releases.json'),require('../src/chat/release-designations.json')));
 const web=require('../src/iphone/releases.json');
 assert.deepEqual(history(web),web)
});
