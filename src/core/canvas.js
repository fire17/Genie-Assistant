// Translate the shared frame stream into browser graphics primitives. The
// restricted-browser fallback stays usable when the host disables WebAssembly.
const lineBlends=['source-over','screen','lighter'],linePaints=new WeakMap();
function renderGenie(c,t,fade,age,touch,inputs,cfg){
 const {p,q,e,keys}=genieCore,st=cfg.style||defaults;
 p[0]=t;p[1]=age;p[2]=touch;p[3]=cfg.elapsedMotion??age;
 p[4]=fade;p[5]=cfg.glitter??fade;p[6]=+(cfg.moving!==false);
 for(let j=0;j<2;j++){
  const z=j?inputs.ai:inputs.user,i=7+4*j;
  p[i]=z.now;p[i+1]=z.lit;p[i+2]=z.slow;p[i+3]=z.phase
 }
 for(let j=0;j<keys.length;j++)p[15+j]=st[keys[j]]??defaults[keys[j]];
 const n=e.frame();if(!n)return false;
 let paints=linePaints.get(c);
 if(!paints){paints=[];linePaints.set(c,paints)}
 c.save();c.translate(0,Y);c.lineCap=c.lineJoin='round';
 for(let i=0;i<n;){
  const op=q[i++];
  if(!op)break;
  switch(op){
   case 1:{
    const j=q[i++],len=q[i++],h=q[i++];
    if(j>1&&j!==3&&paints[j]){i+=3*len;break}
    const g=h?c.createLinearGradient(0,-h,0,h):c.createLinearGradient(0,0,390,0);
    for(let k=0;k<len;k++){
     const color=q[i++]*256+q[i++];
     g.addColorStop(q[i++],'#'+color.toString(16).padStart(8,'0'))
    }
    paints[j]=g;break
   }
   case 2:{
    c.fillStyle=paints[q[i++]];const y=q[i++],h=q[i++];
    c.globalAlpha=q[i++];c.fillRect(-1,y,392,h);break
   }
   case 3:{
    const color='#'+(q[i++]*256+q[i++]).toString(16).padStart(8,'0');
    c.globalAlpha=q[i++];gleam(c,q[i++],q[i++],q[i++],q[i++],color);break
   }
   case 4:{
    const color='#'+q[i++].toString(16).padStart(6,'0');
    c.globalAlpha=q[i++];disk(c,q[i++],q[i++],q[i++],color);break
   }
   case 5:{const h=q[i++];c.save();c.beginPath();c.rect(-1,-h,392,2*h);c.clip();break}
   case 6:c.restore();break;
   case 7:
   case 9:{
    if(op===9){c.fillStyle=paints[q[i++]];c.globalAlpha=q[i++]}
    c.beginPath();c.moveTo(0,q[i++]);
    for(let j=1;j<=260;j++)c.lineTo(j*1.5,q[i++]);
    if(op===9){
     for(let j=260;j>=0;j--)c.lineTo(j*1.5,q[i++]);
     c.closePath();c.fill()
    }
    break
   }
   case 8:c.strokeStyle=paints[q[i++]];c.globalAlpha=q[i++];c.lineWidth=q[i++];c.stroke();break;
   case 10:halo(c,q[i++],q[i++],q[i++]*.91);break;
   case 11:c.globalCompositeOperation=lineBlends[q[i++]];break;
   default:throw Error('Invalid Genie frame')
  }
 }
 c.restore();return true
}
