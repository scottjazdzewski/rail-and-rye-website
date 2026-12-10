"""Complete original source inventory and independent also-eligible disposition gate.
No scoring; never infers a draw-in from the count of scratches."""
import re,html,unicodedata
from urllib.parse import urlparse
from datetime import datetime,timedelta
def need(v,m):
 if not v: raise ValueError('AE_ROSTER_HOLD: '+m)
def name(x):
 # Official entries append the jurisdiction suffix; source identities are exact
 # after stripping only that suffix, whitespace, punctuation and case.
 x=re.sub(r'\s*\([A-Za-z]{2,3}\)\s*$','',x)
 return ''.join(c for c in unicodedata.normalize('NFKD',x.casefold()) if c.isalnum())
def index(rows):
 d={}
 for x in rows:
  p=str(x['program']);h=name(x['horse'])
  need(p and h and p not in d,'invalid or duplicate source identity')
  d[p]=h
 return d
def entries(r):
 return [{'program':e['program_number'],'horse':e['horse_name']} for e in r['entries']+r.get('scratches',[])]
def inventory(morning,conditional):
 need(isinstance(conditional,dict) and conditional.get('race_date')==morning['race_date'] and conditional.get('track')==morning['track_name'],'missing immutable morning reserve ledger')
 reserves={};all_rows={}
 for r in morning['races']:
  n=r['race_number'];rows=entries(r)
  extra=[x for x in conditional['conditional_roster'] if x['race']==n]
  # An originally scratched horse can already appear in the morning scratch list.
  known=index(rows)
  for x in extra:
   p=str(x['program'])
   need(x['status'] in ('NOT_DRAWN','SCRATCHED'),'unresolved morning conditional')
   if p in known:
    need(x['status']=='SCRATCHED' and known[p]==name(x['horse']),'conflicting morning conditional')
   else:rows.append(x)
   if x['status']=='NOT_DRAWN':reserves.setdefault(n,{})[p]=name(x['horse'])
  all_rows[n]=index(rows)
 need(all(x['race'] in all_rows for x in conditional['conditional_roster']),'conditional race absent')
 return all_rows,reserves
def roster_gate(morning,conditional,proof,notice,packet_races):
 all_rows,reserves=inventory(morning,conditional)
 need(len(proof['races'])==len(all_rows) and {r['race_number'] for r in proof['races']}==set(all_rows),'incomplete track proof')
 needs={r['race_number']:r for r in packet_races}
 need(len(needs)==len(packet_races)==len(all_rows) and set(needs)==set(all_rows),'incomplete output race inventory')
 # A full roster witness is independently acquired from the official entry table,
 # not copied from the filtered Timeform score input or scratch notice.
 witnesses=notice.get('official_full_rosters',[])
 need(isinstance(witnesses,list) and len({w['race_number'] for w in witnesses})==len(witnesses),'duplicate official full-roster witness')
 wmap={w['race_number']:w for w in witnesses}
 need(set(reserves)<=set(wmap),'full official entry roster required for every reserve race')
 now=datetime.fromisoformat(proof['verified_at'].replace('Z','+00:00'))
 cutoff=datetime.fromisoformat(notice['latest_notice_received_at'].replace('Z','+00:00'))
 admissions=[]
 for pr in proof['races']:
  n=pr['race_number'];orig=all_rows[n];official=pr['official'];out=needs[n]
  need(index(pr['original'])==orig and index(official)==orig,'original/official source inventory incomplete R'+str(n))
  statuses={str(x['program']):x['status'] for x in official}
  need(set(statuses.values())<={'ACTIVE','SCRATCHED','NOT_DRAWN'},'unresolved field R'+str(n))
  need(index([x for x in official if x['status']=='ACTIVE'])==index([{'program':e['program_number'],'horse':e['horse_name']} for e in out['entries']]),'active field mismatch R'+str(n))
  need(index([x for x in official if x['status']=='SCRATCHED'])==index([{'program':e['program_number'],'horse':e['horse_name']} for e in out['scratches']]),'scratch field mismatch R'+str(n))
  if n not in reserves:continue
  w=wmap[n];u=urlparse(w['source_url']);t=datetime.fromisoformat(w['retrieved_at'].replace('Z','+00:00'))
  need(w['race_date']==morning['race_date'] and w['track']==morning['track_name'] and w['race_number']==n and u.scheme=='https' and (u.hostname=='equibase.com' or (u.hostname or '').endswith('.equibase.com')) and '/static/entry/' in u.path.lower(),'official entry evidence identity R'+str(n))
  need(cutoff<=t<=now and now-t<=timedelta(minutes=30),'stale official entry evidence R'+str(n))
  need(re.fullmatch('[0-9a-f]{64}',w['source_sha256']) is not None,'missing official source digest')
  need(w.get('source_kind')=='INDEPENDENT_OFFICIAL_FULL_ENTRY_TABLE','not an independent roster')
  # Every identity, including every reserve, must be explicitly adjudicated.
  # The full table transcription is retained in the sealed notice and bound by
  # the existing official_changes_sha256; never manufacture it from proof rows.
  need(index(w['rows'])==orig,'official entry table incomplete R'+str(n))
  need({str(x['program']):x['status'] for x in w['rows']}==statuses,'official entry table contradicts scoring roster R'+str(n))
  admissions.extend((n,p) for p in reserves[n] if statuses[p]=='ACTIVE')
 return {'reserve_races':len(reserves),'reserves':sum(map(len,reserves.values())),'admissions':admissions}
