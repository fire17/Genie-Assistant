const fs=require('fs'),file=name=>fs.readFileSync(__dirname+'/'+(['writer.js','language.js','compose-trace.js'].includes(name)?'../composer/engine/':'')+name,'utf8');
const b=name=>fs.readFileSync(__dirname+'/'+name).toString('base64');
function bundledReleases(){
 const notes=JSON.parse(file('releases.json'));
 if(!Array.isArray(notes)||!notes.length)throw Error('Expected a release history');
 for(const [i,n] of notes.entries()){
  if(!Number.isSafeInteger(n.version)||n.version<1||i&&notes[i-1].version<=n.version)
   throw Error('Releases must have distinct descending build numbers');
  for(const locale of ['he','en']){
   const changes=n.changes?.[locale];
   if(!Array.isArray(changes)||!changes.length||![n.title?.[locale],...changes].every(t=>typeof t==='string'&&t.trim()))
    throw Error('Missing release notes for '+n.version+' in '+locale);
  }
 }
 return JSON.stringify(notes).replace(/</g,'\\u003c')
}
function build(localLinks='[]'){
let template=file('shell.html').replace(' <p id="hint"',()=>file('reports.html')+' <p id="hint"');
const stage=template.slice(template.indexOf(' <div id="stage"'),template.indexOf(' <footer>'));
const newStage=stage.replace('  <canvas','  <div id="home"><img id="upper" alt="" src="data:image/webp;base64,FULL_SCREEN"><img id="lower" alt="" src="data:image/webp;base64,WALLPAPER">\n'+
 file('phone.html').replace('COMPOSE_VIEWS',()=>file('composer.html')).replace('UTILITY_VIEWS',()=>file('daily.html')).replace('DOCK_VIEWS',()=>file('dock.html'))+'\n  <canvas id="voiceStrip"');
template=template.replace(stage,'').replace(' <header>',()=>newStage+'\n <section id="studio">\n <header>')
.replace('</header>',()=>file('open.html')+'</header>\n'+file('actions.html'))
.replace('</main>',()=>'</section>\n'+file('editor.html')+'</main>'+file('more.html'))
.replace('נימה · Realtime 2.1','ג׳יני · פעולות ושיחות')
.replace('</style>',()=>file('editor.css')+'\n'+file('phone.css')+'\n'+file('messages.css')+'\n'+file('reports.css')+'\n'+file('dock.css')+file('calls.css')+file('linked-calls.css')+file('wishes.css')+file('daily.css')+file('schedule.css')+file('weather.css')+file('compact-clocks.css')+file('float.css')+file('widget.css')+file('expand.css')+file('alarm.css')+file('planner.css')+file('preferences.css')+file('thread.css')+file('composer.css')+file('more.css')+file('whatsapp.css')+file('incoming.css')+file('find.css')+file('channels.css')+file('groups.css')+file('send-mentions.css')+file('group-create.css')+file('conference.css')+file('media-edit.css')+file('upload.css')+file('gallery.css')+file('share-event.css')+file('camera.css')+file('documents.css')+file('reactions.css')+file('quotes.css')+file('pinned-messages.css')+file('date-scroll.css')+file('activity.css')+file('selection.css')+file('work-status.css')+file('quick-reactions.css')+file('inbox-swipe.css')+file('albums.css')+'\n'+file('receipts.css')+file('stickers.css')+file('sticker-maker.css')+file('polls.css')+file('quick-replies.css')+file('updates.css')+file('shared-items.css')+file('media-view.css')+file('catch-up.css')+file('format.css')+file('feeds.css')+file('telegram-media.css')+file('telegram-cards.css')+file('friends.css')+file('agent-peer.css')+file('provider-chats.css')+file('emoji.css').replace('EMOJI_FONT',()=>b('emoji.woff2'))+'/*'+file('emoji-license.txt')+'*/'+file('landscape.css')+file('landscape-rooms.css')+file('landscape-pages.css')+file('releases.css')+'\n</style>');
let js=file('control.js').replace('EDITOR_CONTROLS',()=>file('editor.js')).replace('WAKE_CONTROLS',()=>file('handsfree.js').replace('REPORT_JS',()=>file('reports.js')));
const photos=Object.fromEntries('maya yonatan daniel noa tamar dad ella trip family sun'.split(' ').map(name=>[name,'data:image/jpeg;base64,'+b('photos/'+name+'.jpg')]));
const media=Object.fromEntries(['opal1.jpg','opal2.jpg','opal3.jpg','poster.jpg','opal.mp4'].map(name=>[name,'data:'+(name.endsWith('.mp4')?'video/mp4':'image/jpeg')+';base64,'+b('media/'+name)]));
const dockCode=file('dock.js').replace('WISH_UI',()=>file('wishes.js').replace('WISH_MEDIA',()=>JSON.stringify(media)).replace('DINNER_ART',()=>file('dinner.svg').trim())).replace('CALL_UI',()=>file('calls.js')+'\n'+file('thread.js')+'\n'+file('notes.js'));
let html=template.replace('DRAW_JS',()=>require('../core/embed.cjs')+file('draw.js')+'\n'+file('../core/canvas.js')).replace('INTERACTION_JS',()=>js+'\n'+file('messages.js').replace('INBOX_ARCHIVE',()=>file('inbox-archive.js')).replace('NAME_HINTS',()=>file('name-hints.js')).replace('LINKED_FORMATTER',()=>file('format.js')).replace('EMOJI_PICKER',()=>file('emoji.js').replace('EMOJI_CATALOG',()=>file('emoji-data.json'))).replace('SELECTION_ACTIONS',()=>file('selection.js').replace('QUICK_REACTIONS',()=>file('quick-reactions.js')).replace('INBOX_SWIPE',()=>file('inbox-swipe.js')).replace('REACTION_ROSTER',()=>file('reactions.js'))).replace('DOCK_LOGIC',()=>dockCode).replace('PHOTO_SOURCES',()=>JSON.stringify(photos))+'\n'+'const releaseNotes='+bundledReleases()+';\n'+file('releases.js')+'\n'+file('routes.js')+'\n'+file('writer.js')+'\n'+file('language.js')+file('voice-extras.js')+'\n'+file('compose-trace.js')+'\n'+file('daily.js')+'\n'+file('schedule.js').replace('ALARM_DESIGNER',()=>file('alarm.js')+'\n'+file('planner.js'))+'\n'+file('weather.js')+'\n'+file('preferences.js')+'\n'+file('actions.js')+'\n'+file('float.js')+'\n'+file('widget.js')+'\n'+file('expand.js')+'\n'+file('snapshot.js')+'\n'+file('composer.js')+'\n'+file('more.js').replace('LIBRARY_LOCAL',()=>localLinks)+'\n'+file('albums.js')+'\n'+file('receipts.js')+'\n'+file('playback.js')+'\n'+file('chat-controls.js')+'\n'+file('feeds.js')+'\n'+file('telegram-media.js')+'\n'+file('telegram-cards.js')+'\n'+file('telegram-portraits.js')+'\n'+file('peer-link.js')+'\n'+file('agent-icons.js')+'\n'+file('latest.js')+'\n'+file('record-source.js')+'\n'+file('message-bar.js')+'\n'+file('provider-tools.js')+'\n'+file('work-links.js')+'\n'+file('provider-chats.js')+'\n'+file('work-file.js')+'\n'+file('peer-bubble.js')+'\n'+file('agent-peer.js')+'\n'+file('gmail.js')+'\n'+file('whatsapp.js').replace('WORK_STATUS',()=>file('work-status.js')).replace('FRIEND_CHAT',()=>file('friends.js')).replace('LINKED_CALLS',()=>file('linked-calls.js')).replace('THREAD_ACTIVITY',()=>file('activity.js')).replace('QUOTE_JUMPS',()=>file('quotes.js')+'\n'+file('date-scroll.js')).replace('STICKER_SHELF',()=>file('sticker-maker.js')+'\n'+file('stickers.js')).replace('STATUS_VIEW',()=>file('updates.js')).replace('CATCH_UP',()=>file('catch-up.js')).replace('PINNED_MESSAGES',()=>file('pinned-messages.js')).replace('MEDIA_CONTROLS',()=>file('media-view.js')).replace('SHARED_ITEMS',()=>file('shared-items.js')).replace('POLL_SURFACE',()=>file('polls.js')+'\n'+file('quick-replies.js')).replace('CONTACTS_SURFACE',()=>file('contacts.js')).replace('CHANNELS_SURFACE',()=>file('channels.js')).replace('FIND_SURFACE',()=>file('find.js')).replace('INCOMING_SURFACE',()=>file('incoming.js')).replace('CONFERENCE_VIEW',()=>file('conference.js')).replace('GROUP_SURFACE',()=>file('groups.js')+'\n'+file('send-mentions.js')).replace('NEW_GROUP_VIEW',()=>file('group-create.js'))+'\n'+file('share-event.js')+'\n'+file('gallery.js')+'\n'+file('media-crop.js')+'\n'+file('media-edit.js')+'\n'+file('upload.js').replace('PLACE_PICKER',()=>file('place.js'))+'\n'+file('camera.js')+'\n'+file('documents.js'))
.replace('FULL_SCREEN',b('../home.webp')).replace('WALLPAPER',b('../duplex/backdrop.webp'));
for(const locale of ['hebrew','latin'])html=html.replace('HEEBO_'+locale,b('../heebo/files/heebo-'+locale+'-wght-normal.woff2'));
for(const name of ['question','answer','backchannel'])html=html.replace(name.toUpperCase()+'_AUDIO',b('../duplex/'+name+'.mp3'));
html=html.replaceAll('נימה','ג׳יני').replace('LIBRARY_DATA',()=>file('library.json'));
new Function(html.split('<script>')[1].split('</script>')[0]);
return html;
}
module.exports=build;
if(require.main===module)require('../../scripts/pages.cjs')(build());
