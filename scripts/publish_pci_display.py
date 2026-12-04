"""One-time owner-authorized PCI display revision. No model or product rebuild."""
import argparse,json,os,subprocess,sys
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from daily_release import open_sealed
from pick_private_score_bridge import BUCKET,REPO
from pci_card_overlay import load_bundle,overlay,sha,compact,need
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--date',required=True);ap.add_argument('--verify-only',action='store_true');a=ap.parse_args();D=a.date
 need(os.environ['GITHUB_REPOSITORY']==REPO,'Wrong repository')
 if not a.verify_only:need(os.environ['GITHUB_REF']=='refs/heads/main' and datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Not authorized current date')
 p,m=load_bundle(D,open_sealed)
 c=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
 def get(k):
  try:
   o=c.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata'],o['ETag']
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None,{},None
   raise
 def verify(k,b,md):
  r,rm,_=get(k);need(r==b and all(rm.get(x)==y for x,y in md.items()),'Readback failure '+k)
 def put(k,b,md,etag):
  c.put_object(Bucket=BUCKET,Key=k,Body=b,Metadata=md,ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':etag} if etag else {'IfNoneMatch':'*'}))
 root='projections/qa/'+D+'/';st,sm,_=get(root+'staged-release.json');stage=json.loads(st);need(stage['race_date']==D and stage['source_sha256']==p['source_sha256'] and sm.get('customer_publish_approved')=='true' and stage['status']=='VERIFIED_STAGED','Original stage authority')
 byslug={x['slug']:x for x in stage['tracks']};need(set(byslug)==set(p['tracks']),'Stage inventory')
 plans=[];total=0;held=[];counts={'H':0,'M':0,'L':0}
 for slug,t in p['tracks'].items():
  k='projections/dashboard/'+D+'/'+slug+'.json';raw,md,etag=get(k);need(raw and md.get('customer_publish_approved')=='true','Missing approved current card '+slug)
  card=json.loads(raw);need(byslug[slug]['dashboard_sha256']==t['morning_card_sha256'],'Original staged parent '+slug)
  if card['projection_status']=='prescratch':
   need(md.get('source_sha256')==p['source_sha256'],'Morning source differs')
   meta,report=overlay(raw,t,morning=True)
  else:
   q,qm,_=get(root+'final-fields/'+slug+'.json');proof=json.loads(q);need(qm.get('customer_publish_approved')=='true' and proof['status']=='VERIFIED_FINAL_FIELD' and proof['dashboard_sha256']==sha(raw) and proof['official_changes_sha256']==card['model_receipts']['official_changes_sha256'],'Current scratch receipt differs')
   meta,report=overlay(raw,t)
  fk='projections/f4-ordered/'+D+'/'+slug+'.json';fb,fm,_=get(fk);need(fb and fm.get('customer_publish_approved')=='true' and sha(fb)==(byslug[slug]['ordered_sha256'] if card['projection_status']=='prescratch' else proof['ordered_sha256']),'F4 checksum differs')
  md2=md|meta;need(sum(len(k)+len(v) for k,v in md2.items())<=1900,'PCI metadata size cap')
  req={'raw':raw.decode(),'meta':md2,'ordered':fb.decode(),'track':card['track_name'],'date':D}
  v=subprocess.run(['node','scripts/verify_pci_reader.mjs'],input=compact(req),capture_output=True);need(v.returncode==0,'Customer reader gate '+slug+': '+v.stderr.decode(errors='replace')[-500:])
  res=json.loads(v.stdout);need(res['rated']==report['rated'],'Reader coverage');total+=res['rated']
  for l,n in res['levels'].items():counts[l]+=n
  if report['held_races']:held.append({'slug':slug,'races':report['held_races']})
  rec={'schema_version':1,'status':'VERIFIED_PCI_DISPLAY_REVISION','date':D,'slug':slug,'ledger_sha256':p['ledger_sha256'],'rules_sha256':p['rules_sha256'],'checkpoint_sha256':t['checkpoint_sha256'],'tri_sha256':card['model_receipts']['tri_sha256'],'f4_sha256':card['model_receipts']['f4_sha256'],'original_morning_card_sha256':t['morning_card_sha256'],**report}
  rb=compact(rec);rk='production/pci/'+D+'/'+slug+'/'+report['rated_sha256']+'.json';plans.append((k,raw,md,md2,etag,rk,rb,report['rated']))
  print('PCI_READER_PASS',slug,res['rated'],json.dumps(res['levels']),flush=True)
 if not a.verify_only:
  for k,raw,old,md,etag,rk,rb,n in plans:
   prior,rmd,_=get(rk)
   if prior:need(prior==rb and rmd.get('sha256')==sha(rb),'Existing PCI receipt differs')
   if not all(old.get(x)==y for x,y in md.items()):
    put(k,raw,md,etag)
   verify(k,raw,md)
   if not prior:put(rk,rb,{'customer_publish_approved':'true','sha256':sha(rb)},None)
   verify(rk,rb,{'sha256':sha(rb),'customer_publish_approved':'true'})
   print('PCI_R2_CUSTOMER_SOURCE_READBACK',k,n,flush=True)
 print('PCI_PUBLICATION_SUMMARY',json.dumps({'tracks':len(plans),'rated':total,'levels':counts,'held':held,'mode':'reader-replay' if a.verify_only else 'verified-R2-publication','pwin_runs':0,'f4_runs':0}),flush=True)
if __name__=='__main__':main()
