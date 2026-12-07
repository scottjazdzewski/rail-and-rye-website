"""Read-only check of actual stored confidence metadata and paid customer serializer."""
import json,os,subprocess
from pathlib import Path
import boto3
from daily_release import open_sealed
from pci_card_overlay import load_bundle,overlay,compact,need,sha
from pci_scratch_guard import verified_scratch_overlay
from pick_private_score_bridge import BUCKET,REPO

def main():
    need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Repository scope')
    D=json.loads(Path('private-ingest/daily-release/current.json').read_text())['date']
    ledger,manifest=load_bundle(D,open_sealed)
    s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
    def get(key):
        o=s.get_object(Bucket=BUCKET,Key=key)
        return o['Body'].read(),o['Metadata']
    counts={'H':0,'M':0,'L':0}
    held=[]
    races=0
    for slug,t in ledger['tracks'].items():
        raw,md=get('projections/dashboard/'+D+'/'+slug+'.json')
        fb,fm=get('projections/f4-ordered/'+D+'/'+slug+'.json')
        c=json.loads(raw)
        need(md.get('customer_publish_approved')=='true' and fm.get('customer_publish_approved')=='true','Unapproved stored card')
        if c['projection_status']=='prescratch':
            expected,report=overlay(raw,t,morning=True)
        else:
            cr,_=get('projections/qa/'+D+'/conditional-roster/'+slug+'.json')
            expected,report=verified_scratch_overlay(c,t,json.loads(cr)['conditional_roster'])
        need(all(md.get(k)==v for k,v in expected.items()),'Missing or wrong actual stored PCI metadata '+slug)
        x={'raw':raw.decode(),'meta':md,'ordered':fb.decode(),'track':t['track'],'date':D}
        p=subprocess.run(['node','scripts/verify_pci_reader.mjs'],input=compact(x),capture_output=True)
        need(p.returncode==0,'Actual stored customer-reader gate '+slug)
        a=json.loads(p.stdout)
        need(a['rated']==report['rated'],'Stored reader count '+slug)
        for k,v in a['levels'].items():counts[k]+=v
        races+=len(c['races'])
        if report['held_races']:held.append({'track':slug,'races':report['held_races']})
        print('STORED_PCI_CUSTOMER_READER_PASS',slug,len(c['races']),a['rated'],flush=True)
    need(races==manifest['races'],'Race inventory')
    print('STORED_PCI_VERIFICATION',json.dumps({'date':D,'tracks':len(ledger['tracks']),'races':races,'rated':sum(counts.values()),'levels':counts,'held':held,'storage_writes':0}),flush=True)
if __name__=='__main__':main()
