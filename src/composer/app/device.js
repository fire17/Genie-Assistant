// No private endpoint or bundled credentials. Speech recognition is optional.
const composeTrace={preview(){},voice(){},travel(){},manual(){}};
const transport={
 async open(s){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition){draft.focus();throw Error('Use the microphone on your keyboard for device dictation.')}
  if(!sessionStorage.getItem('composer.speech')){
   if(!confirm('Use device dictation? Your browser may send speech to its recognition provider. Genie will not receive a copy.'))return end();
   sessionStorage.setItem('composer.speech','yes')
  }
  const input=s.input=new Recognition();
  input.lang=({he:'he-IL',en:'en-US'})[dictate.language]||navigator.language;
  input.continuous=true;input.interimResults=true;
  input.onstart=()=>{if(call===s){clearTimeout(s.timeout);editor.receive({type:'writer_ready'})}};
  input.onresult=e=>{
   if(s!==call||!editor.ready)return;
   for(let i=e.resultIndex;i<e.results.length;++i){
    const text=e.results[i][0].transcript,item='device'+i;
    if(!editor.heard.has(item))editor.receive({type:'writing_start',item});
    editor.receive({type:'dictation',done:true,item,text});wave.level(.6);
    if(e.results[i].isFinal)editor.receive({type:'writing_turn',item})
   }
  };
  input.onend=()=>{if(s===call)end()};
  input.onerror=e=>{if(s===call)end(e.error==='not-allowed'?'Microphone access is off.':'Device speech unavailable. Try keyboard dictation.')};
  input.start()
 },
 close(s){s.input?.abort()},
 pause(s){s.input?.stop()},
 send(s,m){
  if(m.type!=='edit')return;
  const result=deviceEdit(editor.caption,m.draft,m.selection,draft.selectionStart);
  editor.receive({type:'written',item:m.item,...result});
  if(result.caret!=null&&draft.value===result.text)draft.setSelectionRange(result.caret,result.caret)
 }
};
if('serviceWorker' in navigator&&window.top===window)navigator.serviceWorker.register('./sw.js').catch(()=>{});
