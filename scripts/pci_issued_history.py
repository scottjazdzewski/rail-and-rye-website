"""Recover only a missing track from the same-day sealed PCI history.
Every recovered ledger must match the already approved immutable morning revision.
"""
import json,os,re,urllib.request,urllib.parse
from pci_card_overlay import load_bundle,validate_ledger,overlay,sha,need,h64

REPO='scottjazdzewski/rail-and-rye-website'

def history(date):
    need(re.fullmatch(r'\d{4}-\d{2}-\d{2}',date) is not None,'PCI history date')
    head=os.environ.get('GITHUB_SHA','');need(re.fullmatch(r'[a-f0-9]{40}',head) is not None,'PCI history workflow commit')
    need(os.environ.get('GITHUB_REPOSITORY')==REPO,'PCI history repository')
    path='private-ingest/'+date.replace('-','')+'/pci-manifest.json'
    query=urllib.parse.urlencode({'path':path,'sha':head,'per_page':32})
    headers={'Accept':'application/vnd.github+json','User-Agent':'RailRyeIssuedPCI/1'}
    token=os.environ.get('GITHUB_TOKEN')
    if token:headers['Authorization']='Bearer '+token
    def read(url,headers,limit):
        with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=12) as r:b=r.read(limit+1)
        need(len(b)<=limit,'PCI history response too large');return b
    commits=json.loads(read('https://api.github.com/repos/'+REPO+'/commits?'+query,headers,2000000))
    need(isinstance(commits,list) and len(commits)<=32,'PCI history response')
    for item in commits:
        ref=item['sha'];need(re.fullmatch(r'[a-f0-9]{40}',ref) is not None,'PCI history commit')
        prefix='https://raw.githubusercontent.com/'+REPO+'/'+ref+'/'
        public={'User-Agent':'RailRyeIssuedPCI/1'}
        manifest=json.loads(read(prefix+path,public,32000))
        yield ref,manifest,lambda prefix=prefix:read(prefix+path.rsplit('/',1)[0]+'/pci.enc.txt',public,1000000).strip()

def issued_track(date,slug,open_sealed,get,morning,history_source=history,current_loader=load_bundle):
    from pathlib import Path
    from native_supplement_scope import select_keys,primary_keys
    stage_key,_=select_keys(get,date,slug)
    if stage_key!=primary_keys(date)[0]:
        folder=Path('private-ingest/native-supplement')/date/slug
        b,m=load_bundle(date,open_sealed,folder=folder)
        t=b['tracks'].get(slug)
        staged=get(stage_key)
        stage=json.loads(staged['raw'])
        need(m['source_sha256']==stage['source_sha256'] and t is not None and morning,'Supplement PCI scope')
        raw=morning['raw'].encode();card=json.loads(raw)
        need(t['morning_card_sha256']==sha(raw)==stage['tracks'][0]['dashboard_sha256'] and t['f4_sha256']==card['model_receipts']['f4_sha256'],'Supplement PCI original card')
        _,pr=overlay(raw,t,morning=True)
        key='production/pci/'+date+'/'+slug+'/'+pr['rated_sha256']+'.json';receipt=get(key)
        expected={'schema_version':1,'status':'VERIFIED_PCI_DISPLAY_PARTIAL' if pr['held_races'] else 'VERIFIED_PCI_DISPLAY_REVISION','date':date,'slug':slug,'ledger_sha256':b['ledger_sha256'],'rules_sha256':b['rules_sha256'],'checkpoint_sha256':t['checkpoint_sha256'],'tri_sha256':t['tri_sha256'],'f4_sha256':t['f4_sha256'],**pr}
        need(receipt and receipt['meta'].get('customer_publish_approved')=='true' and receipt['meta'].get('sha256')==sha(receipt['raw'].encode()) and json.loads(receipt['raw'])==expected,'Supplement PCI issued receipt')
        return t
    bundle,manifest=current_loader(date,open_sealed)
    if slug in bundle['tracks']:return bundle['tracks'][slug]
    # Normal complete-slate publication makes no history request or extra read.
    # Missing track only: independently issued morning stage and PCI receipt
    # determine authority, never the recovery packet or commit message.
    staged=get('projections/qa/'+date+'/staged-release.json')
    need(staged and staged['meta'].get('customer_publish_approved')=='true' and morning,'PCI issued stage absent')
    stage=json.loads(staged['raw']);need(stage['schema_version']==1 and stage['status']=='VERIFIED_STAGED' and stage['race_date']==date and staged['meta'].get('release_at')==stage['release_at'] and h64(stage['source_sha256']),'PCI issued stage identity')
    tracks=[t for t in stage['tracks'] if t['slug']==slug];need(len(tracks)==1,'PCI issued track absent or duplicate')
    raw=morning['raw'].encode();card=json.loads(raw)
    need(sha(raw)==tracks[0]['dashboard_sha256'] and card['track_name']==tracks[0]['name'] and card['race_date']==date and card['projection_status']=='prescratch','PCI immutable issued morning identity')
    seen={manifest['raw_sha256']}
    for ref,m,encrypted in history_source(date):
        if m.get('raw_sha256') in seen or m.get('date')!=date or m.get('source_sha256')!=stage['source_sha256']:continue
        seen.add(m['raw_sha256']);b=validate_ledger(open_sealed(encrypted(),m['cipher_sha256'],m['raw_sha256'],500000),m)
        t=b['tracks'].get(slug)
        if t is None:continue
        if t['morning_card_sha256']!=sha(raw) or t['f4_sha256']!=card['model_receipts']['f4_sha256']:continue
        _,pr=overlay(raw,t,morning=True)
        key='production/pci/'+date+'/'+slug+'/'+pr['rated_sha256']+'.json';receipt=get(key)
        expected={'schema_version':1,'status':'VERIFIED_PCI_DISPLAY_PARTIAL' if pr['held_races'] else 'VERIFIED_PCI_DISPLAY_REVISION','date':date,'slug':slug,'ledger_sha256':b['ledger_sha256'],'rules_sha256':b['rules_sha256'],'checkpoint_sha256':t['checkpoint_sha256'],'tri_sha256':t['tri_sha256'],'f4_sha256':t['f4_sha256'],**pr}
        need(receipt and receipt['meta'].get('customer_publish_approved')=='true' and receipt['meta'].get('sha256')==sha(receipt['raw'].encode()) and json.loads(receipt['raw'])==expected,'PCI historical ledger has no matching approved issued receipt')
        print('PCI_ISSUED_TRACK_RECOVERED',date,slug,ref,flush=True);return t
    raise ValueError('No exact previously approved PCI history for '+date+'/'+slug)
