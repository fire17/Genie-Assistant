const transport={
 async open(s){
  s.ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/session');
  s.ws.onmessage=e=>{if(call===s&&typeof e.data==='string')receive(s,JSON.parse(e.data))};
  s.ws.onclose=s.ws.onerror=()=>{if(call===s)end('Genie service unavailable. Your draft is safe.')};
  try{
   const [stream]=await Promise.all([navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}}).then(m=>{
    s.stream=m;if(call!==s)this.pause(s);return m
   }),playback.audioWorklet.addModule('/capture.js')]);
   if(call!==s)return;
   s.node=new AudioWorkletNode(playback,'nima-input');
   s.node.port.onmessage=e=>{
    if(call!==s||!editor.ready||s.closing||s.ws.readyState!==1)return;
    if(s.ws.bufferedAmount>240000)return end('Connection was too slow to keep the audio aligned.');
    s.ws.send(e.data);
    let peak=0;const a=new Int16Array(e.data);for(let i=0;i<a.length;i+=8)peak=Math.max(peak,Math.abs(a[i]));
    wave.level(peak/10000)
   };
   s.src=playback.createMediaStreamSource(stream);
   stream.getAudioTracks()[0].onended=()=>{if(s===call)end('Microphone disconnected.')};
   this.begin(s)
  }catch{throw Error('Allow microphone access in this browser to dictate.')}
 },
 begin(s){
  if(!s.node||!editor.ready||s.attached||s.closing)return;
  s.src.connect(s.node);s.node.connect(playback.destination);s.attached=true
 },
 pause(s){s.stream?.getTracks().forEach(t=>t.stop());s.src?.disconnect();s.node?.disconnect()},
 close(s){this.pause(s);s.ws?.close()},
 send(s,m){if(s.ws.readyState===1)s.ws.send(JSON.stringify(m))}
};

by('history').onclick=()=>window.open('/compose#'+(active.compose?.id||''),'_blank','noopener');
