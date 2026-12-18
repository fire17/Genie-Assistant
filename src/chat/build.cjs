const fs=require('fs'),file=name=>fs.readFileSync(__dirname+'/'+(['writer.js','language.js','compose-trace.js'].includes(name)?'../composer/engine/':'')+name,'utf8');
const b=name=>fs.readFileSync(__dirname+'/'+name).toString('base64');
function build(localLinks='[]'){
let template=file('shell.html').replace(' <p id="hint"',()=>file('reports.html')+' <p id="hint"');
const stage=template.slice(template.indexOf(' <div id="stage"'),template.indexOf(' <footer>'));
const newStage=stage.replace('  <canvas','  <div id="home"><img id="upper" alt="" src="data:image/webp;base64,FULL_SCREEN"><img id="lower" alt="" src="data:image/webp;base64,WALLPAPER">\n'+
 file('phone.html').replace('COMPOSE_VIEWS',()=>file('composer.html')).replace('UTILITY_VIEWS',()=>file('daily.html')).replace('DOCK_VIEWS',()=>file('dock.html'))+'\n  <canvas id="voiceStrip"');
template=template.replace(stage,'').replace(' <header>',()=>newStage+'\n <section id="studio">\n <header>')
.replace('</header>',()=>file('open.html')+'</header>\n'+file('actions.html'))
.replace('</main>',()=>'</section>\n'+file('editor.html')+'</main>'+file('more.html'))
.replace('נימה · Realtime 2.1','ג׳יני · פעולות ושיחות')
.replace('</style>',()=>file('editor.css')+'\n'+file('phone.css')+'\n'+file('messages.css')+'\n'+file('reports.css')+'\n'+file('dock.css')+file('calls.css')+file('wishes.css')+file('daily.css')+file('schedule.css')+file('weather.css')+file('compact-clocks.css')+file('float.css')+file('widget.css')+file('expand.css')+file('alarm.css')+file('planner.css')+file('preferences.css')+file('thread.css')+file('composer.css')+file('more.css')+file('whatsapp.css')+file('incoming.css')+file('find.css')+file('channels.css')+file('groups.css')+file('group-create.css')+file('conference.css')+file('upload.css')+file('documents.css')+file('reactions.css')+file('quotes.css')+file('selection.css')+file('receipts.css')+file('stickers.css')+file('polls.css')+file('updates.css')+file('format.css')+file('emoji.css').replace('EMOJI_FONT',()=>b('emoji.woff2'))+'/*'+file('emoji-license.txt')+'*/'+'\n</style>');
let js=file('control.js').replace('EDITOR_CONTROLS',()=>file('editor.js')).replace('WAKE_CONTROLS',()=>file('handsfree.js').replace('REPORT_JS',()=>file('reports.js')));
const photos=Object.fromEntries('maya yonatan daniel noa tamar dad ella trip family sun'.split(' ').map(name=>[name,'data:image/jpeg;base64,'+b('photos/'+name+'.jpg')]));
const media=Object.fromEntries(['opal1.jpg','opal2.jpg','opal3.jpg','poster.jpg','opal.mp4'].map(name=>[name,'data:'+(name.endsWith('.mp4')?'video/mp4':'image/jpeg')+';base64,'+b('media/'+name)]));
const dockCode=file('dock.js').replace('WISH_UI',()=>file('wishes.js').replace('WISH_MEDIA',()=>JSON.stringify(media)).replace('DINNER_ART',()=>file('dinner.svg').trim())).replace('CALL_UI',()=>file('calls.js')+'\n'+file('thread.js')+'\n'+file('notes.js'));
let html=template.replace('DRAW_JS',()=>require('../core/embed.cjs')+file('draw.js')+'\n'+file('../core/canvas.js')).replace('INTERACTION_JS',()=>js+'\n'+file('messages.js').replace('LINKED_FORMATTER',()=>file('format.js')).replace('EMOJI_PICKER',()=>file('emoji.js').replace('EMOJI_CATALOG',()=>file('emoji-data.json'))).replace('SELECTION_ACTIONS',()=>file('selection.js').replace('REACTION_ROSTER',()=>file('reactions.js'))).replace('DOCK_LOGIC',()=>dockCode).replace('PHOTO_SOURCES',()=>JSON.stringify(photos))+'\n'+file('routes.js')+'\n'+file('writer.js')+'\n'+file('language.js')+file('voice-extras.js')+'\n'+file('compose-trace.js')+'\n'+file('daily.js')+'\n'+file('schedule.js').replace('ALARM_DESIGNER',()=>file('alarm.js')+'\n'+file('planner.js'))+'\n'+file('weather.js')+'\n'+file('preferences.js')+'\n'+file('actions.js')+'\n'+file('float.js')+'\n'+file('widget.js')+'\n'+file('expand.js')+'\n'+file('snapshot.js')+'\n'+file('composer.js')+'\n'+file('more.js').replace('LIBRARY_LOCAL',()=>localLinks)+'\n'+file('receipts.js')+'\n'+file('playback.js')+'\n'+file('whatsapp.js').replace('QUOTE_JUMPS',()=>file('quotes.js')).replace('STICKER_SHELF',()=>file('stickers.js')).replace('STATUS_VIEW',()=>file('updates.js')).replace('POLL_SURFACE',()=>file('polls.js')).replace('CONTACTS_SURFACE',()=>file('contacts.js')).replace('CHANNELS_SURFACE',()=>file('channels.js')).replace('FIND_SURFACE',()=>file('find.js')).replace('INCOMING_SURFACE',()=>file('incoming.js')).replace('CONFERENCE_VIEW',()=>file('conference.js')).replace('GROUP_SURFACE',()=>file('groups.js')).replace('NEW_GROUP_VIEW',()=>file('group-create.js'))+'\n'+file('upload.js')+'\n'+file('documents.js'))
.replace('FULL_SCREEN',b('../home.webp')).replace('WALLPAPER',b('../duplex/backdrop.webp'));
for(const locale of ['hebrew','latin'])html=html.replace('HEEBO_'+locale,b('../heebo/files/heebo-'+locale+'-wght-normal.woff2'));
for(const name of ['question','answer','backchannel'])html=html.replace(name.toUpperCase()+'_AUDIO',b('../duplex/'+name+'.mp3'));
html=html.replaceAll('נימה','ג׳יני').replace('LIBRARY_DATA',()=>file('library.json'));
new Function(html.split('<script>')[1].split('</script>')[0]);
return html;
}
module.exports=build;
if(require.main===module)require('../../scripts/pages.cjs')(build());
