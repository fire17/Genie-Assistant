// Exercise the app-frame policy without a device, media, accounts or transport.
const {readFileSync}=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=readFileSync(require.resolve('../app/device-dev.js'),'utf8');
const policy=source.slice(source.indexOf(' function canFrame()'),source.indexOf(' window.genieDeviceDevCanFrame='));
const check=new vm.Script(policy+'\ncanFrame()');
function allowed(change={}){
 const hidden={hidden:true};
 return check.runInNewContext({
  windowMode:true,state:'active',bar:{dataset:{mode:'window'},isConnected:true},
  document:{hidden:false,hasFocus:()=>true,querySelector:()=>null,querySelectorAll:()=>[]},
  stage:{matches:x=>x==='.in-chat'},devicePage:'ready',glass:{dataset:{page:'chat'}},
  window:{geniePrivacy:{incognito:()=>false}},by:()=>hidden,chatInfo:hidden,
  voiceNote:false,call:false,floatLayer:hidden,...change
 })
}
assert.equal(allowed(),true);
for(const scope of [
 {windowMode:false},{state:'waiting'},{bar:{dataset:{mode:'layout'},isConnected:true}},
 {bar:{dataset:{mode:'window'},isConnected:false}},{document:{hidden:true}},{document:{hasFocus:()=>false}},
 {window:{}},{window:{geniePrivacy:{incognito:()=>true}}},
 {window:{geniePrivacy:{incognito:()=>false},waPlayback:{privateClip:()=>true}}},
 {devicePage:'setup'},{stage:{matches:()=>true}},{glass:{inert:true}},{call:true},{voiceNote:true},
 {chatInfo:{hidden:false,querySelector:()=>null}},
 {document:{hasFocus:()=>true,querySelector:()=>true}},
 {document:{hasFocus:()=>true,querySelector:()=>null,querySelectorAll:()=>[{getClientRects:()=>[1]}]}}
])assert.equal(allowed(scope),false);
console.log('Genie window sharing policy passed');
