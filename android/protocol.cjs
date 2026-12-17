// Use the same source bundle for the installed WebView and protocol tests.
const fs=require('node:fs'),path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const editor=source('../src/composer/engine/realtime-writer.js').replace(/^export /gm,'');
module.exports=[editor,source('app/writing.js'),source('app/turns.js')].join('\n')
