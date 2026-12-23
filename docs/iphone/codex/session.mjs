// Account and thread data live only inside this worker and its short-lived guest.
export function session(server, notify) {
  const input=server.stdin.getWriter()
  const output=server.stdout.pipeThrough(new TextDecoderStream()).getReader()
  const send=data=>input.write(JSON.stringify(data)+'\n')
  let next=0, thread='', closed=false
  const pending=new Map(),events=[]
  function request(method,params){
    const id=++next
    return new Promise((resolve,reject)=>{
      if(closed)return reject(Error('closed'))
      pending.set(id,{resolve,reject})
      send({method,id,params}).catch(reject)
    })
  }
  let wake
  async function receive(){
    while(!events.length&&!closed)await new Promise(resolve=>{wake=resolve})
    if(!events.length)throw Error('closed')
    return events.shift()
  }
  async function pump(){
    let tail=''
    for(;;){
      const {value,done}=await output.read()
      if(done)throw Error('closed')
      tail+=value
      if(tail.length>1024*1024)throw Error('size')
      const lines=tail.split('\n');tail=lines.pop()
      for(const line of lines){
        if(!line.trim())continue
        const msg=JSON.parse(line)
        if(msg.id!=null){
          if(msg.method){await send({id:msg.id,error:{code:-32601,message:'Unsupported'}});continue}
          const waiter=pending.get(msg.id)
          if(!waiter)throw Error('protocol')
          pending.delete(msg.id)
          if(msg.error||!msg.result)waiter.reject(Error('rejected'))
          else waiter.resolve(msg.result)
        } else if(['account/login/completed','item/agentMessage/delta','item/completed','turn/completed'].includes(msg.method)){
          if(events.length>512)throw Error('size')
          events.push(msg);wake?.()
        }
      }
    }
  }
  pump().catch(()=>{
    closed=true
    for(const {reject} of pending.values())reject(Error('closed'))
    pending.clear();wake?.();notify('closed')
  })
  const account=()=>request('account/read',{refreshToken:false})
  async function start(){
    const result=await request('initialize',{clientInfo:{name:'genie_chat',title:'Genie Chat',version:'1.0'}})
    if(!result.userAgent)throw Error('protocol')
    await send({method:'initialized',params:{}})
    if((await account()).account!==null)throw Error('account')
    return (await request('model/list',{limit:20,includeHidden:false})).data.length
  }
  async function login(){
    const auth=await request('account/login/start',{type:'chatgptDeviceCode'})
    if(auth.type!=='chatgptDeviceCode'||!auth.loginId||auth.verificationUrl!=='https://auth.openai.com/codex/device'||
      !/^[a-zA-Z0-9-]{6,32}$/.test(auth.userCode||''))throw Error('login')
    notify('code',auth.userCode)
    for(;;){
      const {method,params}=await receive()
      if(method!=='account/login/completed'||params.loginId!==auth.loginId)continue
      if(params.success!==true||(await account()).account?.type!=='chatgpt')throw Error('login')
      return
    }
  }
  async function turn(text){
    if(!thread){
      const result=await request('thread/start',{modelProvider:'openai',approvalPolicy:'never',sandbox:'read-only',ephemeral:true,environments:[]})
      if(result.modelProvider!=='openai'||result.sandbox?.type!=='readOnly'||result.sandbox.networkAccess!==false||result.instructionSources?.length||
        result.approvalPolicy!=='never'||!result.thread?.id)throw Error('policy')
      thread=result.thread.id
    }
    const ack=await request('turn/start',{threadId:thread,input:[{type:'text',text,text_elements:[]}],
      approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},environments:[]})
    const id=ack.turn?.id
    if(!id)throw Error('protocol')
    let message=''
    for(;;){
      const {method,params:p}=await receive()
      if(p.threadId!==thread||(p.turnId||p.turn?.id)!==id)continue
      if(method==='item/agentMessage/delta'&&typeof p.delta==='string')message+=p.delta
      if(method==='item/completed'&&p.item?.type==='agentMessage')message=p.item.text
      if(typeof message!=='string'||message.length>131072)throw Error('size')
      if(method==='turn/completed'){
        if(p.turn?.status!=='completed'||!message.trim())throw Error('turn')
        return message
      }
      if(message)notify('delta',message)
    }
  }
  return {start,login,turn}
}
