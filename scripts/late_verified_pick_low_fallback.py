"""Owner-approved low confidence for the two exact held fields; frozen PCI remains partial."""
import json,subprocess
from pathlib import Path
from datetime import datetime,date,timedelta,timezone
from decimal import Decimal,ROUND_HALF_UP
from zoneinfo import ZoneInfo
from daily_release import Storage,open_sealed,sha,compact,need,late_pick_guard,commit_pick_plan
def stable(a):return json.dumps(a,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)
def utc(t):return t.isoformat().replace('+00:00','Z')
def now():return datetime.now(timezone.utc)
POL='7c2015e6fc263c81be19cc1205e04ba36cba6a71072371dc603124b9a4aacd6c'
SCOPE='OWNER_AUTHORIZED_INITIAL_MORNING_V1'
AUTH='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1'
FORM='RR-PICK-COMPETITIVE-INTEGRATION-QUAL-V3'
def run(control):
 D=control['date'];due=control['release_at'];src=control['source_sha256'];mh=control['core_manifest_sha256']
 need(D=='2026-12-18' and mh=='7fa73eb74d86cb8ef78eb1354274b3e1be547ecde64ec64e736ba6eb2ba1e9c1' and now().astimezone(ZoneInfo('America/New_York')).date().isoformat()==D,'Exact same date authority')
 pk=control['packet'];p=Path('private-ingest')/D.replace('-','')
 enc=b''.join((p/f'pick-low-part{i:02d}.txt').read_bytes().strip() for i in range(pk['parts']))
 pack=open_sealed(enc,pk['cipher_sha256'],pk['raw_sha256'],4000000)
 need(pack['date']==D and pack['manifest_sha256']==mh,'Exact packet identity')
 st=Storage(False);mb,mm=st.get('projections/qa/'+D+'/staged-release.json')
 need(mb and sha(mb)==mh and mm.get('customer_publish_approved')=='true' and mm.get('release_at')==due,'Approved canonical manifest')
 m=json.loads(mb);need(m['race_date']==D and m['release_at']==due and m['source_sha256']==src,'Manifest lineage')
 selected=pack['tracks'];need(set(selected)=={'delta-downs','gulfstream-park'},'Exact eligible subset')
 held={x['track']:x for x in m.get('pci_held_fields',[])}
 need(held=={'Delta Downs':{'track':'Delta Downs','races':[3],'runners':7},'Gulfstream Park':{'track':'Gulfstream Park','races':[3],'runners':7}},'Exact approved held fields')
 m={**m,'tracks':[t for t in m['tracks'] if t['slug'] in selected]}
 cards=[];proofs=[];raws={};ledgers={};refs=[];specs={};pins={};guards=[];prepared=[];coupled_specs={};explicit_specs={}
 for t in m['tracks']:
  slug=t['slug'];name=t['name'];need(name in held,'Owner approved confidence-held source')
  row=selected[slug];x=row['candidate'];proof=row['proof']
  key='projections/dashboard/'+D+'/'+slug+'.json';raw,md=st.get(key)
  need(raw and sha(raw)==x['source_card_sha256']==t['dashboard_sha256'] and md.get('customer_publish_approved')=='true' and md.get('release_at')==due,'Approved exact card '+slug)
  c=json.loads(raw);receipts=c['model_receipts'];need(c['track_name']==name==x['track'] and c['race_date']==D and c['projection_status']=='prescratch' and receipts==x['model_receipts'] and x['core_manifest_sha256']==mh,'Source identity')
  need(sha(proof['tri_receipt_raw'].encode())==receipts['tri_sha256'] and sha(proof['f4_receipt_raw'].encode())==receipts['f4_sha256'],'Frozen score receipts')
  mapping=md['pci_levels'];need(sha(mapping.encode())==md['pci_levels_sha256'] and md['pci_parent_sha256']==md['pci_morning_sha256']==sha(raw) and md['pci_policy']=='RR_PCI_V08_MORNING_FROZEN','Frozen PCI source')
  levels=dict(v.split('=') for v in mapping.split(','));rating={};fields={};posts={};lr=[];rated=json.loads(raw);fallback=[]
  for r in rated['races']:
   n=str(r['race_number']);rating[n]={};fields[n]={};posts[n]=r['post_time_et']
   need(set(row['roster'][n])=={e['program_number'] for e in r['entries']},'Timeform prescratch roster')
   for e in r['entries']:
    prog=e['program_number'];need(prog.isdigit(),'Unverified coupling');level=levels.get(n+'/'+prog)
    if n=='3':
     need(level is None and len(r['entries'])==7,'Exact unscored held field');fallback.append([int(n),prog,e['horse_name']]);level='L'
    else:
     need(level in ('H','M','L'),'Actual PCI rating');e['prediction_confidence']=level;lr.append([int(n),prog,e['horse_name'],level])
    rating[n][prog]=level;fields[n][prog]=format(Decimal(str(e['win_probability_exact'])),'f')
  need(len(lr)==len(levels)==t['runners']-7 and len(fallback)==7 and sha(compact(rated))==md['pci_rated_sha256'],'Exact rated PCI checksum')
  ledgers[slug]={'morning_card_sha256':sha(raw),**receipts,'rows':lr,'held_fields':fallback}
  guards.append({'card':{'post_times_by_race':posts},'canonical_source':{'key':key,'sha256':sha(raw)}})
  identity={'date':D,'track':name,'source_card_sha256':sha(raw)}
  menu={**identity,'status':'VERIFIED_MENU','source_basis':'TIMEFORM_WITH_OWNER_MINIMUM_FALLBACK','pools':[],'coupled_interests':{}}
  notice={**identity,'status':'VERIFIED_ROSTER','source_basis':'TIMEFORM_PRESCRATCH_ORIGINAL_NOT_CURRENT_SCRATCH_NOTICE','original_pdf_sha256':proof['original_pdf_sha256'],'active_programs':row['roster'],'conditional_exclusions':proof['conditional_roster']}
  confidence={**identity,'status':'VERIFIED_CONFIDENCE','model_receipts':receipts,'ratings':rating,'fallback_policy':'OWNER_LOW_CONFIDENCE_FALLBACK_V1','fallback_fields':fallback}
  specs[name]=[];explicit_specs[name]=[];expected=[];sequences=[]
  bypool={q['pool']['id']:q for q in x['audit']}
  for v in x['menu']:
   rs=v['races'];n=len(rs);k=v['id'];unit=v['base_cents'];minimum=v['minimum_total_cents']
   ptime=datetime.combine(date.fromisoformat(D),datetime.strptime(posts[str(rs[0])],'%I:%M %p ET').time(),ZoneInfo('America/New_York')).astimezone(timezone.utc)
   pool={'id':k,'name':v['name'],'races':rs,'unit_cents':unit,'minimum_total_cents':minimum,'currency':'USD','post_time_utc':utc(ptime),'minimum_evidence':v['minimum_evidence'],'currency_evidence':'US racing venue; USD','denomination_evidence':v['text'],'source_text':v['text']}
   menu['pools'].append(pool)
   if rs==list(range(rs[0],rs[0]+n)):specs[name].append([n,[rs[0]],unit])
   else:explicit_specs[name].append([v['name'],rs[0],rs[-1],unit,rs])
   f={str(r):fields[str(r)] for r in rs};m0={'pool_id':k,'name':pool['name'],'start_race':rs[0],'end_race':rs[-1],'leg_races':rs,'unit_cents':unit,'minimum_total_cents':minimum,'currency':'USD','post_time_utc':pool['post_time_utc'],'reference_state':'RECTANGLE','race_fields':[{'race_number':r,'programs':list(f[str(r)])} for r in rs],'review_probabilities':{r:{h:float(v) for h,v in a.items()} for r,a in f.items()},'exact_review_probabilities':f}
   expected.append({**m0,'maximum_status':'PLAY','field_state':'CURRENT','official_started':False})
   a=bypool[k];q=a['house_ticket'];hit=str((Decimal(q['hit'])*100).quantize(Decimal('.1'),rounding=ROUND_HALF_UP))+'%'
   need((3 not in rs or len(q['programs'][rs.index(3)])>=2) and a['pool']['unit_cents']==unit and q['cost_cents']>=minimum and a['minimum_feasible']['cost_cents']>=minimum,'Cached feasible reference minimum')
   sequences.append({**m0,'play_status':a['status'],'hit_rate_display':hit,'builder':{'enabled':True,'minimum_verified':True,'preview_only':True},'tickets':[{'role':'BEST_POSSIBLE','title':'Rail & Rye Ticket','unit_cents':unit,'combinations':q['combinations'],'total_cents':q['cost_cents'],'hit_rate_display':hit,'legs':[{'race_number':r,'programs':pg} for r,pg in zip(rs,q['programs'])]}]})
  mr,nr,cr=[stable(o) for o in (menu,notice,confidence)]
  source={'card_sha256':sha(raw),'menu_sha256':sha(mr.encode()),'notice_sha256':sha(nr.encode()),'pci_sha256':sha(cr.encode()),**receipts}
  audit=stable(x['audit']);ah=sha(audit.encode());audit+='\n'
  ex={'kind':'RR-PICK-V2-SOURCE-EXPECTATION-SHADOW','qualification_only':True,'release_eligible':False,'date':D,'track':name,'revision':1,'mode':'morning','policy':FORM,'policy_sha256':POL,'source':source,'parent_sha256':None,'parent_revision':None,'affected_races':[],'expected_sequences':expected}
  wire={'schema_version':2,'product_type':'pick_tickets','qualification_only':True,'release_eligible':False,'date':D,'track':name,'revision':1,'mode':'morning','parent_sha256':None,'formula_version':FORM,'policy_sha256':POL,'source_sha256':sha(raw),'notice_sha256':source['notice_sha256'],**receipts,'private_audit_sha256':ah,'locked_history_keys':[],'sequences':sequences}
  wr,sr=stable(wire),stable(ex);qp={'candidate_sha256':sha(wr.encode()),'source_expectation_sha256':sha(sr.encode()),'private_audit_sha256':ah}
  rv={'kind':AUTH,'scope':SCOPE,'policy_sha256':POL,'wire_raw':wr,'source_raw':sr,'official_menu_raw':mr,'official_notice_raw':nr,'confidence_raw':cr,'audit_raw':audit,'audit_file_sha256':sha(audit.encode()),'pins':qp}
  pn={'scope':SCOPE,'policy_sha256':POL,'parent_sha256':None,'source_card_sha256':sha(raw),**receipts,**{k:source[k] for k in ('menu_sha256','notice_sha256','pci_sha256')},**qp,'audit_file_sha256':rv['audit_file_sha256'],'late_initial_recovery':True,'fallback_policy':'OWNER_LOW_CONFIDENCE_FALLBACK_V1'}
  prepared.append((slug,name,rv,pn))
  cards.append(c);raws[slug]=raw.decode();proofs.append({'track':t,'track_code':row['track_code'],'receipt':json.loads(proof['tri_receipt_raw']),'f4':json.loads(proof['f4_receipt_raw']),'scoring_pdf_sha256':proof['scoring_pdf_sha256'],'original_pdf_sha256':proof['original_pdf_sha256'],'excluded':proof['conditional_roster']})
 # Actual R2 checks before the qualification clock; independently pinned source and original card.
 late_pick_guard(st,{'date':D,'release_at':due,'initial_release_mode':'late_initial_pick_only','tracks':guards},now(),mh)
 checked=now();clock={'now':utc(checked),'checked_at':utc(checked),'valid_until':utc(checked+timedelta(seconds=60)),'unissued_morning_verified':True}
 for slug,name,rv,pn in prepared:
  rv['clock']=clock;pn['review_clock_sha256']=sha(stable(clock).encode());refs.append({'track':name,'review':rv});pins[slug]=pn
 finished={'policy':AUTH,'scope':SCOPE,'mode':'morning','date':D,'schema_version':1,'tracks':refs}
 ctl={'mode':'late_initial_pick_only','finished_pick':{'policy':AUTH},'competitive_morning_scope':SCOPE,'competitive_morning_pins':pins,'pick_specs':specs,'explicit_pick_specs':explicit_specs,'coupled_interests':coupled_specs}
 x={'manifest':m,'cards':cards,'proofs':proofs,'control':ctl,'finished':finished,'pci':{'tracks':ledgers},'canonical_raws':raws,'staging_at':utc(now())}
 r=subprocess.run(['node','scripts/build_daily_pick_stage.mjs'],input=compact(x),capture_output=True)
 need(r.returncode==0,'Pick receiver: '+r.stderr.decode(errors='replace')[-1500:])
 batch=json.loads(r.stdout);counts=control['counts'];need(len(batch['tracks'])==counts['tracks'] and sum(len(t['card']['sequences']) for t in batch['tracks'])==counts['sequences'],'Exact sequence inventory')
 metadata={'stage_only':'true','sha256':sha(r.stdout),'release_at':due,'source_sha256':src,'customer_publish_approved':'false','competitive_morning_scope':SCOPE,'competitive_morning_control_sha256':sha(compact(control)),'late_initial_manifest_sha256':mh}
 # Preserve accepted initial and Oaklawn supplements. Write only the new tracks.
 main,mainmd=st.get('pick-tickets/staging/'+D+'/revision-0001.json')
 need(main and sha(main)==mainmd.get('sha256') and mainmd.get('stage_only')=='true' and json.loads(main)['release_at']==due and not any(row['card']['track'] in held for row in json.loads(main)['tracks']),'Existing initial stage authority')
 metadata['source_kind']='OWNER_APPROVED_LATE_TRACK_V1'
 for row in batch['tracks']:
  slug=row['canonical_source']['key'].rsplit('/',1)[-1].removesuffix('.json')
  out=compact({**batch,'tracks':[row]});key='pick-tickets/staging/'+D+'/supplements/'+slug+'.json'
  need(not st.get(key)[0],'Existing supplement must not be overwritten')
  commit_pick_plan(st,(key,out,{**metadata,'sha256':sha(out)},{'tracks':1,'sequences':len(row['card']['sequences'])}))
