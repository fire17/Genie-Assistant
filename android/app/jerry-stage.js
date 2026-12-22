// A portrait relief in head coordinates. Only the local display state
// is retained. This stage never opens an audio input or stores samples.
function createJerryStage(face, portrait){
 const idle={level(){},close(){},world(){}};
 if(!face||!portrait)return idle;
 const original=face.querySelector('img'),photo=original||new Image();
 if(!original){photo.alt='';photo.src=portrait;face.append(photo)}
 const canvas=document.createElement('canvas');
 canvas.setAttribute('aria-hidden','true');
 canvas.style.cssText='display:block;position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;touch-action:none;opacity:0;pointer-events:none';
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let gl=null,closed=false,raf=0,resize,render,prev=0,visible=false;
 const dispose=[];
 let first=0,second=0,fadeTime=1;
 function world(index){
  if(closed||!Number.isInteger(index)||index<0||index>4||second===index)return;
  if(fadeTime>=.5)first=second;
  second=index;fadeTime=reduced.matches?1:0;prev=0;wake()
 }
 function close(){
  if(closed)return;
  closed=true;cancelAnimationFrame(raf);
  while(dispose.length)try{dispose.pop()()}catch{}
  render=null;
  if(gl&&!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext();
  gl=null;canvas.remove()
 }
 function listen(el,type,handler){
  el.addEventListener(type,handler);
  dispose.push(()=>el.removeEventListener(type,handler))
 }
 const clamp=x=>Math.min(1,Math.max(0,x)),smooth=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)};
 const mix=(from,to,k)=>from+(to-from)*k;
 let lastLevel=-1000,envelope=0,opening=0,stretch=0,accent=0,rounding=0,closure=0,teeth=0,tongue=0;
 // Four cascaded low passes distinguish voiced vowels from sibilants and
 // closed lips. Work directly on the remote playback analyser's bytes.
 let rate=0,k0,k1,k2,k3;
 function level(power,samples,sampleRate){
  if(closed)return;
  const now=performance.now(),dt=Math.min(.09,Math.max(.001,(now-lastLevel)*.001));
  lastLevel=now;
  let gain=clamp(+power||0),open=gain*.84,spread=0,round=0,closeLip=0,hiss=0,dental=0;
  if(samples?.length&&sampleRate>0){
   if(rate!==sampleRate){
    rate=sampleRate;
    const k=f=>1-Math.exp(-6.283185*f/rate);
    k0=k(320);k1=k(1050);k2=k(1950);k3=k(3700)
   }
   let a=0,b=0,c=0,d=0,e=0,f=0,g=0,h=0,lower=0,body=0,mid=0,front=0,prior=0,p=0,delta=0;
   for(let j=0;j<samples.length;j++){
    const x=(samples[j]-128)/128;
    p+=x*x;delta+=(x-prior)*(x-prior);prior=x;
    a+=(x-a)*k0;b+=(x-b)*k1;c+=(x-c)*k2;d+=(x-d)*k3;
    e+=(a-e)*k0;f+=(b-f)*k1;g+=(c-g)*k2;h+=(d-h)*k3;
    lower+=e*e;body+=(f-e)*(f-e);mid+=(g-f)*(g-f);front+=(h-g)*(h-g)
   }
   gain=clamp((20*Math.log10(Math.sqrt(p/samples.length)+1e-7)+54)/35);
   const hz=Math.sqrt(delta/Math.max(1e-9,p))*rate/6.283185;
   const sum=Math.max(1e-9,lower+body+mid+front);
   lower/=sum;body/=sum;mid/=sum;front/=sum;
   hiss=clamp((hz-1700)/1800);
   const closedMouth=clamp((lower-.46)*3.4)*clamp((610-hz)/250);
   round=clamp((lower+body-.64)*3.6)*(1-closedMouth)*clamp((1050-hz)/600);
   open=Math.pow(gain,1.25)*(.48+.52*clamp(body*2))*(1-.82*hiss)*(1-.94*closedMouth);
   spread=(.48*clamp((front-.12)*3.8)+.27*hiss-.39*round)*gain;
   round*=gain;
   closeLip=Math.max(closedMouth*gain,clamp(1-1.5*gain-.52*hiss));
   dental=clamp((mid-.06)*5)*(1-hiss)*gain
  }
  const k=1-Math.exp(-dt/.013);
  opening=mix(opening,open,k);stretch=mix(stretch,spread,k);
  rounding=mix(rounding,round,k);closure=mix(closure,closeLip,k);
  teeth=mix(teeth,hiss*Math.sqrt(gain),k);tongue=mix(tongue,dental,k);
  envelope=mix(envelope,gain,1-Math.exp(-dt/.17));
  accent=Math.max(accent*Math.exp(-dt/.095),clamp((gain-envelope)*1.7));
  wake()
 }
 let pointer=null,pressX=0,pressY=0,petX=0,petY=0,stroking=false,lastPet=-5000,lastTouch=-5000;
 function point(e){
  if(e.pointerId!==pointer||reduced.matches)return;
  const r=canvas.getBoundingClientRect(),aspect=r.width/r.height,fit=Math.min(1,aspect/1.14);
  if(!(fit>0))return;
  const px=(2*(e.clientX-r.left)/r.width-1)*aspect,py=2*(e.clientY-r.top)/r.height-1;
  pressX=px*.54;pressY=py*.54;
  stroking=(px*px+py*py)<.59*fit*fit;
  if(stroking){petX=clamp(.5+1.1*px/fit)*2-1;petY=clamp(.5-1.1*py/fit)*2-1;lastPet=performance.now()}
 }
 function end(e){
  if(e&&e.pointerId!==pointer)return;
  lastTouch=performance.now();if(stroking)lastPet=lastTouch;
  pointer=null;stroking=false
 }
 function wake(){
  if(!closed&&render&&!raf&&!document.hidden)raf=requestAnimationFrame(draw)
 }
 function draw(now){
  raf=0;
  if(closed||document.hidden)return;
  if(!face.isConnected){close();return}
  if(now-prev>=((pointer!==null||now-lastLevel<240)?15:32)){
   try{
    render(now,Math.min(.08,Math.max(.001,(now-prev)/1000)));
    prev=now
   }catch{close();return}
  }
  if(!reduced.matches||now-lastLevel<450)wake()
 }
 function start(){
  if(closed||!photo.naturalWidth)return;
  try{
   gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power'});
   if(!gl)return;
   const g=gl;
   function program(vertex,fragment){
    const p=g.createProgram();
    dispose.push(()=>g.deleteProgram(p));
    for(const [type,source] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]]){
     const shader=g.createShader(type);
     g.shaderSource(shader,source);g.compileShader(shader);
     if(!g.getShaderParameter(shader,g.COMPILE_STATUS)){
      const error=g.getShaderInfoLog(shader);g.deleteShader(shader);throw Error(error)
     }
     g.attachShader(p,shader);g.deleteShader(shader)
    }
    g.bindAttribLocation(p,0,'xy');g.linkProgram(p);
    if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));
    const uniforms={};
    for(const key of ['frame','pose','motion','hand','speech','contact'])uniforms[key]=g.getUniformLocation(p,key);
    return {p,uniforms}
   }
   function buffer(array,kind=g.ARRAY_BUFFER){
    const b=g.createBuffer();dispose.push(()=>g.deleteBuffer(b));
    g.bindBuffer(kind,b);g.bufferData(kind,array,g.STATIC_DRAW);
    return b
   }
   const common=`
precision highp float;
uniform vec4 frame,pose,motion,hand,speech,contact;
float bump(vec2 p,vec2 size){p/=size;return exp(-dot(p,p));}
vec2 rot(vec2 q,float a){return vec2(cos(a)*q.x-sin(a)*q.y,sin(a)*q.x+cos(a)*q.y);}
`;
   const project=common+`
attribute vec2 xy;
vec2 project(vec2 p,float z,float mass){
 float aspect=frame.x,t=frame.y,energy=motion.z,jaw=frame.w,pet=hand.z;
 float fur=smoothstep(.205,.46,length(p*vec2(.96,1.08)));
 float core=1.-smoothstep(.245,.50,length(p*vec2(1.,1.08)));
 vec2 q=p,lip=p-vec2(0.,.185);
 float mandible=smoothstep(-.002,.08,lip.y)*bump(lip-vec2(0.,.09),vec2(.135,.102));
 float pad=bump(vec2(abs(lip.x)-.044,lip.y+.021),vec2(.061,.025));
 q.y+=jaw*(.024*mandible-.007*pad);
 q.x+=lip.x*(jaw*.066*pad+.05*(motion.w-speech.x)*bump(lip,vec2(.122,.058)));
 q.y-=.013*pet*bump(vec2(abs(p.x)-.112,p.y-.128),vec2(.075,.06));
 float ear=smoothstep(.22,.42,-p.y)*smoothstep(.105,.245,abs(p.x))*mass;
 float flick=pow(max(0.,sin(t*2.1+sign(p.x)*.81)),19.);
 q.x+=sign(p.x)*ear*(.022*flick+pet*(.054+.019*sin(t*13.+p.x*8.))-.018*hand.w);
 q.y+=pet*ear*.049;
 float field=sin(9.*p.x+2.1*t+3.*p.y)+.48*sin(16.*p.y-1.56*t);
 q+=fur*vec2(.011*cos(t*1.13+9.*p.y),(.009+.009*energy)*field);
 float skull=max(core,.85*mass),pivot=.213*skull;
 float axial=mix(z,.35-.34*dot(q,q),.69*core);
 vec2 xz=rot(vec2(q.x,axial-pivot),pose.x*.86*skull);
 vec2 yz=rot(vec2(q.y,xz.y),-pose.y*.93*skull);
 q=rot(vec2(xz.x,yz.x),(pose.z+.018*sin(t*1.8))*skull);
 q+=skull*(vec2(.010*sin(t*.84),.009*sin(t*1.67))+motion.xy*vec2(.38,-.42));
 float reach=1.+skull*(.24+.042*sin(t*1.21)+.086*hand.w+.092*pet);
 z+=yz.y+pivot-axial-.024*jaw*mandible;
 vec2 d=q-contact.xy;
 float force=exp(-dot(d,d)*23.)*contact.z;
 float ring=exp(-pow(abs(length(d)-.71*contact.w)/.055,2.)-2.9*contact.w);
 q+=(vec2(-d.y,d.x)*force*.17+d*(ring*.082+force*.13))*(1.-core);
 float height=z*reach+.018*field*fur+force*.03*(1.-core);
 return q*vec2(1./aspect,-1.)*(1.79*min(1.,aspect/1.14)*3.65/(3.65-height));
}
`;
   const coat=program(project+`
attribute vec4 relief;
varying vec2 point;
varying vec3 normal;
varying float depth;
void main(){
 point=xy;normal=normalize(vec3(relief.zw,1.));depth=relief.x;
 gl_Position=vec4(project(xy,depth,relief.y),0.,1.);
}`,common+`
uniform sampler2D photo;
uniform vec3 illuminate;
varying vec2 point;
varying vec3 normal;
varying float depth;
void main(){
 vec2 p=point;
 vec2 eye=p.x<0.?vec2(-.138,-.047):vec2(.128,-.038);
 vec2 radius=vec2(.056,.045);
 vec2 d=(p-eye)/radius,dir=motion.xy*vec2(1.,-1.);
 float dist=length(d),blink=smoothstep(.01,1.,pose.w);
 vec2 gaze=dir*(1.-smoothstep(.26,1.05,dist))*.32;
 vec2 uv=(p+vec2(0.,.058)-gaze)/.81+.5;
 vec4 base=texture2D(photo,uv);
 vec3 color=base.rgb;
 if(dist<1.30){
  float mask=1.-smoothstep(.93,1.28,dist);
  float curve=.16-.30*d.x*d.x-.25*hand.z*(1.-d.x*d.x);
  float aperture=(1.-blink)*1.55;
  float eyelid=smoothstep(-.05,.025,abs(d.y-curve)-aperture);
  vec2 lid=(eye+vec2(0.,.058))/.81+.5+vec2(d.x*radius.x/1.5,0.);
  vec3 upper=texture2D(photo,lid+vec2(0.,radius.y*(-1.41+.39*d.y))).rgb;
  vec3 lower=texture2D(photo,lid+vec2(0.,radius.y*(1.48+.32*d.y))).rgb;
  float lash=abs(d.y-curve+aperture);
  vec3 fur=mix(upper,lower,smoothstep(-.08,.12,d.y-curve))*(1.-.55*exp(-lash*5.));
  color=mix(color,fur,mask*eyelid);
  color=mix(color,vec3(.09,.045,.04),mask*(1.-smoothstep(.014,.097,lash))*blink);
  float glint=bump(d-vec2(-.22,-.24)-dir*6.,vec2(.069,.079));
  vec2 iris=d-dir*5.;
  float halo=exp(-abs(length(iris)-.61)*17.);
  vec3 caustic=vec3(.24,.64,.91)*halo*smoothstep(.05,.65,iris.y);
  caustic+=vec3(.89,.94,1.)*bump(iris+vec2(.26,.19),vec2(.115,.044));
  caustic+=vec3(.64,.86,1.)*bump(iris-vec2(.13,-.26),vec2(.033,.054));
  color+=(vec3(.53,.77,1.)*glint+caustic*.46)*(1.-blink);
 }
 vec2 lip=p-vec2(0.,.185);
 float jaw=frame.w;
 if(abs(lip.x)<.129&&abs(lip.y)<.111&&jaw>.001){
  float width=(.042+.021*jaw+.010*motion.w)*(1.-.15*speech.x);
  float x=lip.x/max(width,.025),xx=x*x,bell=sqrt(max(0.,1.-xx));
  float yMid=.022*jaw+.0052*(1.-exp(-xx*7.))-.012*jaw*min(1.,xx);
  float h=(.034+.005*speech.x-.004*speech.z)*jaw*(1.-.23*min(1.,xx));
  float edge=max(abs(lip.y-yMid)-h*bell,(abs(x)-1.)*width);
  float y=clamp(.5+.5*(lip.y-yMid)/max(h,.001),0.,1.);
  vec3 inner=mix(vec3(.072,.025,.031),vec3(.325,.087,.12),smoothstep(.20,.87,y));
  float tip=.75-.095*speech.w+.22*xx-.014*sin(x*3.);
  vec3 pink=mix(vec3(.42,.105,.128),vec3(.736,.315,.346),smoothstep(.0,.25,y-tip));
  pink*=1.-.17*exp(-xx*63.);
  inner=mix(inner,pink,smoothstep(tip-.107,tip+.084,y)*smoothstep(.21,.78,jaw));
  inner*=.59+.41*smoothstep(.0,.58,bell);
  float activeJaw=smoothstep(.0,.22,jaw);
  color*=1.-.16*activeJaw*bump(vec2(lip.x,lip.y-yMid-h*bell),vec2(.064,.013));
  color*=1.-activeJaw*.27*exp(-abs(edge)*121.);
  color=mix(color,inner,(1.-smoothstep(-.0049,.0049,edge))*activeJaw);
 }
 float rim=pow(max(0.,1.-normal.z),2.);
 float light=dot(normal,normalize(vec3(-.45+.35*sin(frame.y),-.65,1.)));
 vec3 side=mix(vec3(.32,.69,1.),vec3(1.,.52,.26),smoothstep(-.25,.25,p.x));
 color*=1.+.15*(light-.7)+.047*motion.z;
 color+=side*(rim*.24+.035*hand.w*exp(-abs(depth-.16)*20.));
 if(illuminate.z>.001){
  vec3 key=illuminate.x<1.5?vec3(.69,.52,1.):illuminate.x<2.5?vec3(1.,.80,.34):illuminate.x<3.5?vec3(1.,.42,.13):vec3(.68,.87,1.);
  float signKey=illuminate.y;
  float facing=dot(normal,normalize(vec3(signKey,-.57,.10)));
  vec3 fill=mix(vec3(.74,.81,1.),key,clamp(.47+.45*facing,0.,1.));
  float contour=smoothstep(.195,.376,length(p-vec2(0.,.021)));
  float glow=.08+.88*smoothstep(.08,.41,p.x*signKey-.34*p.y);
  vec3 lit=color*(.46+.58*fill)+.028*key;
  lit+=key*(.074+.48*contour)*glow;
  vec3 hot=max(vec3(0.),lit-.86);
  lit-=hot*hot/(hot+.18);
  lit+=key*.19*glow*(1.-blink)*bump(d+vec2(-signKey*.41,.15),vec2(.164,.26));
  color=mix(color,lit,illuminate.z);
 }
 gl_FragColor=vec4(color,base.a);
}`);
   // A jittered surface of luminous particles. The vertex pass runs on
   // the GPU. Keep the buffers static while the face deforms.
   const lights=program(project+`
attribute vec3 scatter;
uniform float fade;
varying vec3 tint;
void main(){
 vec2 p=xy*vec2(max(1.14,frame.x)*1.26,1.24);
 float amount=smoothstep(.22,.445,length(p)),side=smoothstep(-.39,.39,p.x);
 float r=scatter.x,row=scatter.y,n=scatter.z,t=frame.y;
 float freq=9.*p.x+1.72*t+row*.017;
 p.y+=amount*(.046+.026*motion.z)*sin(freq+p.y*6.);
 p.x+=amount*.016*cos(13.*p.y+t);
 float mass=1.-smoothstep(.12,1.24,length((p-vec2(0.,.046))/vec2(.395,.347)));
 vec2 screen=project(p,.291*mass+amount*(.075*sin(freq)+.09*n),mass);
 float unit=.90*min(1.,frame.x/1.03);
 vec2 pos=screen*vec2(frame.x,1.)/unit;
 float flare=pow(.5+.5*sin(row*.69+p.x*9.-t),12.);
 float strand=pow(.5+.5*cos(3.*p.x+t*.31+row*.44),8.);
 vec3 glow=mix(vec3(.18,.64,1.),vec3(1.,.48,.25),clamp(side+.35*sin(row*.31),0.,1.));
 float alpha=amount*(1.-smoothstep(.76,1.12,abs(screen.y)));
 tint=glow*alpha*(.013+.62*flare*strand)*(.64+motion.z*.8);
 float size=.78+1.83*r+1.3*flare;
 if(n>.997){size=5.+22.*r;tint=glow*alpha*(.023+.061*r);}
 vec2 delta=pos-contact.xy/(.54*unit);
 float d=length(delta);
 vec2 direction=delta/max(.001,d);
 float ripple=exp(-pow(abs(d-contact.w*1.38)/.095,2.)-2.45*contact.w);
 float pull=contact.z*exp(-d*d*6.8)*smoothstep(0.,.16,d);
 pos+=direction*(pull*(.057+.032*r)+ripple*.052)+vec2(-direction.y,direction.x)*(pull*(.045+.065*n));
 tint=tint*fade+vec3(1.,.60,.32)*(.03+.47*smoothstep(.46,.86,length(pos)))*(ripple*.58+pull*.43)*(.32+.68*n);
 tint*=1.-smoothstep(.94,1.14,abs(pos.y));
 gl_PointSize=max(1.,size*frame.z*(1.+.32*ripple+.24*pull));
 gl_Position=vec4(pos*unit/vec2(frame.x,1.),0.,1.);
}`,`precision highp float;
varying vec3 tint;
void main(){gl_FragColor=vec4(tint*(1.-smoothstep(.12,.5,length(gl_PointCoord-.5))),1.);}`);
   // Panoramas are drawn in screen space so the horizon never rolls
   // with the head. A transition samples the previous sky only while fading.
   const sky=program(common+`
attribute vec2 xy;
varying vec2 view;
void main(){
 view=xy*vec2(frame.x,-1.)*.5;
 gl_Position=vec4(xy,0.,1.);
}`,common+`
uniform vec3 transition;
varying vec2 view;
float random2(vec2 v){
 vec3 q=fract(v.xyx*vec3(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float smoothNoise(vec2 p){
 vec2 cell=floor(p),weight=fract(p);
 weight=weight*weight*(3.-2.*weight);
 float n0=mix(random2(cell),random2(cell+vec2(1.,0.)),weight.x);
 float n1=mix(random2(cell+vec2(0.,1.)),random2(cell+1.),weight.x);
 return mix(n0,n1,weight.y);
}
float cloud(vec2 p){
 return .57*smoothNoise(p)+.27*smoothNoise(p*2.21)+.116*smoothNoise(p*4.72)+.044*smoothNoise(p*10.53);
}
float stars(vec2 p,float size,float time){
 float seed=random2(floor(p));
 vec2 spot=.1+.8*fract(vec2(seed,13.*seed));
 float intensity=1.-smoothstep(0.,size*(.36+1.42*seed),length(fract(p)-spot));
 return intensity*(.65+.35*sin(time+21.*seed));
}
vec3 panorama(float id,vec2 p,float time){
 if(id<.5)return vec3(.007,.017,.033);
 vec3 c;
 float width=min(1.,frame.x/1.55);
 if(id<1.5){
  vec2 drift=rot(p,.51)*vec2(2.5,5.3)+vec2(.017*time,1.);
  float gas=cloud(drift+1.41*cloud(1.3*drift));
  c=vec3(.039,.083,.191)+vec3(.43,.23,.82)*gas*gas*gas;
  c+=vec3(.13,.49,.51)*pow(cloud(1.22*drift+21.),4.);
  c+=vec3(.84,.85,1.)*(stars(51.*p,.129,.97*time)+.61*stars(103.*p,.127,time));
  vec2 planet=(p-vec2(.566*width,-.30))/width;
  vec2 u=rot(planet,-.32);
  float distanceToPlanet=length(u);
  float alpha=1.-smoothstep(.108,.111,distanceToPlanet);
  float atmosphere=exp(-24.*abs(distanceToPlanet-.108));
  c+=vec3(.44,.25,.53)*atmosphere;
  vec3 bands=mix(vec3(.282,.15,.47),vec3(.92,.55,.43),clamp(.5-3.7*u.y+.11*sin(320.*u.y+2.*sin(25.*u.x)),0.,1.));
  float light=clamp(.49-6.2*u.x-3.6*u.y,0.,1.);
  c=mix(c,bands*(.24+.76*light)+vec3(.85,.65,.38)*smoothstep(.095,.110,distanceToPlanet)*light,alpha);
  float orbit=length(u*vec2(1.,5.24));
  c+=vec3(.94,.64,.51)*(1.-smoothstep(.016,.021,abs(orbit-.176)))*max(1.-alpha,step(0.,u.y))*(.45+.24*sin(654.*orbit));
 }else if(id<2.5){
  float sun=length(p+vec2(.56*width,.235));
  c=mix(vec3(.034,.15,.21),vec3(.77,.88,.59),smoothstep(-.54,.15,p.y));
  c+=vec3(1.,.78,.31)*(exp(-sun*6.8)+.51*(1.-smoothstep(.038,.044,sun)));
  float needles=.39*smoothNoise(p*131.),grain=.086*smoothNoise(p*436.);
  for(int i=0;i<4;i++){
   float k=float(i),x=p.x*(13.-2.52*k)+21.*k;
   float seed=random2(vec2(floor(x),k));
   float y=1.+(p.y-.088-k*.103+.126*sin(4.*p.x+3.*k))/(.225+k*.075+seed*.214);
   float leaves=.56+.36*fract(y*8.3+needles)+grain;
   float spine=abs(fract(x)-.5+.032*sin(1.25*time+7.*seed)*(1.-y));
   float tree=smoothstep(-.02,.02,y)*(1.-smoothstep(-.012,.012,spine-.455*leaves*y));
   vec3 evergreen=mix(vec3(.16,.39,.33),vec3(.011,.065,.071),k*.31);
   c=mix(c,evergreen,max(tree,smoothstep(.94,1.,y))*(.64+.117*k));
  }
  c+=vec3(.96,.76,.28)*.14*pow(.5+.5*cos(54.*p.x-23.*p.y+time*.18),4.)*exp(-sun*2.);
  float mist=cloud(p*vec2(2.5,9.3)+vec2(time*.029,1.));
  c+=vec3(.57,.84,.65)*mist*.36*exp(-abs(p.y-.137)*8.);
  vec2 fireflies=(p+vec2(.02*sin(time*.5),.008*time))*5.;
  c+=vec3(.94,1.,.17)*(.47*stars(fireflies,.18,time*1.4)+stars(fireflies,.029,time*1.4));
  c+=vec3(.87,1.,.29)*stars((p+vec2(.009*sin(time),.014*time))*8.,.044,time*1.29);
 }else if(id<3.5){
  vec2 sun=p+vec2(.61*width,.052);
  c=mix(vec3(.19,.13,.43),vec3(.97,.38,.34),smoothstep(-.52,.06,p.y));
  c+=vec3(1.,.68,.31)*(.7*exp(-5.*length(sun))+1.-smoothstep(.07*width,.074*width,length(sun)));
  c+=vec3(.94,.64,.61)*smoothstep(.52,.78,cloud(p*vec2(3.,16.)+vec2(.05*time,0.)))*.42;
  if(p.y>.068){
   float y=p.y-.068;
   vec2 waves=vec2(p.x*6.,3./(.046+y)+time*.32);
   float ripples=smoothNoise(2.*waves+vec2(time*.27,0.));
   float crest=.5+.5*sin(9.*waves.y+6.*ripples);
   c=mix(vec3(.26,.16,.4),vec3(.015,.24,.33),smoothstep(0.,.22,y));
   c+=.14*crest*vec3(.51,.45,.75)+vec3(1.,.48,.19)*exp(-abs(sun.x+.056*(ripples-.5))*10.)*(.6+ripples*crest);
   float sand=y-.312-.079*sin(6.*p.x+.32*time)-.015*smoothNoise(p*24.)+.022*sin(time*.98);
   c=mix(c,vec3(.49,.24,.26)+.10*smoothNoise(p*157.),smoothstep(-.015,.002,sand));
   c+=vec3(.98,.68,.56)*exp(-abs(sand)*84.);
  }
 }else{
  float glow=exp(-length(p-vec2(.48*width,-.22))*4.);
  c=mix(vec3(.018,.078,.18),vec3(.57,.81,.95),smoothstep(-.5,.20,p.y))+vec3(.88,.63,.48)*glow;
  float rock=smoothNoise(p*vec2(61.,17.)+p.y*36.);
  for(int i=0;i<3;i++){
   float k=float(i),x=p.x*5.+28.*k;
   float horizon=.055+.14*k-.21*abs(sin(x*1.76))-.105*smoothNoise(vec2(x*6.,k))-.029*smoothNoise(vec2(x*26.,k));
   float shade=.28+.58*smoothstep(-.68,.12,cos(x*3.52)+rock-.44);
   vec3 ridge=mix(vec3(.12,.24,.39),vec3(.88,.94,1.),shade*(1.-smoothstep(.015,.21,p.y-horizon+rock*.092)));
   c=mix(c,ridge*(.97-.211*k),smoothstep(-.003,.003,p.y-horizon));
  }
  c+=stars((p-vec2(.035,.12)*time)*14.,.078,.6*time)*.9+.75*stars((p-vec2(.021,.068)*time)*31.,.074,time);
 }
 return c*(1.-.44*smoothstep(.36,.75,length(p*vec2(.59,1.))));
}
void main(){
 vec2 screen=view+vec2(.055*pose.x,.034*pose.y);
 vec3 sky=panorama(transition.y,screen,frame.y);
 if(transition.z<1.)sky=mix(panorama(transition.x,screen,frame.y),sky,transition.z);
 gl_FragColor=vec4(sky,1.);
}`);
   const backdrop=buffer(new Float32Array([-1,-1,3,-1,-1,3]));
   const transition=g.getUniformLocation(sky.p,'transition');
   const illuminate=g.getUniformLocation(coat.p,'illuminate');
   // Height map defined on the eye sockets, nose bridge and muzzle. Bake
   // heights and unit gradients only once per stage, independent of the GPU.
   function mass(x,y){return 1-smooth(.12,1.24,Math.hypot(x/.395,(y-.046)/.347))}
   function height(x,y){
    x=Math.abs(x);
    return .291*mass(x,y)+.091*Math.exp(-1*(x/.083)**2-((y-.125)/.085)**2)+
      .067*Math.exp(-1*((x-.061)/.076)**2-((y-.168)/.05)**2)+
      .038*Math.exp(-1*((x-.134)/.062)**2-((y+.042)/.055)**2)
   }
   const count=128,points=new Float32Array((count+1)**2*6),triangles=new Uint16Array(count*count*6);
   let i=0,j=0;
   for(let y=0;y<=count;y++)for(let x=0;x<=count;x++){
    const px=.81*(x/count-.5),py=.81*(y/count-.5)-.058,z=height(px,py);
    points[i++]=px;points[i++]=py;points[i++]=z;points[i++]=mass(px,py);
    points[i++]=(z-height(px+.003,py))/.003;points[i++]=(z-height(px,py+.003))/.003;
    if(x<count&&y<count){
     const a=x+y*(count+1),b=a+count+1;
     triangles[j++]=a;triangles[j++]=b;triangles[j++]=a+1;
     triangles[j++]=a+1;triangles[j++]=b;triangles[j++]=b+1
    }
   }
   const surface=buffer(points),indices=buffer(triangles,g.ELEMENT_ARRAY_BUFFER);
   const dots=new Float32Array(256*128*5);
   let seed=8271;
   const jitter=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
   i=0;
   for(let y=0;y<128;y++)for(let x=0;x<256;x++){
    const r=jitter();
    dots[i++]=(x+r)/256-.5;dots[i++]=(y+jitter())/128-.5;
    dots[i++]=r;dots[i++]=y*2;dots[i++]=jitter()
   }
   const field=buffer(dots),tex=g.createTexture();
   dispose.push(()=>g.deleteTexture(tex));
   g.bindTexture(g.TEXTURE_2D,tex);
   for(const param of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,param,g.CLAMP_TO_EDGE);
   for(const param of [g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,param,g.LINEAR);
   g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,photo);
   if(g.getError()!==g.NO_ERROR){close();return}
   const faceSlot=g.getAttribLocation(coat.p,'relief'),dotSlot=g.getAttribLocation(lights.p,'scatter');
   const fade=g.getUniformLocation(lights.p,'fade');
   let jaw=0,spread=0,energy=0,round=0,shut=0,dent=0,tip=0;
   let yaw=0,pitch=0,roll=0,gazeX=0,gazeY=0,pet=0,force=0,hx=0,hy=0,pulse=0,talk=false;
   const began=performance.now();
   render=(now,dt)=>{
    const still=reduced.matches,t=still?.5:(now-began)*.001;
    const voice=now-lastLevel<145,moving=voice&&opening>.04;
    if(moving&&!talk)pulse=1;
    talk=moving;
    pulse*=Math.exp(-dt*3.2);
    const k=1-Math.exp(-dt*19),k2=1-Math.exp(-dt*38),k3=1-Math.exp(-dt*12);
    jaw=mix(jaw,voice?opening:0,1-Math.exp(-dt/(voice&&opening>jaw?.029:.05)));
    energy=mix(energy,voice?accent:0,k2);spread=mix(spread,voice?stretch:0,k2);
    round=mix(round,voice?rounding:0,k);shut=mix(shut,voice?closure:0,k);
    dent=mix(dent,voice?teeth:0,k);tip=mix(tip,voice?tongue:0,k);
    const emphasis=still?0:Math.max(pulse,energy*.64);
    hx=mix(hx,petX,k3);hy=mix(hy,petY,k3);
    pet=mix(pet,still?0:stroking?1:Math.exp(-Math.max(0,(now-lastPet)*.001-.26)*3.4),k3);
    force=mix(force,still||pointer===null?0:1,1-Math.exp(-dt*(pointer===null?6:26)));
    const fix=Math.floor(t*.67+.21*Math.sin(t*1.13)),look=Math.sin(71.71*fix),blinkTime=(t+.46*Math.sin(1.2*t))%4.07-2.03;
    const eye=1-Math.exp(-dt*24);
    gazeX=mix(gazeX,still?0:.026*look,eye);gazeY=mix(gazeY,still?0:.011*Math.cos(4.61*fix),eye);
    const relax=1-Math.exp(-dt*7.9);
    const lean=(value,cap)=>still?0:cap*Math.tanh(value/cap);
    yaw=mix(yaw,lean(.58*(.064*Math.sin(t*1.37)-.145*look)-pet*hx*.14,.29),relax);
    pitch=mix(pitch,lean(.72*(.04*Math.sin(t*2.3)-energy*.07-.035*emphasis-.067*jaw)-pet*(.105+.05*hy),.19),relax);
    roll=mix(roll,lean(.038*Math.sin(t*1.03)+.055*emphasis*Math.sin(t*3.15)+.065*Math.sin(t*4.3)*jaw+pet*(.17*hx+.035*Math.sin(t*5)),.26),relax);
    const blink=still?0:Math.max(pet*1.07,1-Math.min(1,Math.abs(blinkTime)*(blinkTime<0?14:7.4)));
    const width=canvas.width,height=canvas.height,aspect=width/height;
    g.viewport(0,0,width,height);
    g.clearColor(.007,.017,.033,1);g.clear(g.COLOR_BUFFER_BIT);
    function pass(program,b,slot,size){
     const u=program.uniforms;
     g.useProgram(program.p);
     g.uniform4f(u.frame,aspect,t,Math.max(.65,Math.min(height,width)/575)*1.65,clamp(1.23*jaw)*(1-.67*smooth(.4,.95,shut)));
     g.uniform4f(u.pose,yaw,pitch,roll,blink);
     g.uniform4f(u.motion,gazeX,gazeY,energy,spread);
     g.uniform4f(u.hand,hx,hy,pet,emphasis);
     g.uniform4f(u.speech,round,shut,dent,tip);
     g.uniform4f(u.contact,pressX,pressY,force,still?10:Math.min(10,(now-lastTouch)*.001));
     g.bindBuffer(g.ARRAY_BUFFER,b);
     g.enableVertexAttribArray(0);g.vertexAttribPointer(0,2,g.FLOAT,false,(size+2)*4,0);
     g.enableVertexAttribArray(slot);g.vertexAttribPointer(slot,size,g.FLOAT,false,(size+2)*4,8)
    }
    fadeTime=still?1:Math.min(1,fadeTime+dt*1.84);
    const blend=smooth(0,1,fadeTime),light=mix(first?1:0,second?1:0,blend);
    if(light>0){
     g.useProgram(sky.p);
     g.uniform4f(sky.uniforms.frame,aspect,t,0,0);
     g.uniform4f(sky.uniforms.pose,yaw,pitch,roll,blink);
     g.uniform3f(transition,first,second,blend);
     g.bindBuffer(g.ARRAY_BUFFER,backdrop);g.enableVertexAttribArray(0);
     g.vertexAttribPointer(0,2,g.FLOAT,false,8,0);g.drawArrays(g.TRIANGLES,0,3)
    }
    pass(coat,surface,faceSlot,4);
    const active=second||first;
    g.uniform3f(illuminate,active,active===4||active===1?1:-1,light);
    g.enable(g.BLEND);g.blendFunc(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,indices);
    g.drawElements(g.TRIANGLES,triangles.length,g.UNSIGNED_SHORT,0);
    g.disableVertexAttribArray(faceSlot);
    pass(lights,field,dotSlot,3);g.uniform1f(fade,1-.89*light);
    g.blendFunc(g.ONE,g.ONE);
    g.drawArrays(g.POINTS,0,dots.length/5);
    g.disableVertexAttribArray(dotSlot);g.disable(g.BLEND);
    if(!visible){
     if(g.getError()!==g.NO_ERROR){close();return}
     visible=true;canvas.style.opacity='1';canvas.style.pointerEvents='auto'
    }
   };
   function measure(){
    const w=face.clientWidth,h=face.clientHeight;
    if(!(w&&h))return;
    const scale=Math.min(devicePixelRatio||1,2.5,Math.sqrt(580000/(w*h)),1536/Math.max(w,h));
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    prev=0;wake()
   }
   listen(canvas,'webglcontextlost',close);
   listen(canvas,'pointerdown',e=>{
    if(pointer!==null||reduced.matches)return;
    pointer=e.pointerId;lastTouch=performance.now();
    try{canvas.setPointerCapture(pointer)}catch{}
    point(e);wake()
   });
   listen(canvas,'pointermove',point);
   for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,type,end);
   listen(document,'visibilitychange',()=>{end();if(document.hidden){cancelAnimationFrame(raf);raf=0}else{prev=0;wake()}});
   listen(reduced,'change',()=>{end();prev=0;wake()});
   face.append(canvas);
   resize=new ResizeObserver(measure);resize.observe(face);dispose.push(()=>resize.disconnect());
   measure()
  }catch{close()}
 }
 if(photo.complete)start();else listen(photo,'load',start);
 return {level,close,world}
}
