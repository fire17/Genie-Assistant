// Exercise the actual review and upload path with a portrait fixture.
const assert=require('node:assert/strict');
module.exports=async function checkQuality({p,tray,choose,send,events}){
 const buffer=Buffer.from(await p.evaluate(()=>{
  const c=document.createElement('canvas');c.width=1080;c.height=2160;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#26b597';ctx.fillRect(0,0,c.width,c.height);
  return c.toDataURL('image/jpeg').split(',')[1]
 }),'base64');
 const image={name:'portrait.jpg',mimeType:'image/jpeg',buffer};
 const quality=tray.locator('.meQuality'),sizes=tray.locator('.meResolution');
 for(const smaller of [true,false]){
  await choose(image);await quality.waitFor();
  assert.equal(await quality.textContent(),'HD');
  await quality.click();
  assert.deepEqual(await sizes.locator('bdi').allTextContents(),['800 × 1600','1080 × 2160']);
  await sizes.first().click();assert.equal(await quality.textContent(),'SD');
  if(!smaller){await quality.click();await sizes.last().click()}
  await send.click();await tray.waitFor({state:'hidden'});
  const result=(await events('upload')).at(-1);
  assert.deepEqual([result.width,result.height],smaller?[800,1600]:[1080,2160]);
  assert.equal(result.mime,'image/jpeg');
  assert(result.thumbnail)
 }
}
