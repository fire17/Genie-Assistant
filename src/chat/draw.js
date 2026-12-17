const W=390,H=390*2242/968,Y=390*1862/968;
const clamp=x=>Math.min(1,Math.max(0,x)),mix=(a,b,q)=>a+(b-a)*q;
const curve=x=>{x=clamp(x);return x*x*(3-2*x)};
function surface(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r)}
function disk(c,x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()}
function gradient(c,x,y,u,v,...colors){
 let g=c.createLinearGradient(x,y,u,v);colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g
}
function gleam(c,x,y,rx,ry,color){
 c.save();c.translate(x,y);c.scale(rx,ry);let g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()
}
// Percentages belong to the complete appearance preset. Nothing from a
// conversation or an account is part of a preset.
const defaults=Object.freeze({
 waveFill:88,waveLine:100,
 userFill:100,userFill1:88,userFill2:74,userFill3:74,
 userLine:100,userLine1:100,userLine2:88,userLine3:74,
 aiFill:100,aiFill1:88,aiFill2:74,aiFill3:74,
 aiLine:100,aiLine1:100,aiLine2:88,aiLine3:74,
 idle:96,glass:82,edge:73,halo:85,gleams:80,
 inner:87,outer:91,tap:90,wallpaper:100,
 speed:100,smoothing:72,amplitude:100,elasticity:80
});
const threadConfig={still:1.9,listen:14};
class Envelope{
 constructor(){
   this.last=NaN;this.now=0;this.lit=0;this.slow=0;this.phase=0;
 }
 update(t,sample,smoothing=defaults.smoothing){
   const dt=Number.isFinite(this.last)?Math.max(0,Math.min(.09,t-this.last)):1/60;
   this.last=t;
   const s=smoothing/100, value=clamp(sample);
   const filter=(old,target,attack,release)=>old+(target-old)*(-Math.expm1(-dt/(target>old?attack:release)));
   const previous=this.lit;
   this.now=filter(this.now,value,.018+.036*s,.045+.085*s);
   this.lit=filter(this.lit,this.now,.026+.071*s,.042+.107*s);
   this.slow=filter(this.slow,this.lit,.10+.13*s,.17+.12*s);
   this.phase+=.5*(previous+this.lit)*dt;
 }
}
function sparkleLife(t,length) {
  if(t<0||t>=length)return 0;
  return curve(t/Math.min(.36,length*.32))*curve((length-t)/Math.min(.68,length*.42))
}
function requestSparkles(t){
  return {start:t, duration:1+3*Math.random()}
}
function railLayer(c,t,h,u,a){
  const g=(...cols)=>gradient(c,0,0,W,0,...cols);
  c.save();c.beginPath();c.rect(-1,-h,W+2,h*2);c.clip();
  c.fillStyle=g('#159fba','#4473c6','#6260c7','#9063c8','#e58eb1','#ffb39a');
  c.globalAlpha*=.89;c.fillRect(-1,-h,W+2,h*2);
  c.fillStyle=gradient(c,0,-h,0,h,'#eeffff75','#14226a1a','#2d219851','#3022701c','#edfcff70');
  c.fillRect(-1,-h,W+2,h*2);
  // Keep both colors in the glass even during overlaps.
  const shift=t*46+4.5*Math.sin(t*1.16);
  for(let i=0;i<7;i++){
    const x=W+72-((shift*.96+i*(W+144)/7)%(W+144));
    const q=.5+.5*Math.sin(i*3.7+1.28*t);
    const cool=['#62ffeef0','#6ebfffee','#9cdcffef','#898affe0','#8affffed'][i%5];
    const warm=['#ffecb9eb','#ec91eaee','#d4a5ffdd','#ffcbb4eb','#ffdfdce0'][i%5];
    const j=h*.64*Math.cos(3.55*i+t);
    c.save();
    c.globalAlpha*=.43+.5*u;
    gleam(c,x,j,45+24*q,h*2.2,cool);c.restore();
    c.save();c.globalAlpha*=.28+.56*a;
    gleam(c,x+17,j,44+23*q,h*1.97,warm);c.restore()
  }
  c.restore()
}
function duplex(c,t,h,left,right,cfg){
 const n=260,st=cfg.style||defaults;
 const energyU=curve(left.lit*1.72),energyA=curve(right.lit*1.72);
 const t2=t*.95+2.68;
 if(st.glass){
   c.save();c.globalAlpha*=st.glass/100;railLayer(c,t,h,energyU,energyA);c.restore()
 }
 const user=strands(t,h,left,st,n),assistant=strands(t2,h,right,st,n);
 // Keep the two currents legible during pauses. The actual meters stay at zero.
 const resting=.31+.18*(1-Math.max(energyU,energyA));
 // Composite both translucent ribbons first so a fill never covers a white contour.
 for(const layer of ['Fill','Line']){
   current(c,t,h,left.lit,false,mix(resting,1,energyU),user,n,st,layer);
   current(c,t2,h,right.lit,true,mix(resting,1,energyA),assistant,n,st,layer);
 }
}
function strands(t,h,track,st,n){
 const {sin,cos,PI}=Math,arr=[];
 const bend=st.elasticity/100,amp=st.amplitude/100;
 const energy=clamp(track.lit*1.05),body=clamp(track.slow*1.11);
 // Each voice has a traveling carrier. Its three strands slip in phase and
 // stretch locally while a common envelope keeps the motion composed.
 const angle=2.12*t+1.42*track.phase;
 const separation=2.16+.43*sin(.87*t+.35*track.phase);
 const lift=amp*(.69*energy+.31*body);
 // A quiet ripple around the fixed glass rail gives way to the original
 // voice envelope as speech rises. Never feed this motion into the audio.
 const drift=h*.86*amp*(1-clamp(.69*energy+.31*body))**3;
 const weight=[],means=[0,0,0],total=[0,0,0];
 for(let j=0;j<=n;j++){
   const p=j/n,x=p*W;
   const bell=.13+.87*Math.pow(Math.max(0,sin(PI*p)),1.55);
   const easing=.30+.70*bell;
   weight.push(bell);
   const base=.036*x+angle+bend*(.92*sin(.014*x+.78*t+.32*track.phase)+.35*sin(.019*x-.59*t+.76)+.60*body*sin(.017*x+.63*t-2));
   const a=base+.40+bend*.42*sin(.009*x+.39*t);
   const b=base+separation+.40+bend*(.39*cos(.013*x-.54*t)+.003*(x-195));
   const d=base+4.53+bend*(.48*sin(.020*x+.57*t+1.8)-.0037*(x-195)+.32*cos(.67*t));
   const ya=sin(a),yb=sin(b),yd=sin(d);
   const common=.70*(ya+yb+yd)/3;
   const v=(h*.42*easing+(lift*18.6+drift)*bell)*(.96+.04*sin(.022*x+.87*t));
   const fold=(.12*h+3.25*lift)*bell;
   const point=[x, v*(ya-common),.91*v*(yb-common),.83*v*(yd-common),
    fold*cos(base+.62),fold*sin(base+1.68),fold*sin(base+3.38)];
   arr.push(point);
   for(let k=0;k<3;k++){means[k]+=point[k+1];total[k]+=bell}
 }
 // Remove the DC component per strand without fixing a node in the middle.
 for(let j=0;j<=n;j++)for(let k=0;k<3;k++)arr[j][k+1]-=weight[j]*means[k]/total[k];
 return arr
}
function current(c,t,h,sound,reply,alpha,arr,n,st,layer){
 const family=(reply?'ai':'user')+layer;
 alpha*=st['wave'+layer]*st[family]/10000;
 if(alpha<=.0001)return;
 const visible=[0,st[family+'1']/100,st[family+'2']/100,st[family+'3']/100];

 const {sin,cos,PI,exp}=Math;
 
 const g=(...cols)=>gradient(c,0,0,W,0,...cols);
 const fill=reply?g('#8f85fa','#af77db','#cf679d','#ec8b9b','#ffb696','#ffaabe','#dd78cb','#d09dfd','#f6be99'):g('#1ecac9','#19c1d5','#538ddd','#706fe0','#8c8af7','#9772e0','#6176ca','#4199c8','#4cddd7');
 const lights=reply?g('#ffe7c7','#ffa6f0','#ff9aca','#ffc181','#ff96da','#ffb9aa'):g('#70fff5','#39f6ff','#99c8ff','#97a9ff','#57d7ff','#38fffa');
 const pearly=reply?g('#fbfbff','#fff5ff','#fffce8','#fffefd','#ffeedd','#fff0f7','#fffaff'):g('#f4ffff','#e4ffff','#f6ffff','#eaeaff','#e5edff','#c7ffff','#faffff');
 const color=reply?g('#fc87d6','#ff81c3','#f980be','#ffae62','#fc75c1','#ea87ef','#ffc78c'):g('#06f6e2','#06d4ff','#2088ff','#7190ff','#5573ff','#00c4ff','#35ffeb');
 c.save();c.globalAlpha*=alpha*.94;
 function light(x,y,w,h,col){gleam(c,x,y,w,h,col)}
 const intensity=.22+.78*sound;
 function path(a,b=0,f=0){
   c.beginPath();for(let i=0;i<=n;i++){
    const p=arr[i],y=f?mix(p[a],p[b],f)+p[a+3]*4*f*(1-f):p[a];
    if(i)c.lineTo(p[0],y);else c.moveTo(p[0],y)
   }
 }
 function band(a,b,col,op){
  if(!visible[a])return;
  c.save();path(a);for(let i=n;i>=0;i--)c.lineTo(arr[i][0],arr[i][b]);c.closePath();c.fillStyle=col;c.globalAlpha*=op*visible[a];c.fill();c.restore()
 }
 function stroke(col,op,w){
  c.save();c.strokeStyle=col;c.globalAlpha*=op;c.lineWidth=w;c.stroke();c.restore()
 }
 c.lineCap='round';c.lineJoin='round';
 if(layer==='Fill'){
  // Each ribbon owns the band from its own curve to the next curve.
  band(1,2,color,.53);band(2,3,color,.23);band(3,1,fill,.25);
  c.globalCompositeOperation='screen';
  for(let j=1;j<=3;j++){
   if(!visible[j])continue;
   for(let i=1;i<9;i++){
    const v=.5-.5*cos(i*PI/9);path(j,j%3+1,v);stroke(j===1?lights:color,visible[j]*.19*(1-.4*sin(v*PI)),.34)
   }
  }
  c.restore();return
 }
 c.globalCompositeOperation='screen';
 for(let j=1;j<=3;j++){
  if(!visible[j])continue;
  c.save();c.globalAlpha*=visible[j];path(j);stroke(color,.12,4.2);stroke(color,.30,2.25);stroke(lights,.8,1.17);stroke(pearly,j===1?.90:j===2?.72:.5,j===1?.74:j===2?.6:.48);c.restore()
 }
// The moving glints follow a strand but sparkle on their own clocks.
 for(let j=0;j<3;j++){
   const x=W+32-((t*(49+((j*97)%36))+j*172.51+12*sin(j*3.94+t*.86))%(W+64));
   if(x<=0||x>=W)continue;
   const at=x/W*n,i=Math.floor(at),a=1+j%3;
   if(!visible[a])continue;
   const y=mix(arr[i][a],arr[i+1][a],at-i);
   const s=.14+.86*(.5+.5*sin(j*13.01+t*2.24))**2;
   c.save();c.globalAlpha*=curve(Math.min(x,W-x)/21)*s*visible[a]*st.gleams/100;
   light(x,y,12+sound*8,4.8,'#cefeffba');light(x,y,4.5,2.4,'#f3ffffec');
   disk(c,x,y,.52+intensity*.38,'#fff');c.restore()
 }
 c.restore()
}
function fireflies(c,clock,start,h,voice,open,answer,amount,st){
 if(!amount)return;
 const {sin,PI}=Math;
 const opacity=c.globalAlpha;
 c.save();c.globalCompositeOperation='screen';
 // First Nima. Keep the 58 particles, speed distribution and blink curve.
 if(amount>.001&&st.inner>0){
   c.save();c.globalAlpha*=clamp(amount*st.inner/100);
   for(let j=0;j<58;j++){
     let x=398-((j*.618033+start*(.12+.18*((j*19%53)/53)))%1)*405;
     let y=Math.max(3.2,h)*.77*sin(j*23.19+start*3.8);
     let bright=(.5+.5*sin(j*7.14+start*6))**4;
     c.save();c.globalAlpha*=bright*(.6+.4*voice);
     gleam(c,x,y,3.9,.99,'#e3ffffbc');disk(c,x,y,.32+.35*bright,'#ffffff');c.restore()
   }
   c.restore()
 }
 // First Adva. Spread its alternating arcs across the full width;
 // the clock keeps running across the tap and the change of speaker.
 const interp=(a,b)=>Math.round(mix(a,b,answer)).toString(16).padStart(2,'0');
 const clr='#'+interp(206,255)+interp(250,245)+interp(255,237);
 const aura='#'+interp(134,255)+interp(232,184)+interp(255,231)+'a4';
 const k=1.6*open+1.48*(1-open);
 for(let i=0;i<42;i++){
   let p=(i*.61803+clock*.093+.022*sin(clock*1.55+3.7*i))%1,x=W*(1-p);
   let side=i%2===0?-1:1;
   let y=((4.9+6*(.5+.5*sin(i*13.6)))*sin(PI*p)*side+sin(2*clock+i*5))*k+side*h*.98+side*2.1*sin(i*2.7+1.94*clock)*open;
   const strength=(.5+.5*sin(i*5+clock*3+.21*sin(i*7+clock*2)))**2*sin(PI*p);
   if(strength<.016)continue;
   const v=clamp(amount*st.outer/100*strength*(1.1+open*.05));
   c.globalAlpha=opacity*v;
   const r=(.21+.36*strength)*(1.66+.2*open)*(.94+.14*sin(i*41.63));
   gleam(c,x,y,4.8*r,4.8*r,aura);
   if(strength>.51){
     c.globalAlpha*=curve((strength-.51)/.38);
     gleam(c,x,y,6*r,.82*r,'#ffffffbf');gleam(c,x,y,.75*r,3.25*r,'#ffffffad')
   }
   c.globalAlpha=opacity*v;
   c.globalCompositeOperation='lighter';
   c.globalAlpha*=.77;disk(c,x,y,r,clr);
   c.globalCompositeOperation='screen'
 }
 c.restore()
}
// The glow profile is constant. Compute it once on transparent pixels for a single
// screen blend per frame, stretching only the glass core when it opens.
let haloCache;
function halo(c,h,diffusion,strength) {
 if(strength<.0001)return;
 const d=2.4,edge=64;
 if(!haloCache){
   haloCache=document.createElement('canvas');
   haloCache.width=Math.round(W*d);haloCache.height=edge+1;
   const a=haloCache.getContext('2d',{alpha:true});
   a.scale(d,d);
   a.globalCompositeOperation='screen';
   const color=a.createLinearGradient(0,0,W,0);
   for(const [x,col] of [[0,'#0ef2e4'],[.16,'#29fff2'],[.305,'#26e2ff'],[.416,'#51a8ff'],[.49,'#758bff'],[.618,'#c584ff'],[.745,'#ff95d3'],[.86,'#ffb395'],[1,'#ffecc7']])color.addColorStop(x,col);
   a.fillStyle=color;
   for(let i=0;i<63;i++){
     const q=i*.3;
     a.globalAlpha=(.092*Math.exp(-q/3.38)+.011*Math.exp(-q/7))*.294*.91;
     a.fillRect(0,0,W,1.12+q*.97)
   }
 }
 c.save();
 c.globalAlpha=clamp(strength/.91);
 c.drawImage(haloCache,0,0,haloCache.width,1,0,-h,W,h*2);
 c.drawImage(haloCache,0,h,W,edge/d*diffusion);
 c.scale(1,-1);
 c.drawImage(haloCache,0,h,W,edge/d*diffusion);
 c.restore()
}
function hairline(c,t,fade,age,touch,inputs,options={}){
 if(typeof genieCore!=='undefined'&&genieCore&&renderGenie(c,t,fade,age,touch,inputs,options))return;
 const cfg={...threadConfig,...options}; const st=cfg.style||defaults;
 const {sin,cos,exp,PI,abs,max,min}=Math,tau=6.2831853;
 const anim=cfg.moving===false?0:1;
 const running=fade>.0001,elapsed=age,open=fade;
 const voice=Math.max(inputs.user.now,inputs.ai.now);
 const answer=curve(.5+inputs.ai.lit-inputs.user.lit);
 const pulse=sin(t*1.55)*.5+.5;
 const rise=anim&&running?exp(-(((elapsed-.16)/.11)**2)):0;
 const height=mix(cfg.still,cfg.listen,open);
 const h=height/2;
 const start=running?(cfg.elapsedMotion??elapsed)*anim:0;
 const strength=st.halo/100*mix(.82+.11*pulse,.94,open);
 const move=.022*sin(.68*t)*(1-open);
 const hot=0.49+move;
 c.save();c.translate(0,Y);
 function ramp(stops) {
   const g=c.createLinearGradient(0,0,W,0);
   for(const [p,col] of stops)g.addColorStop(p,col);return g
 }
 const glass=ramp([[0,'#58f9eb'],[.11,'#39f9ee'],[.232+move,'#94fff9'],[.37+move,'#82d6ff'],[.464+move,'#91baff'],[.555+move,'#cbbafe'],[.66,'#d9affc'],[.747+move,'#ffd3ed'],[.867+move,'#ffd1b5'],[.95,'#ffefda'],[1,'#fff1f5']]);
 const white=ramp([[0,'#adfff9'],[.185+move,'#f7ffff'],[.374+move,'#cff3ff'],[.524+move,'#f5eeff'],[.635+move,'#eee6ff'],[.791+move,'#fff4f6'],[.91,'#fff9f0'],[1,'#fffdfe']]);
 function rect(y,h,color,k){
   c.save();c.globalAlpha*=clamp(k);c.fillStyle=color;c.fillRect(-1,y,W+2,h);c.restore()
 }
 function beam(x,y,w,h,hue){
   if(h>.001)gleam(c,x,y,w,h,hue)
 }
 c.save();c.globalAlpha*=clamp(strength);c.globalCompositeOperation='screen';
 const diffusion=1+open*.35;
 halo(c,h,diffusion,strength);
 const stillPulse=mix(pulse,.5,open);beam(74+move*90,0,96,(9+4*stillPulse)*diffusion,'#31fbff69');
 beam(185,0,117,(10+3*(1-stillPulse))*diffusion,'#83abff64');
 beam(270+move*120,0,83,(9+2*stillPulse)*diffusion,'#fc98f76b');
 beam(347,0,60,8*diffusion,'#ffa67c44');
 c.restore();
 rect(-h,height,glass,mix(.91*st.idle/100,.63*st.glass/100,open));
 if(open>.002){
   c.save();c.globalAlpha*=open;
   duplex(c,start,h,inputs.user,inputs.ai,cfg);
   c.restore()
 }
 c.save();c.globalCompositeOperation='screen';
 c.globalAlpha*=mix(st.idle/100,st.edge/100,open);
 rect(-h,.5,white,.51);
 rect(h-.38,.4,white,.6);
 rect(-.29,.58,white,.52*(1-open));
 c.globalAlpha*=clamp(.75+.12*pulse)*(1-open);
 beam(W*(.29+.056*sin(t*.62)),0,26,h+1,'#f6ffffc0');
 beam(W*(.775+.03*sin(t*.53)),0,22,h+1.2,'#ffe4fec9');
 c.globalAlpha=st.tap/100*open;if(running&&anim){
   let k=1-curve((age-.21)/.49);
   if(k>.002){
    c.save();c.globalAlpha*=k;beam(touch,0,48,12+12*rise,'#dffeffca');
    const xx=touch-age*536;
    beam(xx,0,51,11,'#edffffce');beam(xx,0,15,3.2,'#fffffffe')
    c.restore()
   }
 }
 c.restore();
 fireflies(c,t*anim,t*anim,h,voice,open,answer,cfg.glitter,st);
 c.restore()
}
