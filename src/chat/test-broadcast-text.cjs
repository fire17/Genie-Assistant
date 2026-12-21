const {test}=require('node:test'),assert=require('node:assert/strict');
const B=new Function(require('node:fs').readFileSync(__dirname+'/broadcast-text.js','utf8')+'\nreturn broadcastText')();
const render=(s,form,style='auto')=>B.render(s,{name:'גל',form,style});
test('names never select pronouns, address forms include Hebrew plurals and neutral',()=>{
 assert.equal(B.first('🌟 דנה כהן 💜'),'דנה');
 assert.equal(B.first('15550100001'),'');
 assert.equal(B.first('test@example.invalid'),'');
 assert.equal(render('היי, תוכל להגיע מחר?'),'שלום גל, אפשר להגיע מחר?');
 assert.equal(render('אתה יכול להגיע?','f'),'שלום גל, את יכולה להגיע?');
 assert.equal(render('את יכולה להגיע?','m'),'שלום גל, אתה יכול להגיע?');
 assert.equal(render('אתה מוזמן!','mixed'),'שלום גל, אתם מוזמנים!');
 assert.equal(render('אתם מגיעים?','women'),'שלום גל, אתן מגיעות?');
 assert.equal(render('{name} — {subject}, {object}, {possessive}','f'),'גל — she, her, her');
 assert.equal(render('{name} — {subject}, {object}, {possessive}','neutral'),'גל — they, them, their')
});
test('keep object markers, quotes, URLs, exact overrides and literal names',()=>{
 assert.equal(render('את מי ראית? "תוכל להגיע" https://example.invalid/תוכל','f','short'),'גל, את מי ראית? "תוכל להגיע" https://example.invalid/תוכל');
 assert.equal(B.render('תוכל להגיע',{name:'{object}',form:'f'}, {},false),'שלום {object}, תוכל להגיע')
});
test('history only produces fixed labels and tone, never raw text',()=>{
 const h=B.hints([{mine:true,kind:'text',text:'Dear test secret project'}, {once:true,text:'meeting'}, {kind:'file',text:'trip'}]);
 assert.deepEqual(h,{found:true,style:'formal',topic:['הפרויקט','the project']});
 assert.equal(B.render('What time?',{name:'Sam',style:'auto'},h),'Dear Sam,\nFollowing up on the project — What time?');
 assert.equal(B.render('What time?',{name:'Sam',style:'warm'}),'Hey Sam 😊\nWhat time?')
});
