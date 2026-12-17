"""Bundle only pre-pair lab captures and their numeric comparisons."""
import base64
import json
import sys
from pathlib import Path

def assemble(source, destination):
    check=json.loads((source/'checks.json').read_text())
    rows=[]
    for key,title in [('inbox','Inbox'),('chat','Conversation'),('typing','Keyboard'),
                      ('timer','Timer'),('expanded','Expanded timer'),('alarm-compact','Alarm in dock'),('alarm','Alarm editor')]:
        visual=check.get('visual',{}).get(key)
        if not visual: continue
        def png(suffix):
            return 'data:image/png;base64,'+base64.b64encode((source/(key+suffix+'.png')).read_bytes()).decode()
        rows.append(dict(title=title,native=png(''),web=png('-reference'),
                         mean=float(visual['mean']),changed=float(visual['fractionOver32']),
                         exact=bool(visual['exact']),bounds=list(map(int,visual['bounds']))))
    if rows:
        page=Path(__file__).with_name('compare.html').read_text()
        destination.write_text(page.replace('EXAMPLE_SCENES',json.dumps(rows,separators=(',',':'))))
        print('Bundled',len(rows),'synthetic comparisons')

if __name__=='__main__':
    source=Path(sys.argv[1]) if len(sys.argv)>1 else Path('proof')
    if (source/'checks.json').is_file():
        assemble(source,Path(sys.argv[2]) if len(sys.argv)>2 else source/'compare.html')
