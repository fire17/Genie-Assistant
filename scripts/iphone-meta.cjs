// The Android Meta session belongs to its native sign-in activity. The
// browser exposes an explicit external destination, never a pretend driver.
module.exports=function iphoneMeta(app){
 const row='option(body,id,labels[id],adapter?meta.detail(id):missing,adapter?.open);';
 if(app.split(row).length!==2)throw Error('Check Meta connection rows');
 return app.replace(row,`if(adapter){
     option(body,id,labels[id],meta.detail(id),adapter.open)
    }else{
     const facebook=id==='messenger';
     const url=facebook?'https://www.facebook.com/messages/':'https://www.instagram.com/direct/inbox/';
     const detail=facebook?
      l('פתיחת הודעות בפייסבוק ↗ · ללא סנכרון עם ג׳יני','Open Facebook inbox ↗ · No sync with Genie'):
      l('פתיחת הודעות באינסטגרם ↗ · ללא סנכרון עם ג׳יני','Open Instagram inbox ↗ · No sync with Genie');
     // option() accepts only trusted events on a mounted panel. Nothing
     // from the active chat, account or page URL is sent to the provider.
     const link=option(body,id,labels[id],detail,()=>{
      if(!document.hidden)window.open(url,'_blank','noopener,noreferrer')
     });
     link.setAttribute('role','link');
     link.querySelector('.feedMark').setAttribute('aria-hidden','true')
    }`)
};
