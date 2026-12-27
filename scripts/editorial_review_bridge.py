"""Read-only encrypted handoff of original accepted morning packets. No raw output."""
import base64, json, os, re, zlib
from pathlib import Path
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from daily_release import Storage, need, sha, compact, open_sealed, validate, REPO

def accepted_packets(day, storage):
    original=Path("private-ingest")/day.replace("-","")
    paths=[(original, "projections/qa/"+day+"/staged-release.json")]
    for p in sorted((Path("private-ingest/native-supplement")/day).glob("*/manifest.json")):
        slug=p.parent.name
        need(re.fullmatch("[a-z0-9-]+",slug),"Supplement slug")
        paths.append((p.parent,"projections/qa/"+day+"/supplements/"+slug+"/staged-release.json"))
    result=[]; seen=set()
    for directory,key in paths:
        local=json.loads((directory/"manifest.json").read_bytes())
        raw,meta=storage.get(key)
        need(raw and meta.get("customer_publish_approved")=="true" and meta.get("release_at")==local["release_at"],"Accepted stage missing")
        m=json.loads(raw)
        need(m["race_date"]==day and m["source_sha256"]==local["source_sha256"] and m["status"]=="VERIFIED_STAGED" and m["scope"]=="OWNER_TIMEFORM_NATIVE_CORE_V1","Accepted stage identity")
        tracks={x["slug"]:x for x in m["tracks"]}
        need(set(tracks)=={t["slug"] for t in local["tracks"]},"Accepted inventory")
        for t in local["tracks"]:
            slug=t["slug"];need(re.fullmatch("[a-z0-9-]+",slug) and slug not in seen,"Duplicate track")
            seen.add(slug)
            d=open_sealed((directory/(slug+".txt")).read_bytes().strip(),t["cipher_sha256"],t["raw_sha256"],2000000)
            c,f,pending=d["card"],d["model"],d["pending"]
            validate(c,f,pending,t,local,native_timeform=True)
            mt=tracks[slug]
            need(sha(compact(c))==mt["dashboard_sha256"] and sha(compact(f))==mt["ordered_sha256"] and d["original_pdf_sha256"]==t["original_pdf_sha256"],"Approved packet differs")
            need(sha(d["tri_receipt_raw"].encode())==c["model_receipts"]["tri_sha256"] and sha(d["f4_receipt_raw"].encode())==c["model_receipts"]["f4_sha256"],"Receipt identity")
            result.append(d)
    return result


def diagnose(day, storage):
    import subprocess
    from daily_release import BUCKET
    objects={}
    for prefix in ("projections/dashboard/"+day+"/","projections/f4-ordered/"+day+"/","projections/qa/"+day+"/","intelligence/longshot-radar/staging/"+day+"/","intelligence/target-list/staging/"+day+"/"):
        for page in storage.client.get_paginator("list_objects_v2").paginate(Bucket=BUCKET,Prefix=prefix):
            for item in page.get("Contents",[]):
                key=item["Key"]
                if not key.endswith(".json") or item["Size"]>3000000:continue
                if "/qa/" in key and "/supplemental-release/" not in key and not key.endswith(("staged-release.json","editorial-source-manifest.json")):continue
                raw,meta=storage.get(key)
                if raw:objects[key]={"raw":raw.decode(),"meta":meta}
    js="""import fs from 'node:fs';import {webcrypto} from 'node:crypto';import {prepareScheduledTargetStages} from './src/target-list-staging.js';import {validateLongshotEdition,verifyRadarAgainstStoredTri} from './src/longshot-radar.js';import {assertCurrentProductParity} from './src/production-parity.js';globalThis.crypto??=webcrypto;const {objects,day}=JSON.parse(fs.readFileSync(0,'utf8'));const env={CARDS_BUCKET:{get:async k=>objects[k]?{text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),customMetadata:objects[k].meta}:null,list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}),put:async()=>{throw Error('VALIDATED_WRITE_BOUNDARY')}},STORE_DB:{prepare(){throw Error('VALIDATED_CATALOG_BOUNDARY')}}};try{const x=objects['intelligence/longshot-radar/staging/'+day+'/gpt-reviewed-0001.json'];await verifyRadarAgainstStoredTri(validateLongshotEdition(JSON.parse(x.raw)),env);console.log('RADAR_SOURCE_PASS',day);await assertCurrentProductParity(env,day,'Longshot Radar',validateLongshotEdition(JSON.parse(x.raw)));console.log('RADAR_PARITY_PASS',day)}catch(e){console.log('RADAR_SOURCE_HOLD',day,String(e.message).slice(0,180))}try{const x=objects['intelligence/target-list/staging/'+day+'/gpt-reviewed-0001.json'];await assertCurrentProductParity(env,day,'Target List',JSON.parse(x.raw).customer_edition);console.log('TARGET_PARITY_PASS',day)}catch(e){console.log('TARGET_PARITY_HOLD',day,String(e.message).slice(0,180))}try{let x=await prepareScheduledTargetStages(env,Date.parse(day+'T14:00:00Z'),true);console.log('TARGET_DRY_RESULT',day,JSON.stringify(x))}catch(e){console.log('TARGET_DRY_RESULT',day,String(e.message).slice(0,240))}"""
    result=subprocess.run(["node","--input-type=module","-e",js],input=compact({"objects":objects,"day":day}),capture_output=True)
    need(result.returncode==0,"Editorial dry diagnostic failed")
    print(result.stdout.decode(),flush=True)


def diagnose_customer_voice(day, mode, customer, release_at, expected_count):
    # Check the actual customer projection, never print text or private evidence.
    import subprocess
    js=r"""import fs from 'node:fs';import vm from 'node:vm';
const {edition,mode}=JSON.parse(fs.readFileSync(0,'utf8'));
const src=fs.readFileSync('src/product-tab-content.js','utf8');
const helpers=src.split('\n').filter(x=>/^const (text|num)=/.test(x)).join('\n');
const f=src.slice(src.indexOf('function publicLongshot('),src.indexOf('export async function readProductTabEdition'));
const out=vm.runInNewContext(helpers+'\n'+f+'\n'+(mode==='target-list'?'publicTarget(edition)':'publicLongshot(edition)'),{edition});
const rows=mode==='target-list'?out.targets:out.candidates;
const norm=x=>String(x||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const has=(s,n)=>!!norm(n)&&(' '+norm(s)+' ').includes(' '+norm(n)+' ');
let missing=0,generic=0,empty=0,duplicates=0;const seen=new Set();
for(const r of rows){const p=mode==='target-list'?r.analysis:r.betting_case;
if(!p||!p.trim())empty++;
if(mode==='target-list'?!(has(p,r.favorite?.horse_name)&&has(p,r.attack?.horse_name)):!has(p,r.horse_name))missing++;
if(/\b(?:the|this|our)\s+(?:challenger|attacker|attack horse|attack selection|selection|morning[- ]line favorite|ml favorite|favorite)\b/i.test(p))generic++;
if(seen.has(norm(p)))duplicates++;seen.add(norm(p));}
console.log(JSON.stringify({rows:rows.length,missing_names:missing,generic_roles:generic,empty,duplicates}));"""
    result=subprocess.run(["node","--input-type=module","-e",js],input=compact({"edition":json.loads(customer),"mode":mode}),capture_output=True)
    need(result.returncode==0,"Customer voice diagnostic failed")
    report=json.loads(result.stdout)
    stamp=datetime.fromisoformat(release_at.replace("Z","+00:00"))
    report["release_3am_et"]=stamp.astimezone(ZoneInfo("America/New_York")).strftime("%Y-%m-%d %H:%M")==day+" 03:00"
    report["count_matches"]=report["rows"]==expected_count
    print("EDITORIAL_CUSTOMER_VOICE_STATUS",day,mode,json.dumps(report),flush=True)


def main():
    need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
    request=json.loads(Path("private-ingest/editorial-review-request.json").read_bytes())
    today=datetime.now(ZoneInfo("America/New_York")).date()
    need(len(request["dates"])<=2 and len(set(request["dates"]))==len(request["dates"]),"Date scope")
    storage=Storage(False)
    if request.get("mode")=="status":
        for day in request["dates"]:
            need(day in (today.isoformat(),(today+timedelta(days=1)).isoformat()),"Date scope")
            for mode in ("longshot-radar","target-list"):
                root="intelligence/"+mode+"/staging/"+day+"/"
                raw,md=storage.get(root+"gpt-reviewed-0001.json")
                staged=bool(raw and md.get("sha256")==sha(raw) and md.get("editorial_policy")=="OWNER_GPT_REVIEWED_HANDICAPPING_V1")
                marker,mm=storage.get(root+"gpt-prepared-0001.json")
                prepared=False;count=None
                if staged:
                    edition=json.loads(raw)
                    count=len(edition.get("targets",edition.get("candidates",[])))
                if staged and marker:
                    z=json.loads(marker)
                    customer,cm=storage.get("racing-intelligence/product-tabs/"+mode+"/"+day+".json")
                    customer_ok=bool(customer and cm.get("customer_publish_approved")=="true" and cm.get("content_sha256")==sha(customer) and json.loads(customer).get("race_date")==day)
                    marker_ok=mm.get("sha256")==sha(marker) or (mode=="longshot-radar" and not mm.get("sha256") and customer==raw)
                    prepared=(marker_ok and customer_ok and z.get("sha256")==sha(raw) and z.get("date")==day and z.get("release_at")==md.get("release_at") and bool(z.get("product_id")))
                    if prepared:
                        count=z.get("targets",z.get("candidates"))
                        if request.get("language_check"):diagnose_customer_voice(day,mode,customer,z["release_at"],count)
                print("EDITORIAL_CATALOG_STATUS",day,mode,"staged",staged,"catalog_verified",prepared,"count",count,flush=True)
            if request.get("diagnose"):diagnose(day,storage)
        return
    pub=serialization.load_pem_public_key(request["public_key"].encode())
    need(isinstance(pub,rsa.RSAPublicKey) and pub.key_size>=2048,"Review encryption key")
    for day in request["dates"]:
        need(day in (today.isoformat(),(today+timedelta(days=1)).isoformat()),"Date scope")
        try:packets=accepted_packets(day,storage)
        except (ValueError,FileNotFoundError,KeyError) as error:
            print("EDITORIAL_DATE_NOT_READY",day,type(error).__name__,flush=True)
            continue
        if not packets:continue
        aes=AESGCM.generate_key(bit_length=256); nonce=os.urandom(12)
        wrapped=pub.encrypt(aes,padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
        encrypted=AESGCM(aes).encrypt(nonce,zlib.compress(compact(packets),9),day.encode())
        payload=base64.b64encode(wrapped+nonce+encrypted).decode()
        for i in range(0,len(payload),3000):
            print("RR_REVIEW_CIPHER",day,i//3000,payload[i:i+3000],flush=True)
        print("RR_REVIEW_CIPHER_COMPLETE",day,len(packets),len(payload),sha(payload.encode()),flush=True)
if __name__=="__main__":main()
