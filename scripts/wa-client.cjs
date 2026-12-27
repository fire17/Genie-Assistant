// Keep Android and the local desktop unchanged. Share the desktop's actual
// trusted-gesture and approval policy with the installed browser app.
const fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'../src',file),'utf8');
function patch(source,marker,value){
 if(source.split(marker).length!==2)throw Error('Expected one web WhatsApp hook: '+marker);
 return source.replace(marker,()=>value)
}
module.exports=function waClient(){
 const host=read('whatsapp/cmd/desktop/desktop.js');
 const start=host.indexOf(' // Only the bundled chat obtains this binder');
 const end=host.indexOf("   if(r.op==='answer'||r.op==='reject'){",start);
 if(start<0||end<=start)throw Error('Check desktop WhatsApp authorization hooks');
 let policy=host.slice(start,end);
 // The handset can review several destinations in a single trusted tap.
 // Reuse the same ticket protocol, one destination at a time.
 policy=patch(policy,"  const {name,...query}=r;",`  const current=forwardStep?.current||(()=>true);
  const {name,...query}=r;`);
 policy=patch(policy,'if(document.hidden||epoch!==start||!control.isConnected){',
  'if(document.hidden||epoch!==start||!control.isConnected||!current()){');
 policy=patch(policy,' function take(r){',read('iphone/forward-grant.js')+'\n function take(r){\n  if(forwardStep)return forwardStep.take(r);');
 policy=patch(policy,'let started;const requestEpoch=epoch;','');
 policy=patch(policy,"let r=JSON.parse(raw);",`let r=JSON.parse(raw);
   if(unsupported.has(r?.op))return reply({error:'unsupported'});`);
 policy=patch(policy,'Remove synced chats from this computer.','Remove synced chats from this device.');
 policy=patch(policy,'השיחות שסונכרנו יוסרו מהמחשב הזה.','השיחות שסונכרנו יוסרו מהמכשיר הזה.');
 return patch(read('iphone/wa-client.js'),'/* DESKTOP AUTHORIZATION */',policy+`
   reply(await post(r))
  }catch{reply({error:'connection'})}
 }};`)
};

// Replace the local HTTP server's media routes with short-lived blob URLs.
// The existing player revokes clip.objectURL and closes its lease on stop.
module.exports.media=function media(html){
 html=patch(html,"clip.ui.local||'/genie-audio/'+clip.token","clip.ui.local");
 html=patch(html,"if(visual&&!clip.opened)show('/genie-audio/'+token,token);",`if(!clip.objectURL){
    try{
     const blob=await window.GenieWhatsApp.mediaBlob(token,meta.size,()=>current(clip));
     if(!current(clip))return;
     clip.objectURL=URL.createObjectURL(blob)
    }catch{return fail()}
   }
   if(visual&&!clip.opened)show(clip.objectURL,token);`);
 html=patch(html,"if(el){el.onerror=null;el.pause?.();el.removeAttribute('src');",
  "if(el){el.onerror=null;el.pause?.();if(el.src)URL.revokeObjectURL(el.src);el.removeAttribute('src');");
 html=patch(html,"target.append(el);el.src='/genie-audio/'+token;feedback.hidden=true",`try{
       const blob=await window.GenieWhatsApp.mediaBlob(token,meta.size,()=>!stale());
       if(stale())return;
       target.append(el);el.src=URL.createObjectURL(blob);feedback.hidden=true
      }catch{failed();return}`);
 const save=html.match(/^ function saveDesktop\(filename,handle\)\{[\s\S]*?^ \}/m);
 if(!save)throw Error('Check desktop document export hook');
 html=patch(html,save[0],'');
 html=patch(html,'saveDesktop(filename,handle);job.handle=null;',
  'if(!await window.GenieWhatsApp.saveVisual(filename,handle,size,()=>current(token)))return;');
 html=patch(html,'saveDesktop(r.filename,handle);job.handle=null;',
  'if(!await window.GenieWhatsApp.saveVisual(r.filename,handle,r.size,busy))return;');
 return html
};
