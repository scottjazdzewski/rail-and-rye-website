"""Append-only scratch intake. Each job processes all selected independent tracks.
No scoring, source inference or private data in queue manifests.
"""
from pathlib import Path
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import json,re,sys,subprocess,os,hashlib
from scratch_release_inventory import native_intake,release_object_keys,NATIVE_LANE
from production_queue_isolation import run_stage
ROOT=Path('private-ingest/scratch-release')
def select(records,date,conflicts=None,parent_pin=None,packet_pin=None,diagnostic=None,prepare=None,complete=None):
    selected={};latest_conflicts=set();ties={}
    for p,m in records:
        if m.get('date')!=date:continue
        slug=m.get('slug','');h=m.get('raw_sha256','')
        if not re.fullmatch(r'[a-z0-9-]+',slug) or not re.fullmatch(r'[a-f0-9]{64}',h) or not re.fullmatch(r'[a-f0-9]{64}',m.get('cipher_sha256','')):
            raise ValueError('Invalid queue identity')
        if not re.fullmatch(r'private-ingest/[a-zA-Z0-9/_-]+\.enc',m.get('path','')):raise ValueError('Invalid sealed path')
        if m.get('release_lane')==NATIVE_LANE and not native_intake(m):raise ValueError('Invalid native scratch intake')
        stamp=m.get('notice_at')
        if stamp:
            t=datetime.fromisoformat(stamp.replace('Z','+00:00'))
            if t.utcoffset() is None:raise ValueError('Queue notice lacks timezone')
            order=t.timestamp()
        elif p.name=='current.json':order=-1
        else:raise ValueError('Immutable intake requires notice_at')
        old=selected.get(slug)
        if not old or order>old[0]:
            selected[slug]=(order,p,m);latest_conflicts.discard(slug);ties[slug]=[(p,m)]
        elif old[0]==order and old[2]['raw_sha256']!=h:
            latest_conflicts.add(slug);ties[slug].append((p,m))
    # Resolve only the SAME immutable notice against the exact authenticated
    # current parent. Different notices or competing current-parent packets
    # remain conflicts; no last-writer-wins.
    if parent_pin:
        for slug in list(latest_conflicts):
            candidates=ties[slug]
            if complete and any(m.get('completes_partial_raw_sha256') for p,m in candidates):
                try: match=complete(candidates)
                except Exception: match=None
                if match:
                    p,m=match;selected[slug]=(selected[slug][0],p,m);latest_conflicts.remove(slug)
                    if diagnostic:diagnostic(slug,'VERIFIED_SAME_NOTICE_COMPLETION',len(candidates),2,1)
                # An explicit completion must never fall through to parent arbitration.
                continue
            scope={(m.get('notice_sha256'),m.get('minimum_scratches')) for p,m in candidates}
            if len(scope)!=1 or not all(native_intake(m) for p,m in candidates):continue
            try:pin=parent_pin(date,slug)
            except Exception:
                if diagnostic:diagnostic(slug,'PARENT_LOOKUP_ERROR',len(candidates),0,0)
                continue
            # Older accepted manifests lack the cleartext parent pin. Recover it only from the authenticated sealed packet.
            matches=[];valid=0
            for p,m in candidates:
                try:
                    bound=packet_pin(m) if packet_pin else m.get('original_stage_sha256')
                    valid+=1
                    if pin and bound==pin:matches.append((p,m))
                except Exception:continue
            if diagnostic:diagnostic(slug,'LIVE_PARENT_FOUND' if pin else 'LIVE_PARENT_UNAVAILABLE',len(candidates),valid,len(matches))
            if len(matches)!=1 and prepare and pin:
                qualified=[]
                for p,m in candidates:
                    try:qualified.append((p,m,prepare(m)))
                    except Exception as exc:
                        if diagnostic:diagnostic(slug,'REBASE_NOT_QUALIFIED_'+(str(exc) if str(exc) in ('Original canonical card changed: desktop rerun required','An issued ticket changed: rebuild from current approved engine','Exact archived or sealed reference unavailable','Issued sequence inventory changed','Different original card') else type(exc).__name__),len(candidates),valid,len(matches))
                if qualified and len({v[2] for v in qualified})==1:
                    p,m,_=min(qualified,key=lambda v:v[1]['raw_sha256']);matches=[(p,m)]
                    if diagnostic:diagnostic(slug,'EQUIVALENT_AUTHENTICATED_REBASE',len(candidates),len(qualified),1)
            if len(matches)==1:
                p,m=matches[0];selected[slug]=(selected[slug][0],p,m);latest_conflicts.remove(slug)
    if conflicts is None and latest_conflicts:raise ValueError('Conflicting packets at identical notice revision: '+','.join(sorted(latest_conflicts)))
    if conflicts is not None:conflicts.extend(sorted(latest_conflicts))
    return [x[1] for x in sorted(selected.values(),key=lambda x:(x[0],x[2]['slug'])) if x[2]['slug'] not in latest_conflicts]
def isolated_selection(records, date, conflicts, **kwargs):
    """Validate/arbitrate independently. A malformed entry holds its own track,
    never the rest of the date. Unattributable records are visible intake holds."""
    groups = {}
    for path, row in records:
        if not isinstance(row, dict):
            conflicts.append('UNIDENTIFIED_QUEUE_RECORD:'+path.name)
            continue
        if row.get('date') != date:
            continue
        slug = row.get('slug')
        if not isinstance(slug,str) or not re.fullmatch(r'[a-z0-9-]+',slug):
            conflicts.append('UNIDENTIFIED_QUEUE_RECORD:'+path.name)
            continue
        groups.setdefault(slug, []).append((path,row))
    selected=[]
    for slug, rows in sorted(groups.items()):
        try:
            selected.extend(select(rows,date,conflicts,**kwargs))
        except Exception as exc:
            conflicts.append(slug)
            print('SCRATCH_QUEUE_TRACK_HELD',slug,type(exc).__name__,str(exc)[:200],flush=True)
    return selected

def read_queue(paths, conflicts):
    records=[]
    for path in paths:
        try:
            row=json.loads(path.read_text())
            if not isinstance(row,dict):
                raise ValueError('Non-object scratch manifest')
            records.append((path,row))
        except (OSError,ValueError,UnicodeError):
            conflicts.append('UNREADABLE_QUEUE_RECORD:'+path.name)
    return records

def isolate_expected(date, expected, conflicts):
    # The top-level identity is a shared authority: never guess its date.
    if expected is None:return None
    if not isinstance(expected,dict) or expected.get('date')!=date or expected.get('schema_version')!=1 or not isinstance(expected.get('tracks'),dict):
        raise ValueError('Invalid expected scratch intake ledger')
    valid={}
    for slug,entry in expected['tracks'].items():
        try:
            intake_gaps(date,[],{'date':date,'schema_version':1,'tracks':{slug:entry}})
            valid[slug]=entry
        except (ValueError,TypeError,AttributeError,KeyError):
            conflicts.append(slug if re.fullmatch(r'[a-z0-9-]+',slug) else 'UNIDENTIFIED_EXPECTED_TRACK')
    return {**expected,'tracks':valid}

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
        legacy=[m for m in records if not native_intake(m)]
        if expected is None or not expected.get('tracks'):
            return sorted(set(gaps+(['EXPECTED_INTAKE_LEDGER'] if legacy or not records else [])))
        gaps.extend(m['slug'] for m in legacy if m['slug'] not in expected['tracks'])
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
    delivered=verified('delivery-receipts','VERIFIED_CUSTOMER_DELIVERY','sha256')
    released=verified('receipts','VERIFIED_SCRATCH_RELEASE','content_sha256')
    if released is not None:
        release,digest=released
        native=native_intake(m)
        if native and (release.get('results',{}).get('native_pick_revision') is not True or release.get('notice_sha256')!=m['notice_sha256'] or release.get('scratches')!=m['minimum_scratches']):
            raise ValueError('Native publication checkpoint authority')
        expected=release_object_keys(m['date'],m['slug'],native)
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
def sealed_packet(m, decrypt=None):
    """Recover the original parent from sealed legacy input without changing immutable manifests."""
    import base64,zlib
    if not native_intake(m):raise ValueError('Not a native scratch candidate')
    enc=Path(m['path']).read_bytes().strip()
    if hashlib.sha256(enc).hexdigest()!=m['cipher_sha256']:raise ValueError('Legacy scratch cipher mismatch')
    if decrypt is None:
        from nacl.public import SealedBox
        from pick_private_score_bridge import private_key
        decrypt=SealedBox(private_key()).decrypt
    dz=zlib.decompressobj();raw=dz.decompress(decrypt(base64.b64decode(enc,validate=True)),2000001)
    if not dz.eof or dz.unused_data or len(raw)>=2000001 or hashlib.sha256(raw).hexdigest()!=m['raw_sha256']:raise ValueError('Legacy scratch payload mismatch')
    p=json.loads(raw);n=p['notice'];q=p['proof'];pin=p['native_pick_revision']['original_stage_sha256']
    if (p['date'],p['slug'],n['race_date'],q['race_date'],n['latest_notice_received_at'],n['notice_image_sha256'],q['latest_notice_sha256'],len(n['scratches']))!=(m['date'],m['slug'],m['date'],m['date'],m['notice_at'],m['notice_sha256'],m['notice_sha256'],m['minimum_scratches']):raise ValueError('Legacy scratch notice identity')
    if not re.fullmatch(r'[a-f0-9]{64}',pin) or m.get('original_stage_sha256',pin)!=pin:raise ValueError('Legacy scratch parent mismatch')
    return p
def sealed_packet_pin(m, decrypt=None):
    return sealed_packet(m,decrypt)['native_pick_revision']['original_stage_sha256']
def complete_partial(candidates,get_receipt,packet,live_parent):
    """Select an explicit monotonic completion of a delivered partial notice.
    The original immutable manifest, sealed packet and delivery stay intact.
    No timestamp is advanced; competing corrections stay held.
    """
    if len(candidates)!=2:return None
    links=[(p,m) for p,m in candidates if m.get('completes_partial_raw_sha256')]
    if len(links)!=1:return None
    path,new=links[0]
    prior=next((m for p,m in candidates if m is not new),None)
    if not prior or new['completes_partial_raw_sha256']!=prior['raw_sha256']:return None
    if not all(native_intake(m) for m in (prior,new)):return None
    if any(prior.get(k)!=new.get(k) for k in ('date','slug','notice_sha256')):return None
    if datetime.fromisoformat(prior['notice_at'].replace('Z','+00:00'))!=datetime.fromisoformat(new['notice_at'].replace('Z','+00:00')):return None
    if new['minimum_scratches']<=prior['minimum_scratches'] or receipt_state(prior,get_receipt)!='DELIVERED':return None
    a,b=packet(prior),packet(new)
    pin=live_parent(new['date'],new['slug'])
    if not pin or any(v['native_pick_revision']['original_stage_sha256']!=pin for v in (a,b)):return None
    if any(a.get(k)!=b.get(k) for k in ('track','source_pdf_sha256','scoring_pdf_sha256','prior_canonical_sha256')):return None
    x,y=a['notice'],b['notice']
    if any(x.get(k)!=y.get(k) for k in ('track','official_url','draw_ins','jockey_changes','surface_changes','distance_changes','condition','surface','surface_by_race')):return None
    def ids(n):
        rows=[(v['race'],v['program'],v['horse']) for v in n['scratches']]
        if len(set(rows))!=len(rows) or len({(r,p) for r,p,h in rows})!=len(rows):raise ValueError('Duplicate scratch identity')
        return set(rows)
    if not ids(x)<ids(y):return None
    return path,new

def main():
    now=datetime.now(ZoneInfo('America/New_York'))
    # Racing date follows the 03:00 ET storefront boundary.
    date=(now-timedelta(hours=3)).date().isoformat()
    paths=sorted((ROOT/'queue'/date).glob('*.json'))
    # Legacy pointer is fallback only. Immutable queue supersedes it.
    conflicts=[];records=read_queue(paths,conflicts)
    if not paths and (ROOT/'current.json').is_file():records.extend(read_queue([ROOT/'current.json'],conflicts))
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
    def parent_pin(day,slug):
        from native_supplement_scope import select_keys
        def get(key):
            obj=get_receipt(key)
            return {'raw':obj[0].decode(),'meta':obj[1]} if obj else None
        sk,pk=select_keys(get,day,slug)
        stage=get(sk);parent=get(pk)
        if not stage or not parent:return None
        a,b=json.loads(stage['raw']),json.loads(parent['raw']);h=hashlib.sha256(parent['raw'].encode()).hexdigest()
        if stage['meta'].get('customer_publish_approved')!='true' or a.get('status')!='VERIFIED_STAGED' or a.get('race_date')!=day or parent['meta'].get('sha256')!=h or b.get('date')!=day or b.get('source_sha256')!=a.get('source_sha256') or b.get('release_at')!=a.get('release_at'):return None
        return h
    def arbitration_log(slug,reason,candidates,valid,matches):
        print('SCRATCH_PARENT_ARBITRATION',slug,reason,'candidates',candidates,'verified',valid,'matches',matches,flush=True)
    def prepare(m):
        from native_supplement_scope import select_keys
        from native_scratch_parent_rebase import rebase,equivalent_key
        def get(key):
            obj=get_receipt(key)
            return {'raw':obj[0].decode(),'meta':obj[1]} if obj else None
        sk,pk=select_keys(get,m['date'],m['slug'])
        return equivalent_key(rebase(sealed_packet(m),get(sk),get(pk),get))
    jobs=isolated_selection(records,date,conflicts,parent_pin=parent_pin,packet_pin=sealed_packet_pin,diagnostic=arbitration_log,prepare=prepare,complete=lambda candidates:complete_partial(candidates,get_receipt,sealed_packet,parent_pin))
    for slug in conflicts:print('SCRATCH_QUEUE_TRACK_HELD',slug,'Conflicting packets at identical newest notice revision',flush=True)
    ledger=ROOT/'expected'/ (date+'.json')
    expected=isolate_expected(date,json.loads(ledger.read_text()) if ledger.is_file() else None,conflicts)
    jobs=[p for p in jobs if json.loads(p.read_text())['slug'] not in conflicts]
    gaps=completion_gaps(date,[json.loads(p.read_text()) for p in jobs],expected)
    for slug in gaps:print('SCRATCH_INTAKE_MISSING_OR_STALE_PACKET',slug,flush=True)
    minimum={k:v['minimum_scratches'] for k,v in (expected or {}).get('tracks',{}).items()}
    failed=list(conflicts)
    for p in jobs:
        m=json.loads(p.read_text());print('SCRATCH_QUEUE_TRACK',m['slug'],flush=True)
        try:
            state=receipt_state(m,get_receipt,minimum.get(m['slug'],0))
            print('SCRATCH_TRACK_RECEIPT_STATE',m['slug'],state,flush=True)
            if state=='DELIVERED':
                print('DELIVERY_ALREADY_VERIFIED',m['slug'],flush=True);continue
            if m.get('release_lane')=='OAKLAWN_20261211_SUPPLEMENT_DELTA_V1':
                if (m['date'],m['slug'])!=('2026-12-11','oaklawn-park'):raise ValueError('Invalid supplemental delta authority')
                r=run_stage([sys.executable,'scripts/oaklawn_1211_delta.py','--manifest',str(p)],timeout=180)
                if r or receipt_state(m,get_receipt,minimum.get(m['slug'],0))!='DELIVERED':failed.append(m['slug'])
                continue
            if state=='PUBLISHED':
                print('PUBLICATION_ALREADY_VERIFIED_RESUME_DELIVERY_ONLY',m['slug'],flush=True)
            else:
                r=run_stage([sys.executable,'scripts/publish_scratch_release.py','--manifest',str(p)],timeout=180)
                if r:failed.append(m['slug']);continue
            r=run_stage([sys.executable,'scripts/verify_scratch_release.py','--manifest',str(p)],timeout=180)
            if r:failed.append(m['slug'])
            elif receipt_state(m,get_receipt,minimum.get(m['slug'],0))!='DELIVERED':
                failed.append(m['slug'])
            else:print('SCRATCH_TRACK_DELIVERY_VERIFIED',m['slug'],flush=True)
        except Exception as exc:
            failed.append(m['slug'])
            print('SCRATCH_QUEUE_TRACK_HELD',m['slug'],type(exc).__name__,str(exc)[:200],flush=True)
    outstanding=sorted(set(failed+gaps))
    print('SCRATCH_INTAKE_OUTSTANDING',len(outstanding),','.join(outstanding),flush=True)
    if outstanding:
        print('SCRATCH_QUEUE_INCOMPLETE',','.join(outstanding),flush=True)
        raise SystemExit('Held or missing tracks: '+', '.join(outstanding))
    print('SCRATCH_QUEUE_COMPLETE',len(jobs),'of',len(jobs),'tracks; expected intake reconciled',flush=True)
if __name__=='__main__':main()

