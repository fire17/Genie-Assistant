// Produce an opt-in same-origin PWA. Never overwrite the public site, the
// default peer connector, or the user's checkout while assembling a deployment.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

export function build(output){
  const root=path.resolve(import.meta.dirname,'../..');
  assert(output && !fs.existsSync(output),'Choose a new output directory');
  const stage=fs.mkdtempSync(path.join(os.tmpdir(),'genie-inbox-web-'));
  try{
    // Reuse the shipped renderer, asset manifest, translations and service workers.
    const files=execFileSync('git',['ls-files','-z','--','src','scripts','docs','android/app'],{cwd:root,encoding:'utf8'});
    for(const f of files.split('\0').filter(Boolean)){
      if(f.startsWith('src/github-inbox/'))continue;
      const from=path.join(root,f),to=path.join(stage,f);
      assert(fs.lstatSync(from).isFile(),f);
      fs.mkdirSync(path.dirname(to),{recursive:true});
      fs.copyFileSync(from,to,fs.constants.COPYFILE_FICLONE);
    }
    execFileSync(process.execPath,['src/chat/build.cjs'],{cwd:stage});
    const chat=path.join(stage,'src/chat');
    const site=path.join(stage,'docs');
    // Keep the reference preview and the native packagers' input unchanged.
    // Only the hosted PWA uses authenticated routes on this dedicated origin.
    let web=fs.readFileSync(path.join(site,'demo/index.html'),'utf8');
    for(const [src,dest] of [['client.js','github-pm.js'],['settings.js','github-pm-ui.js']]){
      const peer=fs.readFileSync(path.join(chat,dest),'utf8').replace(/^[ \t]+$/gm,'');
      assert(web.includes(peer),'Unexpected shared connector in '+dest);
      web=web.replace(peer,()=>fs.readFileSync(path.join(import.meta.dirname,src),'utf8'));
    }
    const peerError="l('שני הצדדים צריכים להוסיף זה את זה ולהיות מחוברים.','Both people must add each other and have Genie open.')";
    assert(web.includes(peerError),'Review the GitHub send error before building');
    web=web.replace(peerError,"l('לא ניתן לשלוח לתיבת הדואר הזו.','Couldn’t send to this inbox.')");
    createRequire(import.meta.url)(path.join(stage,'scripts/iphone.cjs'))(web);
    for(const page of ['index.html','iphone/app.html']){
      const html=fs.readFileSync(path.join(site,page),'utf8');
      assert(html.includes('Sign in with GitHub') && !html.includes('genie-pm:'));
    }
    fs.cpSync(site,output,{recursive:true,errorOnExist:true,force:false,mode:fs.constants.COPYFILE_FICLONE});
  }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
if(import.meta.main)build(process.argv[2]);
