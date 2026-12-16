"""Generate the offline tree and GitHub checklist from one reviewed source."""
import html, json, sys, datetime
from pathlib import Path
from statistics import mean
root=Path(__file__).resolve().parents[1]
data=json.loads((root/'requirements.json').read_text())
date=datetime.date.fromisoformat(data['reviewed'])
areas=data['areas']
vision=(root/'VISION.md').read_text()
ideas=[s[2:] for s in vision.splitlines() if s.startswith('- ')]
labels={'verified':'Verified','good':'Looks good','issue':'Needs a fix','test':'Needs testing','unrated':'Unrated'}
risk=['issue','test','unrated','good','verified']
ids=set()
links={}
rows=[]
def unique(x):
 i=x['id']
 if not i.isascii() or not i.replace('-','').isalnum() or i in ids:raise ValueError(f'Invalid or duplicate ID {i}')
 ids.add(i)
def check(row):
 unique(row)
 p,q=row['progress'],row['quality']
 if not (type(p)==int and 0<=p<=100 and type(row['priority'])==int and row['priority'] in range(4) and q in labels and (p==0)==(q=='unrated') and row['note'].strip() and row['request'].strip()):raise ValueError(row['id'])
 if 'vision' in row:
  num=row['vision']
  if num in links:raise ValueError('Duplicate vision link')
  links[num]=row['request']
def order(row):
 return row['priority'],row['progress']==100 and row['quality'] not in ['issue','test'],risk.index(row['quality'])
def rank(items,key):
 for pos,item in enumerate(sorted(items,key=key),1):item['rank']=pos
def summary(items):
 total=len(items);done=sum(x['progress']==100 for x in items)
 tested=sum(x['quality'] in ('verified','good') for x in items)
 started=sum(x['progress']>0 for x in items)
 return f'{done}/{total} done · {mean(x["progress"] for x in items):.0f}% complete · '+(f'{tested}/{started} good or verified' if started else 'Unrated')
if sorted(a['rank'] for a in areas)!=list(range(1,len(areas)+1)):raise ValueError('Expected unique area ranks')
for a in areas:
 unique(a)
 if not a['branches'] or a['scope'] not in ['current','future']:raise ValueError(a['id'])
 for b in a['branches']:
  unique(b)
  if not b['items']:raise ValueError(b['id'])
  for item in b['items']:check(item)
  rows+=b['items']
  rank(b['items'],order)
  b['priority']=min(x['priority'] for x in b['items'])
 rank(a['branches'],lambda b:min(order(i) for i in b['items']))
 a['priority']=min(b['priority'] for b in a['branches'])
if links!={n:x for n,x in enumerate(ideas,1)}:raise ValueError('Sync the VISION.md bullets with the linked requests')
current=[i for a in areas if a['scope']=='current' for b in a['branches'] for i in b['items']]
md=['# Genie Assistant requirements','',f'Reviewed {date} · [Interactive tree](https://assistant.akeyo.io/Genie-Requirements.html) · [Vision](VISION.md)','',f'**Current work** · {summary(current)}',f'\n**Future scope** · {len(rows)-len(current)} requests','',
'Checks reflect implementation in the prototype. Progress and priority are estimates. The percentage averages individual requests equally. Quality counts verified and reviewed items among those started. A verified check applies only to the scope in its note. Rank is relative to siblings. P0 is critical, P1 core, P2 usability and P3 exploratory.','']
for a in areas:
 md.extend([f"## {a['name']}",'',f"Rank {a['rank']} · P{a['priority']} · "+summary([i for b in a['branches'] for i in b['items']]),''])
 for b in a['branches']:
  md.extend([f"### {b['name']}",'',f"Rank {b['rank']} · P{b['priority']} · "+summary(b['items']),''])
  for i in b['items']:
   md.append(f"- [{'x' if i['progress']==100 else ' '}] **{i['id']} · P{i['priority']} · #{i['rank']} · {i['progress']}% · {labels[i['quality']]}** — {i['request']}")
   md.append('  - '+i['note'])
  md.append('')
data['labels']=labels
def emit(filename,body):
 path=root/'docs'/filename
 if '--check' in sys.argv:
  if not path.exists() or path.read_text()!=body:sys.exit(f'{path.name} is stale. Run python3 scripts/requirements.py')
 else:path.write_text(body)
raw=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
template=(root/'scripts/tree.html').read_text()
if template.count('@@DATA@@')!=1:raise ValueError('Missing data placeholder')
emit('Genie-Requirements.md','\n'.join(md))
emit('Genie-Requirements.html',template.replace('@@DATA@@',raw))
emit('VISION.md',vision)
emit('Genie-Requirements.json',(root/'requirements.json').read_text())
page=(root/'scripts/vision.html').read_text()
note=vision.split('- '+ideas[-1],1)[1].strip()
emit('vision.html',page.replace('@@IDEAS@@',''.join('<li>'+html.escape(i)+'</li>' for i in ideas)).replace('@@NOTE@@',html.escape(note)))
print(f'{len(areas)} areas, {sum(len(a["branches"]) for a in areas)} branches, {len(rows)} requests. Current {summary(current)}. Future {len(rows)-len(current)}.')
