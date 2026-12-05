"""Stage only the retained three-track finished Pick packet, before first post."""
from daily_release import *
D='2026-12-05';P=Path('private-ingest/20261205/supplements')
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Unauthorized')
ctl=json.loads((P/'pick-control.json').read_text())
need(ctl['date']==D and ctl['policy']=='CSF-1.4' and ctl['tracks']==3 and ctl['sequences']==39,'Scope')
finished=open_sealed((P/'finished-picks.enc.txt').read_bytes().strip(),ctl['cipher_sha256'],ctl['raw_sha256'],4000000)
need(finished['policy']=='CSF-1.4' and len(finished['tracks'])==3,'Finished scope')
now=datetime.now(ZoneInfo('America/New_York'));need(now.date().isoformat()==D,'Racing day')
st=Storage(False);root='projections/qa/'+D+'/'
mb,md=st.get(root+'staged-release.json');need(mb and sha(mb)=='211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf' and md.get('customer_publish_approved')=='true','Original approved manifest')
m=json.loads(mb);local=json.loads((P/'manifest.json').read_text());held=[];done=0
for t in local['tracks']:
 slug=t['slug'];name=t['name']
 try:
  existing,_=st.get('racing-intelligence/product-tabs/pick-tickets/'+D+'/'+slug+'.json')
  if existing:
   print('EXISTING_PICK_PRESERVED',slug,flush=True);done+=1;continue
  pb,pm=st.get(root+'supplemental-release/'+slug+'.json');need(pb and pm.get('customer_publish_approved')=='true','Supplement approval')
  p=json.loads(pb);mt=p['track'];need(p['status']=='VERIFIED_SUPPLEMENT' and p['original_manifest_sha256']==sha(mb) and p['source_sha256']==m['source_sha256'] and mt['name']==name,'Supplement identity')
  cb,cm=st.get('projections/dashboard/'+D+'/'+slug+'.json');need(cb and sha(cb)==mt['dashboard_sha256'] and cm.get('customer_publish_approved')=='true','Current card changed')
  card=json.loads(cb);need(card['projection_status']=='prescratch' and card['track_name']==name,'Card identity')
  first=min(datetime.combine(now.date(),datetime.strptime(r['post_time_et'].replace(' ET',''),'%I:%M %p').time(),now.tzinfo) for r in card['races'])
  need(first-datetime.now(now.tzinfo)>=timedelta(seconds=60),'First-post guard')
  d=open_sealed((P/(slug+'.enc.txt')).read_bytes().strip(),t['cipher_sha256'],t['raw_sha256'],200000)
  need(compact(d['card'])==cb,'Card identity')
  r=json.loads(d['tri_receipt_raw']);f=json.loads(d['f4_receipt_raw'])
  need(sha(d['tri_receipt_raw'].encode())==card['model_receipts']['tri_sha256'] and sha(d['f4_receipt_raw'].encode())==card['model_receipts']['f4_sha256'],'Receipt identity')
  fr=[q for q in finished['tracks'] if q['track']==name];need(len(fr)==1,'Finished track')
  control={'pick_specs':{name:ctl['pick_specs'][name]}}
  proof={'track':mt,'receipt':r,'f4':f,'scoring_pdf_sha256':d['scoring_pdf_sha256']}
  run=subprocess.run(['node','scripts/build_daily_pick_stage.mjs'],input=compact({'manifest':m,'cards':[card],'proofs':[proof],'control':control,'finished':{**finished,'tracks':fr}}),capture_output=True)
  need(run.returncode==0,'Pick qualification '+run.stderr.decode(errors='replace')[-450:])
  b=run.stdout;stage=json.loads(b);need(len(stage['tracks'])==1 and len(stage['tracks'][0]['card']['sequences'])==len(fr[0]['sequences']),'Exact sequence inventory')
  st.put('pick-tickets/staging/'+D+'/supplements/'+slug+'.json',b,{'stage_only':'true','sha256':sha(b),'release_at':m['release_at'],'source_sha256':m['source_sha256'],'customer_publish_approved':'false','source_kind':'OWNER_APPROVED_LATE_TRACK_V1'})
  print('SUPPLEMENT_PICK_STAGE_PASS',slug,len(fr[0]['sequences']),flush=True);done+=1
 except Exception as e:
  print('SUPPLEMENT_PICK_HOLD',slug,str(e)[:500],flush=True);held.append(slug)
need(not held and done==3,'Held '+str(held))
