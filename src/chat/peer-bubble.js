// Local, paired media only. Reuse the conversation's waveform, icons and
// playback layout without invoking the WhatsApp download or receipt paths.
window.peerBubble=(()=>{
 let active,rate=1;
 const tr=(en,he)=>stage.dir==='ltr'?en:he;
 const {wave,clock}=window.waPlayback;
 // Older peers send no envelope. Generate one only for visible short clips,
 // decoding one file at a time. Long recordings still play and seek normally
 // and use the same neutral track as WhatsApp files without an envelope.
 const envelopes=new WeakMap(),pending=new Set(),visible=new WeakMap();
 let decoding=false;
 async function pump(){
  if(decoding)return;
  decoding=true;
  try{
   for(const task of pending){
    pending.delete(task);
    if(!document.hidden)await task()
   }
  }finally{decoding=false}
 }
 const viewport=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries)visible.get(entry.target)?.(entry.isIntersecting)
 }):null;
 function pause(){active?.pause();active=null}
 // Keep a sender's custom title, but never announce the recorder's file
 // name as the content of a voice message.
 function voiceCaption(text){
  return /^(?:Voice note|Voice message|(?:voice-note|Voice)\.(?:webm|ogg|m4a))$/i.test(text)?'':text
 }
 const voiceTitle=(text,seconds)=>voiceCaption(text)||voiceMessageLabel(seconds);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
 window.addEventListener('pagehide',pause);
 function voice(b,m,{avatar:portrait,onPlay}={}){
  const audio=node('audio');
  let src='',resume=0;
  const row=node('div','waPlayer'),wrap=node('div','voiceBubble waVoiceNote gcVoicePlayer');
  const track=node('label','waTrack'),seek=node('input'),time=node('time','waListenTime');
  const mic=iconEl('voiceMic','waPlayedMic'),face=portrait?avatar({avatar:portrait,peer:true}):node('div','face');
  let disposed=false,drag=false,inView=false,requested=false,seconds=Number.isFinite(m.seconds)&&m.seconds>0?m.seconds:0;
  const cached=envelopes.get(m.audio),envelope=m.waveform||cached?.data;
  if(!seconds&&cached)seconds=cached.seconds;
  const label=voiceTitle(m.text,seconds);
  audio.hidden=true;audio.disableRemotePlayback=true;audio.preload='none';
  audio.setAttribute('aria-label',label);
  mic.setAttribute('aria-hidden','true');face.setAttribute('aria-hidden','true');
  const key=btn('','waDownload',e=>{
   e.stopPropagation();
   if(disposed||document.hidden)return;
   if(!audio.paused){audio.pause();return}
   pause();stopNotePlayback();active=audio;attach();
   audio.playbackRate=rate;
   audio.play().catch(error=>{
    if(disposed||error.name==='AbortError'||active!==audio)return;
    pause();display();
    notice(tr('Unable to play voice note','לא ניתן להשמיע את ההקלטה'))
   })
  });
  const speed=btn('','waRate',e=>{
   e.stopPropagation();
   rate=rate===1?1.5:rate===1.5?2:1;
   audio.playbackRate=rate;showRate()
  });
  function showRate(){
   speed.textContent=rate+'×';
   speed.setAttribute('aria-label',tr('Playback speed ','מהירות השמעה ')+speed.textContent)
  }
  function position(){
   if(Number.isFinite(audio.duration)&&audio.duration>0)seconds=audio.duration;
   const at=drag?seek.valueAsNumber:audio.ended?0:src?audio.currentTime:resume;
   if(!drag){seek.max=seconds||1;seek.value=at}
   seek.disabled=!seconds;
   track.style.setProperty('--heard',(seconds?Math.min(100,100*at/seconds):0)+'%');
   const elapsed=clock(at),length=seconds?clock(Math.ceil(seconds)):'–:––';
   const text=at||!audio.paused||drag?elapsed:length;
   if(time.textContent!==text)time.textContent=text;
   seek.setAttribute('aria-valuetext',elapsed+' / '+length)
  }
  function display(){
   const playing=!audio.paused&&!audio.ended;
   row.toggleAttribute('data-listening',playing);
   key.classList.toggle('running',playing);
   key.setAttribute('aria-label',(playing?tr('Pause ','השהיית '):tr('Play ','השמעת '))+label);
   key.replaceChildren(iconEl(playing?'notePause':'notePlay'));
   showRate();position()
  }
  seek.type='range';seek.min='0';seek.step='any';
  seek.setAttribute('aria-label',tr('Playback position','מיקום בהשמעה'));
  function set(at){
   drag=false;
   if(seconds){attach();audio.currentTime=Math.max(0,Math.min(seconds,at))}
   position()
  }
  seek.oninput=()=>{drag=true;position()};
  seek.onchange=()=>set(seek.valueAsNumber);
  seek.onpointercancel=()=>{drag=false;position()};
  seek.onblur=()=>{if(drag)set(seek.valueAsNumber)};
  seek.onkeydown=e=>{
   const delta={ArrowRight:5,ArrowUp:5,ArrowLeft:-5,ArrowDown:-5,Home:-Infinity,End:Infinity}[e.key];
   if(delta===undefined)return;
   e.preventDefault();e.stopPropagation();set((src?audio.currentTime:resume)+delta)
  };
  track.onclick=e=>e.stopPropagation();
  const svg=wave(envelope);
  track.append(svg,svg.cloneNode(true),node('i'),seek);
  async function preview(){
   if(disposed||!inView||requested)return;
   requested=true;
   try{
    const raw=await m.audio.arrayBuffer();
    if(disposed||!inView){requested=false;return}
    const decoded=await new OfflineAudioContext(1,1,8000).decodeAudioData(raw);
    if(disposed)return;
    const samples=decoded.getChannelData(0),peaks=new Uint8Array(64);
    for(let i=0;i<samples.length;i++){
     const bin=Math.floor(64*i/samples.length);
     peaks[bin]=Math.max(peaks[bin],Math.min(255,Math.round(255*Math.abs(samples[i]))))
    }
    const data=btoa(String.fromCharCode(...peaks)),next=wave(data);
    if(!seconds)seconds=decoded.duration;
    envelopes.set(m.audio,{data,seconds});
    svg.nextElementSibling.replaceWith(next.cloneNode(true));svg.replaceWith(next);position()
   }catch{} // Some media codecs support element playback only.
  }
  function metadata(){
   position();
   if(inView&&!envelope&&!requested&&seconds>0&&seconds<=90&&m.audio.size<=2*1024*1024&&window.OfflineAudioContext){
    pending.add(preview);pump()
   }
  }
  // WebViews limit concurrent media elements, including metadata-only
  // preloaders. Keep a paused, offscreen note as a Blob and a resume offset.
  function attach(){
   if(src||disposed)return;
   audio.preload='metadata';
   audio.src=src=URL.createObjectURL(m.audio);
   if(resume)audio.currentTime=resume
  }
  function release(){
   if(!src)return;
   resume=audio.ended?0:audio.currentTime;
   audio.removeAttribute('src');audio.load();URL.revokeObjectURL(src);src=''
  }
  function observe(shown){
   inView=shown;
   if(!shown){pending.delete(preview);if(audio.paused)release();return}
   if(!seconds)attach();
   if(seconds||audio.readyState)metadata()
  }
  audio.onplay=()=>{
   if(disposed||document.hidden||!row.isConnected||audio.paused){audio.pause();return}
   if(active!==audio){pause();active=audio}
   onPlay?.(audio);display()
  };
  audio.onplaying=()=>{if(!m.mine)mic.dataset.played='true'};
  audio.onpause=audio.onended=()=>{
   if(audio.paused&&!inView)release();
   display()
  };
  audio.onloadedmetadata=audio.ondurationchange=metadata;audio.ontimeupdate=position;
  row.append(face,key,track,speed,time,mic,audio);wrap.append(row);
  b.classList.add('gcVoice');b.append(wrap);display();
  // Only visible notes should ask the browser to read local metadata.
  if(viewport){visible.set(row,observe);viewport.observe(row)}else observe(true);
  return {audio,get src(){return src},dispose(){
   if(disposed)return;
   disposed=true;if(active===audio)active=null;
   pending.delete(preview);visible.delete(row);viewport?.unobserve(row);
   audio.onplay=audio.onplaying=audio.onpause=audio.onended=null;
   audio.onloadedmetadata=audio.ondurationchange=audio.ontimeupdate=null;
   audio.pause();release()
  }}
 }
 return {voice,pause,voiceTitle,voiceCaption}
})();
