const bridge=(type,value)=>window.webkit.messageHandlers.composer.postMessage({type,value:value??''});
// Only the signed local HTML receives this bridge. The shell owns the mic,
// frontmost target and loopback transport, including when WebKit is suspended.
function fetch(path,opt){
 if(path!=='/compose/event')throw Error('Unsupported path');
 return bridge('trace',opt.body).then(status=>({ok:status>=200&&status<300,status}))
}
const transport={
 async open(s){await bridge('listen',s.id)},
 send(s,m){bridge('send',JSON.stringify(m)).catch(()=>{if(s===call)end('Connection lost.')})},
 begin(s){bridge('begin',s.id).catch(e=>{if(s===call)end(e.message)})},
 pause(s){bridge('pause',s.id)},
 close(s){bridge('stop',s.id)}
};
window.fromHost=(type,value,token)=>{
 if(type==='target'){by('target').textContent=value||'Selection';return}
 if(type==='toggle'){if(!by('prefs').hidden)togglePrefs(false);return call?finish():start()}
 if(type==='sleep'){end();stopReading();return}
 if(type==='notice')return phoneToast(value);
 if(!call||token!==call.id)return;
 if(type==='closed')end(value);
 if(type==='level')wave.level(value);
 if(type==='event')receive(call,JSON.parse(value))
};
by('fold').onclick=()=>{end();stopReading();bridge('fold')};
by('grip').onmousedown=e=>{if(e.button===0)bridge('drag')};
by('access').onclick=()=>bridge('access');
by('source').onclick=async()=>{
 try{
  const text=await bridge('selection');
  if(!text)return phoneToast('Select some text in the destination first.');
  if(draft.value&&!confirm('Replace this draft with the selected text?'))return;
  change(text)
 }catch(e){phoneToast(e.message)}
};
by('insert').onclick=async()=>{
 if(call||!draft.value.trim()||draft.readOnly)return;
 const text=draft.value;draft.readOnly=true;
 try{
  await bridge('insert',text);
  // Insertion is not sending. Never label a host insertion as an accepted send.
  composeTrace.flush(active,text);delete active.compose;editor.past=[];editor.future=[];
  draft.value='';saveChat();editor.manual();bridge('fold')
 }catch(e){phoneToast(e.message)}
 finally{draft.readOnly=false}
};

by('history').onclick=()=>bridge('history',active.compose?.id||'');
