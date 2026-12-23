import {test} from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../docs/iphone/codex/session.mjs'
import {network, allowed, mount, endpoint} from '../docs/iphone/codex/runtime.mjs'

test('lock network to provider TLS, supply another backend without changing policy',()=>{
  assert(allowed({transport:'tcp',port:443,name:'auth.openai.com'}))
  for(const name of ['sub.auth.openai.com','auth.openai.com.example.org','127.0.0.1','chatgpt.com.',''])
    assert(!allowed({transport:'tcp',port:443,name}))
  for(const raw of ['ws://relay.invalid/','wss://me@relay.invalid/','wss://relay.invalid/?a=b','https://relay.invalid/'])
    assert.throws(()=>endpoint(raw,'wss'))
  const sdk={policyBackend:(inner,fn,opts)=>({inner,fn,opts})}
  const route={kind:'other',server:'wss://relay.invalid/'}
  assert.throws(()=>network(sdk,route))
  const actual=network(sdk,route,{other:url=>({url})})
  assert.equal(actual.fn,allowed);assert(actual.opts.connectByName)
  assert.equal(actual.inner.url,route.server)
})
test('mount only one immutable program and read across verified block boundaries',async()=>{
  let tree
  await mount({mount:(path,files,opts)=>{assert(opts.readOnly);tree=files}},async key=>new Uint8Array(4194304).fill(Number(key.split('-')[1])))
  assert.throws(()=>tree.open('/other'))
  const file=tree.open('/codex')
  assert.deepEqual([...await file.read(4194303,3)],[0,1,1])
  assert.equal((await file.read(236127808,8)).length,0)
})
function fixture({invalid=false,unsafe=false}={}){
 const events=[],sent=[]
 let output,signed=false
 const send=obj=>output.enqueue(new TextEncoder().encode(JSON.stringify(obj)+'\n'))
 const server={
  stdout:new ReadableStream({start(controller){output=controller}}),
  stdin:new WritableStream({write(line){
   const {id,method,params,error}=JSON.parse(line)
   sent.push({method,params,error})
   const answer=result=>send({id,result})
   if(method==='initialize')answer({userAgent:'codex'})
   if(method==='model/list')answer({data:[{}]})
   if(method==='account/read')answer({account:signed?{type:'chatgpt'}:null})
   if(method==='account/login/start'){
    signed=true
    send({method:'account/login/completed',params:{loginId:'previous',success:false}})
    send({method:'account/login/completed',params:{loginId:'current',success:true}})
    answer({type:'chatgptDeviceCode',verificationUrl:invalid?'https://test.invalid':'https://auth.openai.com/codex/device',userCode:'TEST-ONLY',loginId:'current'})
   }
   if(method==='thread/start'){
    assert.equal(params.ephemeral,true)
    answer({thread:{id:'thread'},sandbox:{type:'readOnly',networkAccess:unsafe},approvalPolicy:'never',modelProvider:'openai'})
   }
   if(method==='turn/start'){
    const partial=(threadId,delta)=>send({method:'item/agentMessage/delta',params:{threadId,turnId:'turn',delta}})
    partial('other','ignore');partial('thread','שלום')
    send({id:42,method:'item/commandExecution/requestApproval',params:{}})
    answer({turn:{id:'turn'}})
    send({method:'turn/completed',params:{threadId:'thread',turn:{id:'turn',status:'completed'}}})
   }
  }})
 }
 return {client:session(server,(...e)=>events.push(e)),sent,events}
}
test('no implicit login, early notifications, thread isolation, reject tools and stream Hebrew',async()=>{
 const {client,sent,events}=fixture()
 assert.equal(await client.start(),1)
 assert(!sent.find(r=>r.method==='account/login/start'))
 await client.login()
 assert.equal(await client.turn('test'),'שלום')
 assert.deepEqual(events,[['code','TEST-ONLY'],['delta','שלום']])
 assert(sent.some(r=>r.error?.code===-32601))
})
test('reject unexpected verification links and unsafe thread settings before a prompt',async()=>{
 const a=fixture({invalid:true})
 await assert.rejects(a.client.login())
 assert.deepEqual(a.events,[])
 const b=fixture({unsafe:true})
 await assert.rejects(b.client.turn('test'))
 assert(!b.sent.find(r=>r.method==='turn/start'))
})
