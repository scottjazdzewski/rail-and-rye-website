"""Evidence-bound partial PCI display; not a model and never a completion receipt.
Only exact frozen classifier evidence gaps may withhold an entire field.
"""
import re
POLICY='RR_PCI_V08_EXPLICIT_SOURCE_PACE_FIELD_HOLD_V1'
RULES='0174a995285b29ae8136fdcc8bac254407a3e27e5d8c04ecebb55d1628e61464'
SCENARIO='FAMILY_ONLY_PACE_HOLD: insufficient pace evidence'
REASON='HOLD_INCOMPLETE_ENGINEERING_OR_EVIDENCE_CAPTURE'
def need(ok,msg):
 if not ok:raise ValueError(msg)
def h64(v):return isinstance(v,str) and re.fullmatch('[a-f0-9]{64}',v) is not None
def holdmap(track):
 """Every held race is source/hash-bound, contains at least one real classifier hold,
 and contains no published confidence rows. Never accepts arbitrary missing ratings."""
 fields=track.get('held_fields',[]);need(isinstance(fields,list),'PCI held fields type');out={};races=set();rated={(x[0],x[1]) for x in track['rows']}
 if fields:need(track.get('schema_version')==2 and track.get('hold_policy')==POLICY,'PCI held track policy')
 for f in fields:
  n=f.get('race');need(type(n) is int and n>0 and n not in races,'PCI held race identity');races.add(n)
  need(f.get('status')=='HOLD_WHOLE_FIELD_INCOMPLETE_PCI' and f.get('track')==track['track'] and f.get('track_code')==track['track_code'] and h64(f.get('source_pdf_sha256')) and h64(f.get('ledger_sha256')) and f['ledger_sha256']==track.get('classifier_ledger_sha256'),'PCI held evidence identity')
  rows=f.get('runners');need(isinstance(rows,list) and len(rows)>=3,'PCI held roster size');missing=0
  for x in rows:
   p=x.get('program');h=x.get('horse');l=x.get('candidate_level');k=(n,p)
   need(x.get('race')==n and isinstance(p,str) and re.fullmatch(r'[0-9]+[A-Za-z]*',p) and isinstance(h,str) and bool(h.strip()) and k not in out and k not in rated,'PCI held runner identity')
   need(x.get('scenario_status')==SCENARIO and l in (None,'L'),'PCI unqualified field hold')
   if l is None:need(x.get('reason')==REASON,'PCI missing classification reason');missing+=1
   else:need(x.get('reason') in ('INSUFFICIENT_RUNNER_EVIDENCE','EXTENDED_LAYOFF_365_DAYS_OR_MORE'),'PCI held independently-low reason')
   out[k]=h
  need(missing>0,'PCI hold without genuine missing candidate')
 need(not any(n in races for n,p in rated),'PCI held field contains rated rows')
 return out

def validate_partial_inventory(p,manifest):
 need(p.get('schema_version')==2 and p.get('hold_policy')==manifest.get('hold_policy')==POLICY and p.get('rules_sha256')==RULES,'PCI partial policy')
 need(type(manifest.get('rated_runners')) is int and type(manifest.get('held_runners')) is int and type(manifest.get('held_races')) is int and manifest['held_runners']>0 and manifest['held_races']>0,'PCI partial inventory declaration')
 n=0;h=0;r=0
 for t in p['tracks'].values():
  need(t.get('schema_version')==2 and t.get('hold_policy')==POLICY and h64(t.get('classifier_ledger_sha256')),'PCI classifier ledger digest');hm=holdmap(t);n+=len(t['rows']);h+=len(hm);r+=len({k[0] for k in hm})
 need(n==manifest['rated_runners'] and h==manifest['held_runners'] and r==manifest['held_races'] and n+h==manifest['runners'],'PCI partial inventory totals')
 return True

def check_morning_field(n,entries,held):
 actual={(n,e['program_number']):e['horse_name'] for e in entries};declared={k:v for k,v in held.items() if k[0]==n}
 if not declared:return False
 need(actual==declared,'PCI held field differs from complete canonical roster')
 return True
