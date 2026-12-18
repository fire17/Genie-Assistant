// Offline regeneration only. Supply the directory containing the unpacked
// packages listed below. The app reads only the checked-in JSON and font.
// The color glyphs are the complete Noto COLRv1 outlines. To regenerate
// emoji.woff2 from @fontsource/noto-color-emoji 5.3.4, use fontTools 4.x
// with brotli and remove the redundant alternate SVG outlines.
//
// from fontTools.ttLib import TTFont
// f = TTFont('noto-color-emoji/files/noto-color-emoji-emoji-400-normal.woff2')
// del f['SVG ']
// f.save('emoji.woff2')
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(process.argv[2]);
const read=name=>fs.readFileSync(path.join(base,name),'utf8');
const en=JSON.parse(read('emojibase-data/en/data.json'));
const he={
 ...JSON.parse(read('cldr-annotations-full/annotations/he/annotations.json')).annotations.annotations,
 ...JSON.parse(read('cldr-annotations-derived-full/annotationsDerived/he/annotations.json')).annotationsDerived.annotations
};
const categories=[1,1,0,2,3,5,4,6,7,8];
const records=[];
for(const row of en.sort((a,b)=>a.order-b.order)){
 const category=categories[row.group];
 if(!category)continue;
 const t=he[row.emoji.replaceAll('\ufe0f','')],local=t?.tts?.[0]||row.label;
 const tags=[...new Set([...(row.tags||[]),...t?.default||[]])].filter(tag=>!row.label.includes(tag)&&!local.includes(tag)).join(' ');
 const record=[category,row.emoji,row.label,local,tags];
 if(row.skins)record.push(row.skins.map(s=>s.emoji));
 records.push(record)
}
const out='[\n'+records.map(r=>JSON.stringify(r).replaceAll('<','\\u003c')).join(',\n')+'\n]\n';
fs.writeFileSync(path.join(__dirname,'emoji-data.json'),out);
const licenses=[
 'Emojibase Data 18.0.0, English names, search terms and variant groupings\n'+read('emojibase-data/LICENSE'),
 'Unicode CLDR annotations 49.0.0 and derived Hebrew annotations\n'+read('cldr-annotations-full/LICENSE'),
 'Noto Color Emoji from @fontsource/noto-color-emoji 5.3.4\n'+read('noto-color-emoji/LICENSE')
].join('\n');
fs.writeFileSync(path.join(__dirname,'emoji-license.txt'),licenses)
