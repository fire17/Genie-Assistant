// Artifact contract. These checks do not run a device or contact any peers.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.join(__dirname,'../../..');
test('signed-page input carries the complete Beta route, absent from public demo',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-beta-'));
 try{
  const out=path.join(temp,'index.html');
  require('node:child_process').execFileSync(process.execPath,['android/pack.cjs',out],{cwd:root});
  const html=fs.readFileSync(out,'utf8');
  assert.match(html,/const pageTitles=\{[^}]*beta:'בטא'/);
  for(const key of ['createBetaHub','betaTransport','betaProgram','betaReviewTools','betaPlayground','genieProfileAccess','geniePracticeScreen','genieProfileWorkspace'])assert.equal(html.split('function '+key+'(').length,2,key);
  for(const hook of ["entry.dataset.dock='beta'",'window.genieBeta=createBetaHub()','window.genieBeta.open()',
   'window.genieBeta?.render()','window.genieBeta?.account(queue.data.id)','window.genieBeta?.validEnvelope(text)',
   'window.genieBeta?.refresh()','betaAccount:()=>queue.data.id','calls.before(entry)','window.genieBeta.profiles()','sim.change(fn)','simulationStrip(list)','window.genieBeta?.onDock(next,home)','window.genieBeta?.updateDevelopment()','window.GenieHost?.developmentUpdates?.()','sim.perform(sim.id,op,values)','practiceEntry()','window.genieBeta?.leave()','repeat(5,minmax(0,1fr))']){
   assert(html.includes(hook),hook)
  }
  assert(!html.includes('tabs.append(entry)'));
  assert(!fs.readFileSync(path.join(root,'docs/demo/index.html'),'utf8').includes('function createBetaHub('))
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})
