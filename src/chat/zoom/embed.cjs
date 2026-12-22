const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
module.exports=html=>{
 const end='})();\n</script>';
 if(!html.includes(end)||!html.includes('</style>'))throw Error('Missing conversation zoom host');
 const engine=read('engine.js').split("if(typeof module===")[0];
 return html.replace('</style>',()=>read('view.css')+'\n</style>')
  .replace(end,()=>';\n'+engine+'\n'+read('view.js')+'\n'+end)
};
