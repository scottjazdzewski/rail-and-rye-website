"""Append-only scratch intake. Each job processes all selected independent tracks.
No scoring, source inference or private data in queue manifests.
"""
from pathlib import Path
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import json,re,sys,subprocess,os,hashlib
ROOT=Path('private-ingest/scratch-release')
def select(records,date):
    # An explicit, immutable replacement chain is allowed for a corrected
    # packet on the SAME notice. Unlinked conflicts, forks and cycles stay held.
    # The publisher independently decrypts the predecessor and binds evidence.
    grouped={}
    for p,m in records:
        if m.get('date')!=date:continue
        slug=m.get('slug','');h=m.get('raw_sha256','')
        if not re.fullmatch(r'[a-z0-9-]+',slug) or not re.fullmatch(r'[a-f0-9]{64}',h) or not re.fullmatch(r'[a-f0-9]{64}',m.get('cipher_sha256','')):
            raise ValueError('Invalid queue identity')
        if not re.fullmatch(r'private-ingest/[a-zA-Z0-9/_-]+\.enc',m.get('path','')):raise ValueError('Invalid sealed path')
        stamp=m.get('notice_at')
        if stamp:
            t=datetime.fromisoformat(stamp.replace('Z','+00:00'))
            if t.utcoffset() is None:raise ValueError('Queue notice lacks timezone')
            order=t.timestamp()
        elif p.name=='current.json':order=-1
        else:raise ValueError('Immutable intake requires notice_at')
        parent=m.get('supersedes_raw_sha256')
        if parent is not None and (not stamp or not isinstance(parent,str) or not re.fullmatch('[a-f0-9]{64}',parent) or parent==h):
            raise ValueError('Invalid replacement identity')
        grouped.setdefault(slug,{}).setdefault(order,[]).append((p,m))
    selected=[]
    for slug,versions in grouped.items():
        order=max(versions);rows=versions[order];byhash={}
        for p,m in rows:
            h=m['raw_sha256']
            if h in byhash and byhash[h][1]!=m:raise ValueError('Conflicting duplicate packet manifest: '+slug)
            if h not in byhash or str(p)<str(byhash[h][0]):byhash[h]=(p,m)
        children={};roots=[]
        for h,(p,m) in byhash.items():
            parent=m.get('supersedes_raw_sha256')
            if parent is None:roots.append(h);continue
            if parent not in byhash or parent in children:raise ValueError('Missing or forked replacement chain: '+slug)
            old=byhash[parent][1]
            if old.get('notice_at')!=m.get('notice_at') or old.get('release_lane')!=m.get('release_lane'):
                raise ValueError('Replacement notice or lane differs: '+slug)
            children[parent]=h
        if len(roots)!=1:raise ValueError('Conflicting packets at identical notice revision: '+slug)
        seen=set();head=roots[0]
        while True:
            if head in seen:raise ValueError('Replacement cycle: '+slug)
            seen.add(head)
            if head not in children:break
            head=children[head]
        if len(seen)!=len(byhash):raise ValueError('Disconnected replacement chain: '+slug)
        selected.append((order,byhash[head][0],slug))
    return [p for _,p,_ in sorted(selected,key=lambda x:(x[0],x[2]))]
def intake_gaps(date, records, expected):
    """A supplied notice remains open until its track has a current sealed packet."""
    if expected is None:return []
    if expected.get('date')!=date or expected.get('schema_version')!=1 or not isinstance(expected.get('tracks'),dict):
        raise ValueError('Invalid expected scratch intake ledger')
    selected={m['slug']:m for m in records}
    gaps=[]
    for slug,entry in expected['tracks'].items():
        if not re.fullmatch(r'[a-z0-9-]+',slug) or not isinstance(entry.get('minimum_scratches'),int) or entry['minimum_scratches']<0:
            raise ValueError('Invalid expected scratch track')
        stamp=datetime.fromisoformat(entry['notice_at'].replace('Z','+00:00'))
        if stamp.utcoffset() is None:raise ValueError('Intake timestamp lacks timezone')
        m=selected.get(slug)
        if not m or not m.get('notice_at') or datetime.fromisoformat(m['notice_at'].replace('Z','+00:00'))<stamp:
            gaps.append(slug)
    return sorted(gaps)

def completion_gaps(date, records, expected):
    """A production intake is mandatory before a packet is sealed or published."""
    gaps=intake_gaps(date,records,expected)
    if date>='2026-12-12':
        if expected is None or not expected.get('tracks'):
            return sorted(set(gaps+['EXPECTED_INTAKE_LEDGER']))
        gaps.extend(m['slug'] for m in records if m['slug'] not in expected['tracks'])
    return sorted(set(gaps))

def receipt_state(m,get_receipt,minimum_scratches=0):
    """Only authenticated immutable receipts may suppress completed work."""
    root='production/scratch-release/'+m['date']+'/'+m['slug']+'/'
    h=m['raw_sha256']
    def verified(kind,status,hash_key):
        obj=get_receipt(root+kind+'/'+h+'.json')
        if obj is None:return None
        raw,metadata=obj
        r=json.loads(raw)
        if (metadata.get(hash_key)!=hashlib.sha256(raw).hexdigest()
            or metadata.get('customer_publish_approved')!='true'
            or r.get('schema_version')!=1 or r.get('status')!=status
            or (r.get('date'),r.get('slug'),r.get('packet_sha256'))!=(m['date'],m['slug'],h)):
            raise ValueError('Invalid '+kind+' checkpoint')
        return r,hashlib.sha256(raw).hexdigest()
    if m.get('release_lane')=='SCRATCH_CORE_ONLY_V1':
        core=verified('core-receipts','VERIFIED_SCRATCH_CORE_RELEASE','content_sha256')
        if core is None:return 'PENDING'
        r,_=core
        suffix=m['date']+'/'+m['slug']+'.json'
        expected={'projections/dashboard/'+suffix,'projections/f4-ordered/'+suffix,'projections/qa/'+m['date']+'/final-fields/'+m['slug']+'.json','race-day-pulse/same-state/'+suffix}
        if set(r.get('objects',{}))!=expected or not all(isinstance(v,str) and re.fullmatch('[a-f0-9]{64}',v) for v in r['objects'].values()):
            raise ValueError('Core publication checkpoint incomplete')
        if minimum_scratches and (not isinstance(r.get('scratches'),int) or r['scratches']<minimum_scratches):
            raise ValueError('Core receipt does not cover expected withdrawals')
        delivered=verified('core-delivery-receipts','VERIFIED_CORE_CUSTOMER_DELIVERY','sha256')
        if delivered is not None:
            if delivered[0].get('release_receipt_sha256')!=core[1]:raise ValueError('Core delivery hash mismatch')
            return 'CORE_DELIVERED'
        return 'CORE_PUBLISHED'
    delivered=verified('delivery-receipts','VERIFIED_CUSTOMER_DELIVERY','sha256')
    released=verified('receipts','VERIFIED_SCRATCH_RELEASE','content_sha256')
    if released is not None:
        release,digest=released
        expected={ 'projections/dashboard/'+m['date']+'/'+m['slug']+'.json',
                   'projections/f4-ordered/'+m['date']+'/'+m['slug']+'.json',
                   'projections/qa/'+m['date']+'/final-fields/'+m['slug']+'.json',
                   'race-day-pulse/same-state/'+m['date']+'/'+m['slug']+'.json',
                   'racing-intelligence/product-tabs/pick-tickets/'+m['date']+'/'+m['slug']+'.json',
                   'production/supplements/'+m['date']+'/'+m['slug']+'/pick-menu.json' }
        objects=release.get('objects',{})
        if set(objects)!=expected or not all(isinstance(v,str) and re.fullmatch(r'[a-f0-9]{64}',v) for v in objects.values()):
            raise ValueError('Publication checkpoint incomplete')
        if minimum_scratches and (not isinstance(release.get('scratches'),int) or release['scratches']<minimum_scratches):
            raise ValueError('Publication does not cover expected withdrawal count')
        if delivered is not None:
            if delivered[0].get('release_receipt_sha256')!=digest:
                raise ValueError('Delivery checkpoint publication hash mismatch')
            return 'DELIVERED'
        return 'PUBLISHED'
    if delivered is not None:raise ValueError('Delivery checkpoint without publication')
    return 'PENDING'
def plan_queue(records,date,expected):
    """Quarantine bad tracks and never dispatch an obsolete or unregistered notice."""
    groups={};issues={}
    for p,m in records:
        if not isinstance(m,dict):
            issues[str(p)]="Malformed manifest";continue
        if m.get('date')!=date:continue
        slug=m.get('slug')
        if not isinstance(slug,str) or not re.fullmatch(r'[a-z0-9-]+',slug):
            issues[str(p)]="Invalid track identity";continue
        groups.setdefault(slug,[]).append((p,m))
    # A corrupt file without a trustworthy track identity may be a newer
    # notice for any track; never dispatch an older packet on that assumption.
    if issues:
        issues['EXPECTED_INTAKE_LEDGER']='Unidentified malformed intake; cannot establish current track coverage'
        return [],issues
    selected=[]
    for slug,rows in groups.items():
        try:
            # A conflicting or corrupt track cannot hold any other track.
            # A core packet and finished packet may legitimately share the
            # same official notice. Newer notice supersedes both older lanes.
            lane=lambda m:'core' if m.get('release_lane')=='SCRATCH_CORE_ONLY_V1' else 'full'
            bypath=dict(rows)
            def order(p):
                m=bypath[p];stamp=m.get('notice_at')
                if not stamp:
                    if p.name=='current.json':return -1
                    raise ValueError('Immutable intake requires notice_at')
                dt=datetime.fromisoformat(stamp.replace('Z','+00:00'))
                if dt.utcoffset() is None:raise ValueError('Queue notice lacks timezone')
                return dt.timestamp()
            # Establish the newest notice before quarantining either product lane.
            latest=max(order(p) for p,m in rows)
            current=[(p,m) for p,m in rows if order(p)==latest]
            kinds={lane(m) for p,m in current}
            for kind in ('full','core'):
                group=[(p,m) for p,m in current if lane(m)==kind]
                if not group:continue
                try:selected.extend(select(group,date))
                except (ValueError,TypeError,KeyError,AttributeError,OverflowError) as exc:
                    issues[slug+':'+kind if len(kinds)>1 else slug]=str(exc)
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError) as exc:
            issues[slug]=str(exc)
    lookup={p:m for p,m in records if isinstance(m,dict)}
    try:
        gaps=completion_gaps(date,[lookup[p] for p in selected],expected)
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError) as exc:
        issues['EXPECTED_INTAKE_LEDGER']=str(exc)
        return [],issues
    for slug in gaps:issues.setdefault(slug,'Missing, stale, or unregistered packet')
    if 'EXPECTED_INTAKE_LEDGER' in issues:return [],issues
    selected=[p for p in selected if lookup[p]['slug'] not in issues]
    selected.sort(key=lambda p:(datetime.fromisoformat(lookup[p]['notice_at'].replace('Z','+00:00')).timestamp() if lookup[p].get('notice_at') else -1,lookup[p]['slug'],lookup[p].get('release_lane')=='SCRATCH_CORE_ONLY_V1'))
    return selected,issues

def main():
    now=datetime.now(ZoneInfo('America/New_York'))
    # Racing date follows the 03:00 ET storefront boundary.
    date=(now-timedelta(hours=3)).date().isoformat()
    paths=sorted((ROOT/'queue'/date).glob('*.json'))
    # Legacy pointer is fallback only. Immutable queue supersedes it.
    records=[]
    for p in paths:
        try:records.append((p,json.loads(p.read_text())))
        except (OSError,ValueError):records.append((p,None))
    # Never fall back to a mutable pointer if the immutable queue exists,
    # even if the immutable entries are unreadable.
    if not paths and (ROOT/'current.json').is_file():
        p=ROOT/'current.json'
        try:records.append((p,json.loads(p.read_text())))
        except (OSError,ValueError):records.append((p,None))
    ledger=ROOT/'expected'/ (date+'.json')
    try:expected=json.loads(ledger.read_text()) if ledger.is_file() else None
    except (OSError,ValueError):expected={}
    jobs,issues=plan_queue(records,date,expected)
    gaps=list(issues)
    for slug in gaps:print('SCRATCH_INTAKE_QUARANTINED',slug,issues[slug][:200],flush=True)
    if 'EXPECTED_INTAKE_LEDGER' in issues:raise SystemExit('Missing or invalid expected intake; no writes')
    minimum={k:v['minimum_scratches'] for k,v in (expected or {}).get('tracks',{}).items()}
    import boto3
    from botocore.exceptions import ClientError
    from pick_private_score_bridge import BUCKET
    client=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
    def get_receipt(key):
        try:o=client.get_object(Bucket=BUCKET,Key=key)
        except ClientError as e:
            if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
            raise
        return o['Body'].read(),o['Metadata']
    failed=[];full_published=set();full_delivered=set()
    for p in jobs:
        m=json.loads(p.read_text());print('SCRATCH_QUEUE_TRACK',m['slug'],flush=True)
        try:
            track=m['slug'];core=m.get('release_lane')=='SCRATCH_CORE_ONLY_V1'
            if core and track in full_published:continue
            state=receipt_state(m,get_receipt,minimum.get(track,0))
            if core:
                if state=='PENDING':
                    r=subprocess.run([sys.executable,'scripts/publish_scratch_release.py','--manifest',str(p),'--minimum-scratches',str(minimum.get(track,0))])
                    if r.returncode:failed.append(track);continue
                    state=receipt_state(m,get_receipt,minimum.get(track,0))
                if state=='CORE_PUBLISHED':
                    r=subprocess.run([sys.executable,'scripts/verify_scratch_release.py','--manifest',str(p)])
                    if not r.returncode:state=receipt_state(m,get_receipt,minimum.get(track,0))
                print('CORE_STATE',track,state,'PICK_PENDING',flush=True)
                failed.append(track);continue
            if state=='DELIVERED':
                full_published.add(track);full_delivered.add(track)
                print('DELIVERY_ALREADY_VERIFIED',m['slug'],flush=True);continue
            if m.get('release_lane')=='OAKLAWN_20261211_SUPPLEMENT_DELTA_V1':
                if (m['date'],m['slug'])!=('2026-12-11','oaklawn-park'):raise ValueError('Invalid supplemental delta authority')
                r=subprocess.run([sys.executable,'scripts/oaklawn_1211_delta.py','--manifest',str(p)])
                if r.returncode or receipt_state(m,get_receipt,minimum.get(m['slug'],0))!='DELIVERED':failed.append(m['slug'])
                continue
            if state=='PUBLISHED':
                full_published.add(track)
                print('PUBLICATION_ALREADY_VERIFIED_RESUME_DELIVERY_ONLY',m['slug'],flush=True)
            else:
                r=subprocess.run([sys.executable,'scripts/publish_scratch_release.py','--manifest',str(p),'--minimum-scratches',str(minimum.get(m['slug'],0))])
                # A process can fail after committing a receipt; reconcile before fallback.
                state=receipt_state(m,get_receipt,minimum.get(track,0))
                if state in ('PUBLISHED','DELIVERED'):full_published.add(track)
                if r.returncode and state not in ('PUBLISHED','DELIVERED'):
                    # Full packet may have committed a separately certified core.
                    core_manifest=dict(m,release_lane='SCRATCH_CORE_ONLY_V1')
                    core_state=receipt_state(core_manifest,get_receipt,minimum.get(track,0))
                    if core_state=='CORE_PUBLISHED':
                        check=subprocess.run([sys.executable,'scripts/verify_scratch_release.py','--manifest',str(p),'--core-only'])
                        if not check.returncode:core_state=receipt_state(core_manifest,get_receipt,minimum.get(track,0))
                    if core_state in ('CORE_PUBLISHED','CORE_DELIVERED'):
                        print('CORE_STATE',track,core_state,'PICK_PENDING',flush=True)
                    failed.append(track);continue
                if state=='DELIVERED':full_delivered.add(track);continue
            r=subprocess.run([sys.executable,'scripts/verify_scratch_release.py','--manifest',str(p)])
            if r.returncode:failed.append(m['slug'])
            elif receipt_state(m,get_receipt,minimum.get(m['slug'],0))!='DELIVERED':
                failed.append(m['slug'])
            else:full_delivered.add(track)
        except Exception as exc:
            failed.append(m['slug'])
            print('SCRATCH_QUEUE_TRACK_HELD',m['slug'],type(exc).__name__,str(exc)[:200],flush=True)
    outstanding=sorted((set(failed)-full_delivered)|set(gaps))
    print('SCRATCH_INTAKE_OUTSTANDING',len(outstanding),','.join(outstanding),flush=True)
    if outstanding:
        print('SCRATCH_QUEUE_INCOMPLETE',','.join(outstanding),flush=True)
        raise SystemExit('Held or missing tracks: '+', '.join(outstanding))
    print('SCRATCH_QUEUE_COMPLETE',len(jobs),'of',len(jobs),'tracks; expected intake reconciled',flush=True)
if __name__=='__main__':main()
