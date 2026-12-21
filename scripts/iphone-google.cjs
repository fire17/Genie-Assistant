// Derive the on-device account controls from the shared mobile feed. None
// of the native bridge, grant, workspace or peer requests are exposed on window.
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8').trim();
module.exports=function iphoneGoogle(app){
 function patch(marker,value){
  if(!marker||app.split(marker).length!==2)throw Error('Check iPhone Google hook: '+marker?.slice(0,45));
  app=app.replace(marker,()=>value)
 }
 const native=read('chat/gmail');
 const find=native.match(/^ function find\(body,option,select\)\{[\s\S]*?^ \}/m)?.[0];
 const search=app.match(/^  const gmail=window\.geniePhoneGmail;\n[\s\S]*?^   \}\);/m)?.[0];
 if(!find||!search)throw Error('Check shared Gmail search UI');
 const deps=['iphone/google/access','iphone/google/gmail','iphone/workspace/workspace'].map(read).join('\n');
 const ui=read('iphone/google/connect')
  .replace('const browserGoogle=(()=>{',()=> 'const browserGoogle=(()=>{\n'+deps)
  .replace(' GOOGLE_FIND',()=>find);
 patch(native,ui);
 const dispatch="if(id!=='sms')return await driver(id).request(op,data)";
 patch(dispatch,"if(id==='gmail')return await browserGoogle.request(op,data);\n   "+dispatch);
 const anchor="const adapter=driver(id);\n   if(id==='github'){";
 patch(anchor,"const adapter=driver(id);\n"+
  "   if(id==='gmail'){\n"+
  "    option(body,id,labels[id],browserGoogle.detail(),()=>browserGoogle.manage(panel,option,()=>sources('gmail'),gmailSearch));\n"+
  "    continue\n"+
  "   }\n"+
  "   if(id==='github'){");
 patch(search,[
  "  function gmailSearch(body){",
  search.replace('window.geniePhoneGmail','browserGoogle').replace('if(gmail?.searchable())option(', 'if(gmail.searchable())option(')
   .replace(/\);$/,").dataset.gmailAction='search';"),
  "  }",
  "  gmailSearch(body);",
  "  lineArt.googleCalendar='M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16m-12 4h1m3 0h1m3 0h1m-9 3h1m3 0h1';",
  "  lineArt.googleDrive='M9 3h6l7 12-3 6H5l-3-6ZM9 3l7 12m-10 6 9-18M9 15h13';",
  "  for(const type of ['calendar','drive']){",
  "   const calendar=type==='calendar';",
  "   const item=option(body,null,calendar?l('יומן Google','Google Calendar'):'Google Drive',",
  "    calendar?l('היומן הראשי · קריאה בלבד','Primary calendar · Read only'):l('שמות ופרטי קבצים · קריאה בלבד','File names and details · Read only'),",
  "    ()=>browserGoogle.openWorkspace(type,()=>sources()));",
  "   item.dataset.workspace=type;",
  "   item.prepend(iconEl(calendar?'googleCalendar':'googleDrive','feedMark'))",
  "  }"
 ].join('\n'));
 return app
};
