// Record only the visible Genie surface, with a persistent recording indicator.
// A shake may start it only after the owner enables the foreground shortcut.
function labCapture(host,l,review,warn){
 let session,ticket=0;
 const safe=()=>!document.hidden&&!window.geniePrivacy?.incognito()&&!window.waPlayback?.privateClip?.()&&
  !document.querySelector('dialog[open]')&&
  !Array.from(document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')).some(el=>el.getClientRects().length)&&
  stage.classList.contains('in-chat')&&!stage.matches('[data-setup],[data-ringing],[data-wa-screen]')&&stage.dataset.peer!=='pair'&&!voiceNote&&!call;
 function stop(discard=false){
  const s=session;if(!s)return;
  if(discard)s.cancel=true;
  if(s.stopped)return;
  s.stopped=true;
  clearTimeout(s.next);clearTimeout(s.wait);clearInterval(s.clock);
  document.body.removeAttribute('data-lab');s.release?.();s.layer.remove();s.tools.remove();
  if(s.recorder?.state==='recording')s.recorder.stop();
  else session=null;
  for(const t of s.stream?.getTracks()||[])t.stop();
  for(const t of s.audio?.getTracks()||[])t.stop()
 }
 function fail(message){
  stop(true);warn(message||l('לא ניתן להקליט את המסך כעת','This screen can’t be recorded right now'))
 }
 function request(s){
  if(s!==session||s.stopped)return;
  if(!safe())return stop(true);
  s.ticket=++ticket;
  s.wait=setTimeout(()=>{if(s===session)fail()},1800);
  try{host.labFrame(s.ticket)}catch{fail()}
 }
 function frame(id,data){
  const s=session;
  if(!s||s.stopped||s.ticket!==id)return;
  const image=new Image();
  image.onerror=()=>{if(s===session)fail()};
  image.onload=()=>{
   if(s!==session||s.stopped)return;
   if(!safe())return stop(true);
   clearTimeout(s.wait);
   if(!s.recorder){
    const canvas=s.canvas;
    canvas.width=image.width&~1;canvas.height=image.height&~1;
    try{
     s.stream=canvas.captureStream(10);
     for(const track of s.audio.getAudioTracks())s.stream.addTrack(track);
     const options={mimeType:'video/webm',videoBitsPerSecond:850000,audioBitsPerSecond:48000};
     const recorder=s.recorder=new MediaRecorder(s.stream,options);
     recorder.ondataavailable=e=>{
      if(s.cancel||!e.data.size)return;
      s.bytes+=e.data.size;
      if(s.bytes>12582912)return fail(l('ההקלטה גדולה מדי','Recording too large'));
      s.parts.push(e.data);
      if(s.bytes>10800000)stop()
     };
     recorder.onerror=()=>{if(s===session)fail()};
     recorder.onstop=()=>{
      if(session!==s)return;
      if(!s.stopped)stop(true);
      session=null;
      if(!s.cancel&&!document.hidden&&s.bytes)review(new Blob(s.parts,{type:'video/webm'}),Math.max(1,Math.round((performance.now()-s.start)/1000)),s.poster,s.context);
      else if(!s.cancel)warn(l('לא נשמרה הקלטה','No recording captured'))
     };
     recorder.start(500);
     s.start=performance.now();
     s.finish.disabled=false;
     s.clock=setInterval(()=>{
      const t=Math.floor((performance.now()-s.start)/1000);
      s.timer.textContent=Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
      if(!safe())stop(true);else if(t>=90)stop()
     },250)
    }catch{return fail()}
   }
   const ctx=s.canvas.getContext('2d'),w=s.canvas.width,h=s.canvas.height;
   const k=Math.min(w/image.width,h/image.height),a=image.width*k,b=image.height*k;
   ctx.fillStyle='#121c30';ctx.fillRect(0,0,w,h);
   ctx.drawImage(image,(w-a)/2,(h-b)/2,a,b);
   s.poster=image.src;
   s.next=setTimeout(()=>request(s),105)
  };
  image.src='data:image/jpeg;base64,'+data
 }
 function editor(s){
  const layer=s.layer=node('canvas','labInk'),tools=s.tools=node('div','labTools');
  tools.dir=stage.dir;
  const history=[],undone=[];
  let line,pointer;
  const tool=(label,mark,doit)=>{
   const b=btn(mark,'',doit);b.setAttribute('aria-label',label);b.title=label;return b
  };
  const draw=tool(l('ציור','Draw'),'✎',()=>{
   const on=layer.classList.toggle('drawing');
   draw.setAttribute('aria-pressed',String(on));palette.hidden=!on
  });
  const dismiss=tool(l('ביטול','Discard'),'×',()=>stop(true));
  const finish=s.finish=tool(l('סיום ובדיקה','Finish and review'),'✓',()=>{
   finish.disabled=true;
   // Leave time for the last stroke to reach PixelCopy.
   setTimeout(()=>{if(s===session)stop()},300)
  });
  finish.disabled=true;finish.className='labDone';
  const timer=s.timer=node('strong','','0:00');
  const top=node('div'),palette=node('div');
  top.append(timer,draw,dismiss,finish);
  tools.append(top,palette);palette.hidden=true;
  const color=node('input'),width=node('input');
  color.type='color';color.value='#ff5266';color.setAttribute('aria-label',l('צבע','Color'));
  width.type='range';width.min='2';width.max='14';width.value='5';width.setAttribute('aria-label',l('עובי','Stroke width'));
  const undo=tool(l('ביטול פעולה','Undo'),'↶',()=>{if(history.length)undone.push(history.pop());paint()});
  const redo=tool(l('ביצוע חוזר','Redo'),'↷',()=>{if(undone.length)history.push(undone.pop());paint()});
  const clear=tool(l('ניקוי','Clear'),'⌫',()=>{history.push({clear:true});undone.length=0;paint()});
  palette.append(undo,redo,clear,color,width);
  function paint(){
   const ctx=layer.getContext('2d'),w=layer.width,h=layer.height;
   ctx.clearRect(0,0,w,h);ctx.lineJoin=ctx.lineCap='round';
   for(const stroke of history){
    if(stroke.clear){ctx.clearRect(0,0,w,h);continue}
    ctx.beginPath();ctx.strokeStyle=stroke.color;ctx.lineWidth=stroke.width*w/layer.clientWidth;
    for(const [x,y] of stroke.points)ctx.lineTo(w*x,h*y);
    ctx.stroke()
   }
   undo.disabled=!history.length;redo.disabled=!undone.length;clear.disabled=!history.length||history.at(-1)?.clear
  }
  function resize(){
   layer.width=Math.round(layer.clientWidth*Math.min(2,devicePixelRatio));
   layer.height=Math.round(layer.clientHeight*Math.min(2,devicePixelRatio));paint()
  }
  layer.onpointerdown=e=>{
   if(!e.isPrimary)return;
   pointer=e.pointerId;layer.setPointerCapture(pointer);
   history.push(line={color:color.value,width:+width.value,points:[]});
   undone.length=0;layer.onpointermove(e)
  };
  layer.onpointermove=e=>{
   if(!line||e.pointerId!==pointer)return;
   line.points.push([e.clientX/layer.clientWidth,e.clientY/layer.clientHeight]);paint()
  };
  layer.onlostpointercapture=()=>{line=null};
  document.body.setAttribute('data-lab','');document.body.append(layer,tools);resize();
  const observer=new ResizeObserver(resize);observer.observe(layer);
  s.release=()=>observer.disconnect()
 }
 async function begin(beforeShake){
  if(session)return;
  if(!safe())return warn(l('ההקלטה מושבתת במסך פרטי או מוגן','Recording is unavailable on private or protected screens'));
  const s=session={canvas:node('canvas'),parts:[],bytes:0};
  if(beforeShake)try{s.context=beforeShake()}catch{}
  editor(s);
  try{
   const mic=await navigator.mediaDevices.getUserMedia({audio:true});
   if(s!==session||s.stopped||!safe()){
    mic.getTracks().forEach(t=>t.stop());if(s===session)stop(true);return
   }
   s.audio=mic;
   mic.getAudioTracks()[0].onended=()=>{if(s===session)stop(true)};
   request(s)
  }catch{if(s===session)fail(l('אין גישה למיקרופון. אפשר לשלוח טקסט','Microphone unavailable. You can send a text report.'))}
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop(true)});
 window.addEventListener('pagehide',()=>stop(true));
 return {begin,frame,safe,cancel:()=>stop(true),active:()=>!!session}
}
