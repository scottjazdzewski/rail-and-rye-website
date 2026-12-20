"""PCI V0.8 display-only publication. Original model bytes stay immutable."""
import hashlib,json,re
from pci_morning_field_hold import POLICY,holdmap,validate_partial_inventory,check_morning_field
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
def need(ok,msg):
 if not ok:raise ValueError(msg)
def h64(x):return isinstance(x,str) and re.fullmatch('[a-f0-9]{64}',x) is not None
def slug(x):return re.sub(r'[^a-z0-9]+','-',x.lower()).strip('-')
def validate_ledger(p,manifest):
 need(p['schema_version'] in (1,2) and p['date']==manifest['date'] and p['source_sha256']==manifest['source_sha256'],'PCI date/source')
 need(all(h64(p[x]) for x in ('archive_sha256','index_sha256','ledger_sha256','rules_sha256')),'PCI authority')
 need(len(p['tracks'])==manifest['tracks'],'PCI track inventory')
 if p['schema_version']==1:
  need(not p.get('hold_policy') and not manifest.get('hold_policy') and not any(t.get('held_fields') for t in p['tracks'].values()) and sum(len(t['rows']) for t in p['tracks'].values())==manifest['runners'],'PCI inventory')
 else:validate_partial_inventory(p,manifest)
 for k,t in p['tracks'].items():
  need(t['date']==p['date'] and t['slug']==k==slug(t['track']) and t['source_sha256']==p['source_sha256'] and t['rules_sha256']==p['rules_sha256'],'PCI track identity')
  need(all(h64(t[x]) for x in ('morning_card_sha256','tri_sha256','f4_sha256','checkpoint_sha256','rated_card_sha256')),'PCI parent hashes')
  rowmap(t)
 return p
def rowmap(t):
 d={}
 for n,p,h,l in t['rows']:
  need(type(n) is int and n>0 and isinstance(p,str) and re.fullmatch(r'[0-9]+[A-Za-z]*',p) and isinstance(h,str) and h and l in ('H','M','L') and (n,p) not in d,'PCI invalid/duplicate runner')
  d[n,p]=(h,l)
 return d
def overlay(raw,t,*,morning=False):
 # Identity join uses original race/program/exact name, never rank or current PWIN.
 card=json.loads(raw);need(card['race_date']==t['date'] and card['track_name']==t['track'],'PCI card identity')
 if morning:
  need(card['projection_status']=='prescratch' and sha(raw)==t['morning_card_sha256'] and card['model_receipts']['tri_sha256']==t['tri_sha256'] and card['model_receipts']['f4_sha256']==t['f4_sha256'],'PCI original morning parent')
 else:
  need(card['projection_status']=='scratch_final' and card['model_receipts']['prescratch_parent_sha256']==t['f4_sha256'],'PCI scratch parent')
 d=rowmap(t);hm=holdmap(t);seen=set();levels=[];held=[];rated=0
 for r in card['races']:
  n=r['race_number'];field=[];field_seen=set()
  if morning and check_morning_field(n,r['entries'],hm):
   for e in r['entries']:
    key=(n,e['program_number']);need('prediction_confidence' not in e and key not in seen,'PCI held card identity');seen.add(key)
   held.append(n);continue
  for e in r['entries']:
   key=(n,e['program_number']);need('prediction_confidence' not in e,'Unexpected pre-existing PCI value')
   need(key not in seen,'Duplicate card identity');seen.add(key);v=d.get(key)
   if not v or v[0]!=e['horse_name']:field_seen.add(key)
   else:field.append((e,v[1],key))
  if field_seen:
   if morning:raise ValueError('PCI missing or wrong horse')
   held.append(n);continue
  for e,l,(n,p) in field:e['prediction_confidence']=l;levels.append(f'{n}/{p}={l}');rated+=1
 if morning:need(seen==set(d)|set(hm) and set(held)=={k[0] for k in hm},'PCI whole morning coverage')
 revised=compact(card)
 for r in card['races']:
  for e in r['entries']:e.pop('prediction_confidence',None)
 need(compact(card)==raw,'PCI stripped-card parity')
 if morning:need(sha(revised)==t['rated_card_sha256'],'PCI rated revision checksum')
 mapping=','.join(levels)
 md={'pci_policy':'RR_PCI_V08_MORNING_FROZEN','pci_parent_sha256':sha(raw),'pci_levels':mapping,'pci_levels_sha256':sha(mapping.encode()),'pci_rated_sha256':sha(revised),'pci_morning_sha256':t['morning_card_sha256']}
 return md,{'rated':rated,'held_races':held,'rated_sha256':sha(revised),'parent_sha256':sha(raw)}
def load_bundle(date,open_sealed,folder=None):
 from pathlib import Path
 p=Path(folder) if folder else Path('private-ingest')/date.replace('-','');m=json.loads((p/'pci-manifest.json').read_text())
 need(m['date']==date,'PCI manifest date')
 enc=(p/'pci.enc.txt').read_bytes().strip()
 return validate_ledger(open_sealed(enc,m['cipher_sha256'],m['raw_sha256'],500000),m),m
