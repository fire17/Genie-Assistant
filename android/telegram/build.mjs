import {build} from 'esbuild';
import {readFileSync,appendFileSync} from 'node:fs';
// Only for private distributions. These application values are extractable
// from the APK and must never be a user's login credentials or session.
const {GENIE_TELEGRAM_API_ID:id,GENIE_TELEGRAM_API_HASH:hash}=process.env;
if((id||hash)&&(!/^[1-9]\d{0,9}$/.test(id)||+id>2147483647||!/^[\da-f]{32}$/i.test(hash))){
 throw new Error('Both Telegram application settings must be valid or both omitted');
}
await build({
 entryPoints:['client.js'],outfile:'telegram.js',format:'esm',target:'chrome100',
 bundle:true,minify:true,platform:'browser',loader:{'.wasm':'binary'},drop:['console'],
 define:{TELEGRAM_APP:JSON.stringify(id?{apiId:+id,apiHash:hash.toLowerCase()}:null)}
});
// Keep the runtime dependency notices in the packaged asset.
for(const name of ['@mtcute/web','@mtcute/core','@mtcute/wasm','@mtcute/tl-runtime','@mtcute/file-id',
 '@fuman/net','@fuman/utils','@fuman/io','long','qr']){
 const license=readFileSync('node_modules/'+name+(name==='qr'?'/LICENSE-MIT':'/LICENSE'),'utf8');
 appendFileSync('telegram.js','\n/*! '+name+'\n'+license.replaceAll('*/','* /')+' */\n');
}
