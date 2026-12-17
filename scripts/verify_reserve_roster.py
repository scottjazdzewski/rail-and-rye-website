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
def roster_gate(morning,conditional,proof,notice,packet_races,manifest_authority=None):
 all_rows,reserves=inventory(morning,conditional)
 need(len(proof['races'])==len(all_rows) and {r['race_number'] for r in proof['races']}==set(all_rows),'incomplete track proof')
 needs={r['race_number']:r for r in packet_races}
 need(len(needs)==len(packet_races)==len(all_rows) and set(needs)==set(all_rows),'incomplete output race inventory')
 # A full roster witness is independently acquired from the official entry table,
 # not copied from the filtered Timeform score input or scratch notice.
 witnesses=notice.get('official_full_rosters',[])
 need(isinstance(witnesses,list) and len({w['race_number'] for w in witnesses})==len(witnesses),'duplicate official full-roster witness')
 wmap={w['race_number']:w for w in witnesses}
 # Date-scoped alternative: the owner's official notices explicitly dispose
 # of every reserve, plus independently supplied TVG active-interest evidence.
 # Never infer admission from vacancy count or from a filtered score input.
 composite={};ev=notice.get('reserve_disposition_evidence') or {}
 derived=None
 if ev.get('kind')=='OWNER_TIMEFORM_ORDERED_AE_V1':
  from verify_owner_timeform_roster import verify
  derived,_=verify(morning,conditional,proof,notice,manifest_authority)
 def keyed(items):
  return {(int(x['race']),str(x['program'])):name(x['horse']) for x in items}
 if ev and morning['race_date']=='2026-12-10':
  if morning['track_name']=='Charles Town':
   expected={(7,'11'):'travelhappy',(7,'12'):'sophistry'}
   need(ev.get('kind')=='OWNER_TVG_ACTIVE_INTERESTS' and ev.get('source_url')=='https://www.tvg.com/' and ev.get('screenshot_sha256')=='c9af6ef5bf7df17d7ad674618f63cfa5189917a1dca78e5d620dddcd5030d1dd' and ev.get('official_scratch_screenshot_sha256')==notice['notice_image_sha256']=='0f33a46b27d524661edd7a519e2c9778b0c3e36dac4f24b622cca430a5dd9d5e' and ev.get('received_at')==notice['latest_notice_received_at']=='2026-12-10T17:52:25.713916Z','CT evidence binding')
   need(keyed(ev['confirmed_active'])==keyed(notice['draw_ins'])==expected and reserves=={7:{'11':'travelhappy','12':'sophistry'}},'CT exact admitted identities')
   need({(int(x['race']),str(x['program'])) for x in notice['scratches']}=={(2,'1'),(4,'9'),(7,'1'),(7,'2'),(7,'4'),(7,'7')},'CT complete scratch notice')
   composite={7:{'11':'ACTIVE','12':'ACTIVE'}}
  elif morning['track_name']=='Delta Downs':
   expected={(1,'11'):'shiningaway',(1,'12'):'moslittledarlin',(2,'11'):'hayjude'}
   need(ev.get('kind')=='OWNER_OFFICIAL_ALL_RESERVES_SCRATCHED' and ev.get('screenshot_sha256')==notice['notice_image_sha256']=='2b2faf2cbb9ca8d49e21df825bfd5ceb31c99446e31e8f83d1fd59c26f3894cf' and ev.get('received_at')==notice['latest_notice_received_at']=='2026-12-10T18:49:10.613000Z','DED evidence binding')
   need(keyed(ev['confirmed_scratched'])==expected and {k:v for k,v in keyed(notice['scratches']).items() if k[0] in (1,2)}==expected and not notice['draw_ins'] and {(r,p):v for r,ps in reserves.items() for p,v in ps.items()}==expected,'DED all original reserves explicitly scratched')
   composite={1:{'11':'SCRATCHED','12':'SCRATCHED'},2:{'11':'SCRATCHED'}}
 # Dec17 CT: all 13 immutable reserve identities are explicitly withdrawn in the three owner-supplied notice screenshots. No inference of admissions, no independent full-entry-table claim.
 if morning['race_date']=='2026-12-17' and morning['track_name']=='Charles Town' and ev.get('kind')=='OWNER_OFFICIAL_ALL_RESERVES_SCRATCHED':
  expected={(2,'11'):'goldenbossman',(2,'12'):'wishfulthoughts',(3,'11'):'halovow',(3,'12'):'criminalsabound',(3,'13'):'halodanzig',(4,'11'):'fungofungo',(5,'11'):'shehadasecret',(6,'11'):'foreverhustlin',(6,'12'):'keepitsafe',(9,'11'):'ridiculous',(9,'12'):'misterjt',(9,'13'):'gabrielseven',(9,'14'):'blackpowder'}
  active_withdrawals={(2,'8'):'kvellion',(7,'8'):'rozayontap',(8,'4'):'pinboy',(8,'6'):'dewysbeast',(8,'7'):'toodleswasmyname'}
  need(ev.get('source_pdf_sha256')==conditional['original_pdf_sha256']=='1bc7850c18007ecb35f3904435acb00b31f12d884c51d696b285a83f45d3599a' and ev.get('conditional_sha256')=='8f6c7d0a7af86063a3d6b9b0fb27c264a449cda504a59dea68e57c95a482f285','CT original source and retained ledger identity')
  need(ev.get('screenshot_sha256')==notice['notice_image_sha256']==proof['latest_notice_sha256']=='675c155474ff0827c2d162e1fd7ef8c3150b897ee67ed0e9a6a7b4e3b58c8462' and ev.get('received_at')==notice['latest_notice_received_at']==proof['official_snapshot_at']=='2026-12-17T17:09:41.604Z','CT exact owner screenshot composite and source time')
  need(ev.get('source_images')==[{'file':'IMG_6583.png','sha256':'a2b44b9a764ac2321dcb5222a59e2ea4f819b972834b091115bb54e030b21957'},{'file':'IMG_6584.png','sha256':'7eda3460bf9b54cfb9fd03a714bea1c2ef26e2f741e0f61f17688d7d7b8db90c'},{'file':'IMG_6585.png','sha256':'0144a9c5d163a915f71852eddf6a773a653462fa18218d1da630ab1e81647247'}],'CT original screenshot identities')
  need(keyed(ev['confirmed_scratched'])==expected and len(ev['confirmed_scratched'])==len(expected)==13 and {(r,p):v for r,ps in reserves.items() for p,v in ps.items()}==expected and not notice['draw_ins'],'CT all original reserves explicitly withdrawn')
  need(keyed(notice['scratches'])=={**expected,**active_withdrawals} and len(notice['scratches'])==18,'CT complete supplied withdrawal inventory')
  composite={r:{p:'SCRATCHED' for p in ps} for r,ps in reserves.items()}
 need(set(reserves)<=set(wmap)|set(composite)|set(derived or {}),'full official entry roster required for every reserve race')
 now=datetime.fromisoformat(proof['verified_at'].replace('Z','+00:00'))
 cutoff=datetime.fromisoformat(notice['latest_notice_received_at'].replace('Z','+00:00'))
 admissions=[]
 for pr in proof['races']:
  n=pr['race_number'];orig=all_rows[n];official=pr['official'];out=needs[n]
  need(index(pr['original'])==orig and index(official)==orig,'original/official source inventory incomplete R'+str(n))
  statuses={str(x['program']):x['status'] for x in official}
  need(set(statuses.values())<={'ACTIVE','SCRATCHED','NOT_DRAWN'},'unresolved field R'+str(n))
  need(all(statuses.get(str(z['program']))=='SCRATCHED' for z in conditional['conditional_roster'] if z['race']==n and z['status']=='SCRATCHED'),'previously withdrawn source runner must remain scratched')
  need(index([x for x in official if x['status']=='ACTIVE'])==index([{'program':e['program_number'],'horse':e['horse_name']} for e in out['entries']]),'active field mismatch R'+str(n))
  need(index([x for x in official if x['status']=='SCRATCHED'])==index([{'program':e['program_number'],'horse':e['horse_name']} for e in out['scratches']]),'scratch field mismatch R'+str(n))
  if n not in reserves:continue
  if derived is not None:
   need(statuses==derived[n],'source-derived roster differs')
   admissions.extend((n,p) for p in reserves[n] if statuses[p]=='ACTIVE')
   continue
  if n in composite:
   need(set(composite[n])==set(reserves[n]) and all(statuses[p]==v for p,v in composite[n].items()),'explicit reserve disposition differs')
   withdrawn={str(x['program']) for x in notice['scratches'] if int(x['race'])==n}
   need(set(p for p,v in statuses.items() if v=='SCRATCHED')==withdrawn and all(v==('SCRATCHED' if p in withdrawn else 'ACTIVE') for p,v in statuses.items()),'complete owner-notice field differs')
   admissions.extend((n,p) for p in reserves[n] if statuses[p]=='ACTIVE')
   continue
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
