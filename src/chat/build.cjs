const fs=require('fs'),file=name=>fs.readFileSync(__dirname+'/'+(['writer.js','language.js','compose-trace.js'].includes(name)?'../composer/engine/':'')+name,'utf8');
const b=name=>fs.readFileSync(__dirname+'/'+name).toString('base64');
function bundledReleases(){
 const notes=require('./release-history.cjs')(JSON.parse(file('releases.json')),JSON.parse(file('release-designations.json')));
 return JSON.stringify(notes).replace(/</g,'\\u003c')
}
// Names are derived from the built-in shell, never runtime markup or
// content. Inserting another element or changing locale keeps them stable.
function staticVisualKeys(template){
 const {createHash}=require('node:crypto')
 const entries=new Map(),tokens=new Set()
 const markup=template.split('<script>')[0].replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'')
 for(const [,tag,id] of markup.matchAll(/<([a-z][a-z0-9-]*)\b[^<>]*?\sid="([a-zA-Z][a-zA-Z0-9_-]{0,95})"/gi)){
  if(entries.has(id)){entries.set(id,null);continue}
  const token='s_'+createHash('sha256').update(tag.toLowerCase()+'/'+id).digest('hex').slice(0,20)
  if(tokens.has(token))throw Error('Duplicate visual identity')
  entries.set(id,[token,tag.toLowerCase()])
  tokens.add(token)
 }
 return JSON.stringify([...entries].filter(([,entry])=>entry)).slice(1,-1)
}
// Give unambiguous anonymous shells their own key during bundling. Only
// immutable template facts participate. No translated text, runtime labels,
// account identifiers, child order or live record data enters the key.
function indexVisualShells(template){
 const {createHash}=require('node:crypto')
 const split=template.indexOf('<script>')
 if(split<0)return template
 const source=template.slice(0,split),rows=new Map(),seen=new Set()
 const tags=/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>|<!--[^]*?-->|<([a-z][a-z0-9-]*)\b([^<>]*)>/gi
 for(const [html,tag,rest] of source.matchAll(tags)){
  if(!tag||/\s(?:id|data-visual-[a-z-]+)\b/i.test(rest))continue
  const facts=[...rest.matchAll(/\s(class|role|data-[a-z0-9-]+|for)="([a-zA-Z0-9_ -]{1,95})"/g)]
    .map(([,k,v])=>k+'='+v.trim()).sort()
  if(!facts.length)continue
  const key='v_'+createHash('sha256').update([tag,...facts].join('/')).digest('hex').slice(0,20)
  rows.set(html,key)
  if(seen.has(key))rows.set(key,null)
  seen.add(key)
 }
 return source.replace(tags,html=>{
  const key=rows.get(html)
  return !key||rows.has(key)?html:html.replace(/\/?\s*>$/,end=>' data-visual-key="'+key+'"'+end)
 })+template.slice(split)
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
.replace('</style>',()=>file('editor.css')+'\n'+file('phone.css')+'\n'+file('messages.css')+'\n'+file('reports.css')+'\n'+file('dock.css')+file('project-orbit.css')+file('orbit-desk.css')+file('calls.css')+file('call-rec.css')+file('linked-calls.css')+file('wishes.css')+file('daily.css')+file('schedule.css')+file('weather.css')+file('compact-clocks.css')+file('float.css')+file('widget.css')+file('expand.css')+file('alarm.css')+file('planner.css')+file('preferences.css')+file('thread.css')+file('device-card.css')+file('composer.css')+file('more.css')+file('whatsapp.css')+file('incoming.css')+file('find.css')+file('channels.css')+file('groups.css')+file('send-mentions.css')+file('group-create.css')+file('conference.css')+file('media-edit.css')+file('upload.css')+file('gallery.css')+file('share-event.css')+file('camera.css')+file('documents.css')+file('reactions.css')+file('quotes.css')+file('pinned-messages.css')+file('date-scroll.css')+file('activity.css')+file('selection.css')+file('work-status.css')+file('quick-reactions.css')+file('inbox-swipe.css')+file('inbox-layout.css')+file('superlists.css')+file('broadcast.css')+file('albums.css')+'\n'+file('receipts.css')+file('stickers.css')+file('sticker-maker.css')+file('polls.css')+file('quick-replies.css')+file('updates.css')+file('shared-items.css')+file('media-view.css')+file('catch-up.css')+file('format.css')+file('linked-video.css')+file('link-player.css')+file('feeds.css')+file('device-directory.css')+file('github-pm.css')+file('typing-indicator.css')+file('meta.css')+file('room-filters.css')+file('telegram-media.css')+file('telegram-cards.css')+file('friends.css')+file('agent-peer.css')+file('agent-tree.css')+file('provider-chats.css')+file('supergenie-practice.css')+file('emoji.css').replace('EMOJI_FONT',()=>b('emoji.woff2'))+'/*'+file('emoji-license.txt')+'*/'+file('landscape.css')+file('landscape-rooms.css')+file('landscape-pages.css')+file('releases.css')+file('release-films.css')+file('source-strip.css')+file('magic-button.css')+file('inbox-sources.css')+file('mesh-planner.css')+file('receipt-privacy.css')+file('media-storage.css')+file('lab-chat.css')+'\n</style>');
template=indexVisualShells(template)
const liveViews=['behavior','discovery','tree','session','inbox','voice','line','surface'].map(name=>file('../visual/'+name+'.js')).join('\n')
 .replace('/*STATIC_VISUAL_KEYS*/',()=>staticVisualKeys(template))
template=template.replace('</style>',()=>file('realtime.css')+'\n</style>');
let js=file('../visual/app-use.js')+'\n'+file('../visual/strips.js')+'\n'+file('../visual/collection.js')+'\n'+file('control.js').replace('EDITOR_CONTROLS',()=>file('editor.js')).replace('WAKE_CONTROLS',()=>file('handsfree.js').replace('REPORT_JS',()=>file('reports.js')));
const photos=Object.fromEntries('maya yonatan daniel noa tamar dad ella trip family sun'.split(' ').map(name=>[name,'data:image/jpeg;base64,'+b('photos/'+name+'.jpg')]));
const media=Object.fromEntries(['opal1.jpg','opal2.jpg','opal3.jpg','poster.jpg','opal.mp4'].map(name=>[name,'data:'+(name.endsWith('.mp4')?'video/mp4':'image/jpeg')+';base64,'+b('media/'+name)]));
const dockCode=file('dock.js').replace('ORBIT_PROJECT',()=>file('orbit-desk.js')+'\n'+file('project-orbit.js')).replace('WISH_UI',()=>file('wishes.js').replace('WISH_MEDIA',()=>JSON.stringify(media)).replace('DINNER_ART',()=>file('dinner.svg').trim())).replace('CALL_UI',()=>file('call-rec.js')+'\n'+file('calls.js')+'\n'+file('thread.js')+'\n'+file('device-card.js')+'\n'+file('notes.js'));
let html=template.replace('DRAW_JS',()=>require('../core/embed.cjs')+file('draw.js')+'\n'+file('../core/canvas.js')).replace('INTERACTION_JS',()=>js+'\n'+file('messages.js').replace('DRAFT_INBOX',()=>file('draft-inbox.js')).replace('RECEIPT_PRIVACY',()=>file('receipt-privacy.js')+'\n'+file('media-storage.js')).replace('INBOX_LAYOUT',()=>['inbox-layout','superlist-rules','broadcast-text','broadcast','superlists','superlist-gesture'].map(name=>file(name+'.js')).join('\n')).replace('LAB_CHAT',()=>file('lab-outbox.js')+'\n'+file('lab-capture.js')+'\n'+file('lab-chat.js')).replace('INBOX_ARCHIVE',()=>file('inbox-archive.js')).replace('INBOX_SOURCES',()=>file('inbox-sources.js')).replace('NAME_HINTS',()=>file('name-hints.js')).replace('LINKED_FORMATTER',()=>file('linked-video.js')+'\n'+file('link-player.js')+'\n'+file('format.js')).replace('EMOJI_PICKER',()=>file('emoji.js').replace('EMOJI_CATALOG',()=>file('emoji-data.json'))).replace('SELECTION_ACTIONS',()=>file('selection.js').replace('QUICK_REACTIONS',()=>file('quick-reactions.js')).replace('INBOX_SWIPE',()=>file('inbox-swipe.js')).replace('REACTION_ROSTER',()=>file('reactions.js'))).replace('DOCK_LOGIC',()=>dockCode).replace('PHOTO_SOURCES',()=>JSON.stringify(photos))+'\n'+'const releaseNotes='+bundledReleases()+';\n'+file('release-films.js')+'\n'+file('releases.js')+'\n'+file('routes.js')+'\n'+file('writer.js')+'\n'+file('language.js')+file('voice-extras.js')+'\n'+file('compose-trace.js')+'\n'+file('daily.js')+'\n'+file('schedule.js').replace('ALARM_DESIGNER',()=>file('alarm.js')+'\n'+file('planner.js'))+'\n'+file('weather.js')+'\n'+file('preferences.js')+'\n'+file('actions.js')+'\n'+file('float.js')+'\n'+file('widget.js')+'\n'+file('expand.js')+'\n'+file('snapshot.js')+'\n'+file('composer.js')+'\n'+file('more.js').replace('LIBRARY_LOCAL',()=>localLinks)+'\n'+file('albums.js')+'\n'+file('receipts.js')+'\n'+file('outgoing.js')+'\n'+file('playback.js')+'\n'+file('chat-controls.js')+'\n'+file('room-filters.js')+'\n'+file('mac-settings.js')+'\n'+file('feeds.js').replace('FEED_HISTORY',()=>file('feed-history.js')).replace('GITHUB_PM',()=>file('github-pm.js')+'\n'+file('github-pm-ui.js')).replace('CHANNEL_CENTER',()=>file('device-directory.js')+'\n'+file('channel-center.js')+'\n'+file('mesh-planner.js')).replace('TELEGRAM_LOGO',()=>b('telegram.svg')).replace('META_PHONE',()=>file('meta.js').replace('MESSENGER_LOGO',()=>b('messenger.svg')).replace('INSTAGRAM_LOGO',()=>b('instagram.svg')))+'\n'+file('source-strip.js')+'\n'+file('telegram-media.js')+'\n'+file('telegram-cards.js')+'\n'+file('telegram-portraits.js')+'\n'+file('../../docs/agent/media.js')+'\n'+file('peer-link.js')+'\n'+file('agent-icons.js')+'\n'+file('latest.js')+'\n'+file('record-source.js')+'\n'+file('message-bar.js')+'\n'+file('provider-tools.js')+'\n'+file('work-links.js')+'\n'+file('supergenie-practice.js')+'\n'+file('provider-chats.js')+'\n'+file('work-file.js')+'\n'+file('peer-bubble.js')+'\n'+file('agent-tree.js')+'\n'+file('realtime.js').replace('VISUAL_BINDINGS',()=>liveViews).replace('REALTIME_OPTIONS',()=>file('realtime-options.json').trim())+'\n'+file('agent-peer.js')+'\n'+file('gmail.js')+'\n'+file('whatsapp.js').replace('WORK_STATUS',()=>file('work-status.js')).replace('FRIEND_CHAT',()=>file('friends.js')).replace('LINKED_CALLS',()=>file('linked-calls.js')).replace('THREAD_ACTIVITY',()=>file('typing-indicator.js')+'\n'+file('activity.js')).replace('QUOTE_JUMPS',()=>file('quotes.js')+'\n'+file('date-scroll.js')).replace('STICKER_SHELF',()=>file('sticker-maker.js')+'\n'+file('stickers.js')).replace('STATUS_VIEW',()=>file('updates.js')).replace('CATCH_UP',()=>file('catch-up.js')).replace('PINNED_MESSAGES',()=>file('pinned-messages.js')).replace('MEDIA_CONTROLS',()=>file('media-view.js')).replace('SHARED_ITEMS',()=>file('shared-items.js')).replace('POLL_SURFACE',()=>file('polls.js')+'\n'+file('quick-replies.js')).replace('CONTACTS_SURFACE',()=>file('contacts.js')).replace('CHANNELS_SURFACE',()=>file('channels.js')).replace('FIND_SURFACE',()=>file('find.js')).replace('INCOMING_SURFACE',()=>file('incoming.js')).replace('CONFERENCE_VIEW',()=>file('conference.js')).replace('GROUP_SURFACE',()=>file('groups.js')+'\n'+file('send-mentions.js')).replace('NEW_GROUP_VIEW',()=>file('group-create.js'))+'\n'+file('share-event.js')+'\n'+file('gallery.js')+'\n'+file('media-crop.js')+'\n'+file('media-edit.js')+'\n'+file('upload.js').replace('PLACE_PICKER',()=>file('place.js'))+'\n'+file('camera.js')+'\n'+file('documents.js'))
.replace('FULL_SCREEN',b('../home.webp')).replace('WALLPAPER',b('../duplex/backdrop.webp'));
for(const locale of ['hebrew','latin'])html=html.replace('HEEBO_'+locale,b('../heebo/files/heebo-'+locale+'-wght-normal.woff2'));
for(const name of ['question','answer','backchannel'])html=html.replace(name.toUpperCase()+'_AUDIO',b('../duplex/'+name+'.mp3'));
html=html.replaceAll('נימה','ג׳יני').replace('LIBRARY_DATA',()=>file('library.json'));
html=require('./zoom/embed.cjs')(html);
new Function(html.split('<script>')[1].split('</script>')[0]);
return html;
}
module.exports=build;
if(require.main===module)require('../../scripts/pages.cjs')(build());
