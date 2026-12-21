// Intercept all network traffic. Exercise the shared inbox, workspace and
// the actual ephemeral consent frame with a synthetic Google popup and data.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const origin='https://test.invalid',official='https://accounts.google.com/gsi/client';
const client='123456-test.apps.googleusercontent.com';
const root=read('docs/index.html');
const built=root.includes('const browserGoogle=');
// Also support exercising just the transform before a full shell rebuild.
assert(built||process.env.GENIE_TEST_GOOGLE_TRANSFORM==='1','Rebuild the iPhone PWA before testing its published Google integration');
const html=built?root:require('./iphone-google.cjs')(root)
 .replace('connect-src ',"connect-src https://gmail.googleapis.com https://www.googleapis.com ");
const css=read('docs/iphone/app.css')+(built?'':'\n'+read('src/iphone/google/access.css')+'\n'+read('src/iphone/workspace/workspace.css'));
const asset=file=>read((built?'docs/iphone/':'src/iphone/google/')+file);
function google(){
 window.google={accounts:{oauth2:{initTokenClient(config){
  const {scope,include_granted_scopes,client_id}=config;
  return {requestAccessToken(){
   parent.grantRequests.push({scope,include_granted_scopes,client_id});
   if(parent.answer==='closed')return config.error_callback({type:'popup_closed'});
   if(parent.answer==='denied')return config.callback({error:'access_denied'});
   const grant={scope,access_token:'fixture-'+scope.split('/').at(-1),expires_in:3600,token_type:'Bearer'};
   if(parent.answer==='extra')grant.scope+=' openid';
   config.callback(grant)
  }}
 }}}}
}
async function check(browser){
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
  locale:'en-US',serviceWorkers:'block',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
 const errors=[],requests=[];
 page.setDefaultTimeout(12000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.routeWebSocket('**/*',socket=>{errors.push('Unexpected socket');socket.close()});
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.href==='https://foreign.invalid/')return route.fulfill({contentType:'text/html',
   body:'<iframe id="browserGoogleFrame" src="'+origin+'/iphone/google-auth.html"></iframe>'});
  if(url.origin===origin){
   if(p==='/')return route.fulfill({contentType:'text/html',body:html});
   if(p==='/iphone/app.css')return route.fulfill({contentType:'text/css',body:css});
   if(p==='/iphone/google-auth.html')return route.fulfill({contentType:'text/html',body:asset('google-auth.html')});
   if(p==='/iphone/google-auth.js')return route.fulfill({contentType:'application/javascript',body:asset('google-auth.js')});
   return route.abort()
  }
  if(url.href===official){
   requests.push('script');
   return route.fulfill({contentType:'application/javascript',body:'('+google+')()'})
  }
  if(!['https://gmail.googleapis.com','https://www.googleapis.com'].includes(url.origin))return route.abort();
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, cache-control, pragma','Access-Control-Allow-Methods':'GET, OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
  const token=p.startsWith('/gmail/')?'gmail.readonly':p.startsWith('/calendar/')?'calendar.events.readonly':'drive.metadata.readonly';
  if(req.method()!=='GET'||req.headers().authorization!=='Bearer fixture-'+token||url.href.includes('fixture-')){
   errors.push('Unexpected Google request');return route.abort()
  }
  requests.push(p);
  const respond=json=>route.fulfill({headers,json});
  if(p==='/gmail/v1/users/me/profile')return respond({emailAddress:'reader@example.invalid'});
  if(p==='/gmail/v1/users/me/threads')return respond({threads:[{id:url.searchParams.has('q')?'b':'a'}]});
  if(/^\/gmail\/v1\/users\/me\/threads\/[ab]$/.test(p)){
   const id=p.at(-1),subject=id==='b'?'Searched letter':'Inbox letter';
   const payload={headers:[{name:'From',value:'sender@example.invalid'},{name:'Subject',value:subject}]};
   if(url.searchParams.get('format')==='full'){
    payload.mimeType='text/plain';
    payload.body={data:Buffer.from('Plain letter '+id+' שלום').toString('base64url')}
   }
   return respond({id,messages:[{id,internalDate:String(Date.now()),labelIds:['INBOX','UNREAD'],snippet:'Test preview',payload}]})
  }
  if(p==='/calendar/v3/calendars/primary/events')return respond({items:[{id:'event',summary:'Test event',
   start:{dateTime:new Date().toISOString()},end:{dateTime:new Date(Date.now()+3600000).toISOString()}}]});
  if(p==='/drive/v3/files')return respond({files:[{id:'file',name:'Test file',mimeType:'text/plain'}]});
  errors.push('Unexpected Google resource');return route.abort()
 });
 await page.addInitScript(()=>{
  if(window.top!==window)return;
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1');
  window.grantRequests=[]
 });
 const channels=async()=>{
  await page.locator('#inboxMore').tap();
  await page.locator('#menu').getByText('Channels and connections',{exact:true}).tap()
 };
 const gmail=page.locator('.feedItem[data-provider=gmail]');
 const action=id=>page.locator('[data-gmail-options] [data-gmail-action='+id+']');
 const connect=page.locator('#browserGoogleConnect');
 const workspace=id=>page.locator('[data-workspace='+id+']');
 const ready=()=>page.locator('#browserGoogleConnect:enabled').waitFor();
 const closed=()=>page.locator('#browserGoogleAccess').waitFor({state:'detached'});
 try{
  await page.goto('https://foreign.invalid/');
  await page.goto(origin+'/iphone/google-auth.html');
  await page.goto(origin+'/');
  await page.locator('.iphoneWelcome').waitFor();
  await channels();await gmail.tap();
  await action('connect').tap();
  assert.equal(await page.locator('#browserGoogleOrigin').innerText(),origin);
  const input=page.locator('#browserGoogleClient');
  await input.fill('invalid');
  assert.ok(await connect.isDisabled());
  assert.deepEqual(requests,[]);
  await input.fill(client);await ready();
  await connect.evaluate(b=>b.click());
  assert.deepEqual(await page.evaluate(()=>grantRequests),[]);
  await page.locator('#browserGoogleCancel').tap();await closed();
  for(const answer of ['closed','denied','extra']){
   await page.evaluate(a=>{window.answer=a},answer);
   await action('connect').tap();
   await input.fill(client);await ready();await connect.tap();await closed()
  }
  assert.ok(requests.every(x=>x==='script'));
  await page.evaluate(()=>{window.answer='ok';window.grantRequests=[]});
  await action('connect').tap();await input.fill(client);await ready();await connect.tap();await closed();
  const letter=page.locator('#contacts').getByText('Inbox letter',{exact:true});
  await letter.waitFor();
  assert.equal(await page.evaluate(()=>window.genieProviders.gmail.paired()),true);
  assert.equal(await page.evaluate(async()=>(await window.genieProviders.gmail.request('list')).error),'scope');
  await letter.tap();
  await page.locator('#history').getByText('Plain letter a שלום').waitFor();
  assert.equal(await page.locator('#draft').isEditable(),false);
  await page.locator('#leaveRoom').tap();
  await channels();await gmail.tap();await action('search').tap();
  const search=page.locator('[data-gmail-search]');
  const before=requests.length;
  await search.locator('input').fill('is:unread');
  assert.equal(requests.length,before);
  await search.getByRole('button',{name:'Search',exact:true}).tap();
  await search.getByText('Searched letter',{exact:true}).tap();
  await page.locator('#history').getByText('Plain letter b שלום').waitFor();
  await page.locator('#leaveRoom').tap();
  await channels();
  for(const [kind,name] of [['calendar','Test event'],['drive','Test file']]){
   await workspace(kind).tap();await ready();
   assert.equal(await input.inputValue(),client);
   await connect.tap();await closed();
   await page.locator('.gwResults').getByText(name).waitFor();
   await page.locator('.gwDisconnect').tap();
   assert.equal(await page.evaluate(()=>window.genieProviders.gmail.paired()),true)
  }
  const scopes=['gmail.readonly','calendar.events.readonly','drive.metadata.readonly'];
  assert.deepEqual(await page.evaluate(()=>grantRequests),scopes.map(s=>({
   scope:'https://www.googleapis.com/auth/'+s,include_granted_scopes:false,client_id:client
  })));
  await gmail.tap();await action('disconnect').tap();
  await action('disconnect').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.genieProviders.gmail.paired()),false);
  assert.equal(await page.locator('#contacts').getByText('Inbox letter').count(),0);
  assert.equal(await page.locator('#browserGoogleFrame').count(),0);
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage])),
   /fixture-|Inbox letter|Plain letter|Searched letter|@example\.invalid|Test event|Test file/);
  assert.deepEqual(errors,[]);
  console.log('Direct browser Google consent, Inbox, search, Calendar, Drive and disconnect passed')
 }finally{if(errors.length)console.error(errors);await page.close()}
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await check(browser)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
