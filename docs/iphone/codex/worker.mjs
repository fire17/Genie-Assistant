import {boot} from './runtime.mjs'
import {session} from './session.mjs'

let phase='new', client, running
function tell(kind, value){ postMessage({kind,value}) }

self.onmessage=async({data})=>{
  try{
    if(data.action==='boot'&&phase==='new'){
      phase='boot'
      if(data.route?.kind!=='wisp')throw Error('route')
      const res=await fetch(new URL('./pins.json',import.meta.url),{redirect:'error',credentials:'omit'})
      if(!res.ok)throw Error('asset')
      running=await boot(data.route,await res.json(),tell)
      client=session(running.server,tell)
      const count=await client.start()
      phase='ready'
      tell('ready',count)
    }else if(data.action==='login'&&phase==='ready'){
      phase='login'
      await client.login()
      phase='chat'
      tell('signed')
    }else if(data.action==='send'&&phase==='chat'&&typeof data.text==='string'&&data.text.trim()&&data.text.length<=12000){
      phase='busy'
      const result=await client.turn(data.text)
      phase='chat'
      tell('reply',result)
    }
  }catch(e){
    const reason=['unsupported','integrity','size','route','policy'].includes(e.message)?e.message:phase
    phase='failed'
    tell('error',reason)
    await running?.vm.stop()
  }
}
