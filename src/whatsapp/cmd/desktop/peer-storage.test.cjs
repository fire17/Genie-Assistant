const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('desktop peer storage preserves operation order through unlink and rejects unavailable reads',async()=>{
 const window={addEventListener(){}},token='a'.repeat(64),requests=[];
 let release;
 const wait=new Promise(resolve=>{release=resolve});
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,location:{hash:'#'+token},history:{replaceState(){}},
  document:{head:{append(){}},createElement:()=>({})},sessionStorage:{setItem(){}},setInterval(){},
  fetch:async(path,init)=>{
   assert.equal(path,'/peer-storage');
   assert.equal(init.method,'POST');
   assert.equal(init.headers['X-Genie-Session'],token);
   requests.push(JSON.parse(init.body));
   if(requests.length===1)await wait;
   return {ok:requests.length!==3,json:async()=>requests.length===4?[]:null}
  }
 });
 const {item}=window.geniePeerStorage,key='p:'+'b'.repeat(64),p={posts:[]};
 const save=item(key,p),unlink=item(key,null);
 p.posts.push('later');
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,[{key,value:{posts:[]}}]);
 release();
 await Promise.all([save,unlink]);
 await assert.rejects(item('contacts'),/Unavailable/);
 assert.deepEqual(await item('contacts'),[]);
 assert.deepEqual(requests.slice(1),[{key,value:null},{key:'contacts'},{key:'contacts'}])
});
