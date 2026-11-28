"""Nov28 verified canonical scratch publication, then existing Pick Ticket gate."""
import os,json,base64,zlib,hashlib,subprocess,math,tempfile
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from tri_f4_finish_order import assign_display_ranks
D="2026-11-28"
OBSERVED="2026-11-28T16:01:04Z"
EXPECTED={"fair-grounds":(9,65,9)}
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(x,m):
 if not x:raise ValueError(m)
def now():return datetime.now(timezone.utc)
need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Wrong repository")
need(now().astimezone(ZoneInfo("America/New_York")).date().isoformat()==D,"Date closed")
need(0<=(now()-datetime.fromisoformat(OBSERVED.replace("Z","+00:00"))).total_seconds()<1500,"Official recheck expired")
enc=base64.b64decode(Path("private-ingest/20261128-scratch04/fg.enc.b64").read_bytes(),validate=True)
need(sha(enc)=="0cab24b95ccd3f1d903b790420c27af45dcb23f6121d47645e43e9fba37d762c","Encrypted transfer checksum")
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),500001)
need(dec.eof and not dec.unused_data and len(raw)==104428 and sha(raw)=="0740a64f182efdef4a01604a7cf364ec34654fbbe8ddf720b9b9031219c1c8a5","Private output hash")
v=json.loads(raw);need(v["date"]==D and {x["slug"] for x in v["tracks"]}==set(EXPECTED),"Wrong scope")
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k,optional=False):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
 except ClientError as e:
  if optional and e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
  raise
def archive(k,b,meta):
 old,_=get(k,True)
 if old is None:s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfNoneMatch="*")
 need(get(k)[0]==b,"Archive readback")
def rows(r):return {str(e["program_number"]):e for e in r["entries"]}
def display_ranks(r,model):
 ps=model["programs"]; p=dict(zip(ps,model["pwin"])); w2=dict(zip(ps,model["p2_weights"]));w3=dict(zip(ps,model["p3_weights"])); expected={x:0. for x in ps}
 for a in ps:
  den=sum(w2[k] for k in ps if k!=a)
  for b in ps:
   if a==b:continue
   pr=p[a]*w2[b]/den;expected[a]+=pr;expected[b]+=2*pr
   rem=[x for x in ps if x not in (a,b)]
   for x in rem:expected[x]+=pr*(3+sum(w3[y]/(w3[y]+w3[x]) for y in rem if y!=x))
 need(abs(sum(expected.values())-len(ps)*(len(ps)+1)/2)<1e-7,"F4 expected-order mass")
 assign_display_ranks(r["entries"],expected);r["entries"].sort(key=lambda e:e["rank"])
def fair(e):
 # Canonical stored format; site American tote formatter consumes exact net odds.
 return f'{e["fair_odds_net_to_1_exact"]:.2f}/1'
# Intake uses the latest supplied official 10:57 ET report received at 11:01 ET.
# Existing pending/verified later notices cannot be overwritten.
for t in v["tracks"]:
 pk=f"projections/qa/{D}/final-fields/{t['slug']}.json"
 prev,_=get(pk,True)
 if prev:
  q=json.loads(prev)
  need(datetime.fromisoformat(q["latest_notice_received_at"])<=datetime.fromisoformat(t["notice_received_at"]),"Newer official notice exists")
  need(q["status"]=="PENDING" or q["latest_notice_sha256"]!=t["notice_sha256"],"Already certified notice")
 subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","pending",D,t["slug"],t["notice_sha256"],t["notice_received_at"]],check=True)
ready=[]
for t in v["tracks"]:
 slug=t["slug"];name=t["track"];line=t["lineage"];nr,ns,sc=EXPECTED[slug]
 need(sha(compact(t["snapshot"]))==line["official_changes_sha256"],"Official evidence checksum")
 bk=f"projections/dashboard/{D}/{slug}.json";fk=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json"
 ob,bo=get(bk);of,fo=get(fk);pb,po=get(pk);old=json.loads(ob);oldf=json.loads(of);pending=json.loads(pb)
 need(pending["status"]=="PENDING" and pending["latest_notice_sha256"]==t["notice_sha256"] and datetime.fromisoformat(pending["latest_notice_received_at"])==datetime.fromisoformat(t["notice_received_at"]),"Newer scratch notice or already released")
 m=t["initial_manifest"];need(sha(ob)==m["dashboard_sha256"] and sha(of)==m["ordered_sha256"] and old["projection_status"]=="prescratch" and old["model_receipts"]==t["original_receipts"],"Canonical initial source changed")
 a={r["race_number"]:r for r in old["races"]};b={r["race_number"]:r for r in t["races"]};p={r["race_number"]:r for r in t["parent"]};models={r["race_number"]:r for r in t["models"]};need(set(a)==set(b)==set(p)==set(models)==set(range(1,nr+1)),"Race coverage")
 merged={**old,"projection_status":"scratch_final","factor_basis":"verified_scratch_final","model_receipts":line,"scratch_source_sha256":line["official_changes_sha256"],"official_snapshot_utc":OBSERVED,"scratch_release_sha256":sha(raw),"parent_replay_proof":{"stored_parent_receipts":old["model_receipts"],"replay_f4_sha256":line["prescratch_parent_sha256"]},"official_drawins":t["snapshot"]["drawins"],"non_scratch_changes":{"state":t["snapshot"]["state"],"jockey_changes":t["snapshot"]["jockey_changes"]},"races":[]}
 for n in sorted(a):
  ar=rows(a[n]);br=rows(b[n]);pr={e["program"]:e for e in p[n]["entries"]}
  need(set(ar)==set(pr),"Parent roster mismatch")
  for prog,e in ar.items():
   x=pr[prog];need(e["horse_name"]==x["horse"] and abs(e["win_probability_exact"]-100*x["pwin"])<1e-8 and all(abs(e["f4_probabilities"][k]-val)<1e-8 for k,val in x["f4"].items()),"Parent exact probability mismatch")
  race={**a[n],**b[n]};race["entries"]=[{**ar.get(e["program_number"],{}),**e,"fair_odds":fair(e)} for e in b[n]["entries"]]
  if slug=="belmont-park" and n==3:race["track_condition"]="Fast"
  geld={1:["4"],5:["2"]}
  if n in geld:race["gelding_notice_programs"]=geld[n]
  display_ranks(race,models[n])
  need(all(e["trainer"] and e["jockey"] and len(e["metrics"])==5 for e in race["entries"]),"Connection/factor coverage")
  merged["races"].append(race)
 need(sum(len(r["entries"]) for r in merged["races"])==ns and sum(len(r["scratches"]) for r in merged["races"])==sc,"Active/scratch totals")
 f={**oldf,"scratch_state":"SCRATCH_FINAL","f4_receipt_sha256":line["f4_sha256"],"prefix_file_sha256":t["prefix_sha256"],"badge_sha256":t["badge_sha256"],"dashboard_receipts":line,"races":t["models"],"scratch_release_sha256":sha(raw)}
 cb,fb=compact(merged),compact(f);stamp=now().isoformat()
 proof={"schema_version":1,"status":"VERIFIED_FINAL_FIELD","unresolved_fields":0,"race_date":D,"track":name,"dashboard_sha256":sha(cb),"ordered_sha256":sha(fb),"latest_notice_sha256":pending["latest_notice_sha256"],"latest_notice_received_at":pending["latest_notice_received_at"],"official_changes_sha256":line["official_changes_sha256"],"verified_at":stamp,"races":[{**r,"official_retrieved_at":OBSERVED} for r in t["proof_races"]]}
 run=subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":proof,"dashboard":cb.decode(),"ordered":fb.decode()}),capture_output=True)
 need(run.returncode==0,"Site canonical final field check rejected")
 js="import {requireProductionPurses,requireProductionStakesNames} from './src/projection-race-information.js';let s='';for await(const c of process.stdin)s+=c;const d=JSON.parse(s);requireProductionPurses(d);requireProductionStakesNames(d);"
 need(subprocess.run(["node","--input-type=module","-e",js],input=cb,capture_output=True).returncode==0,"Race metadata rejected")
 meta={"uploaded_at":stamp,"stage":"SCRATCH_FINAL","source_sha256":t["source_sha256"],"badge_sha256":t["badge_sha256"],"f4_receipt_sha256":line["f4_sha256"],"release_sha256":sha(raw)}
 ready.append((t,bk,fk,pk,ob,of,pb,bo,fo,cb,fb,proof,meta));print("CANONICAL_PREFLIGHT_PASS",name,nr,ns,sc,flush=True)
for t,bk,fk,pk,ob,of,pb,bo,fo,cb,fb,proof,meta in ready:
 need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==pb,"Concurrent canonical/official update")
for t,bk,fk,pk,ob,of,pb,bo,fo,cb,fb,proof,meta in ready:
 slug=t["slug"];need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==pb,"Concurrent canonical/official update")
 archive(f"projections/qa/{D}/scratch04-parent/{slug}-dashboard.json",ob,bo["Metadata"])
 archive(f"projections/qa/{D}/scratch04-parent/{slug}-ordered.json",of,fo["Metadata"])
 for k,b,o in [(fk,fb,fo),(bk,cb,bo)]:
  s.put_object(Bucket=BUCKET,Key=k,Body=b,Metadata={**o["Metadata"],**meta},ContentType="application/json",CacheControl="private,no-store",IfMatch=o["ETag"]);need(get(k)[0]==b,"Canonical readback")
 with tempfile.NamedTemporaryFile(mode="wb",suffix=".json") as f:
  f.write(compact(proof));f.flush();subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","verify",f.name],check=True)
 print("CANONICAL_SCRATCH_FINAL_READBACK_PASS",t["track"],flush=True)
receipt=compact({"date":D,"status":"VERIFIED_SCRATCH_FINAL","tracks":[{"track":t["track"],"dashboard_sha256":sha(cb),"ordered_sha256":sha(fb),"runners":EXPECTED[t["slug"]][1],"scratches":EXPECTED[t["slug"]][2]} for t,bk,fk,pk,ob,of,pb,bo,fo,cb,fb,proof,meta in ready]})
archive(f"projections/qa/{D}/scratch04-fg-release.json",receipt,{"content_sha256":sha(receipt)})
subprocess.run(["python","scripts/publish_pick_final_fg_1128.py"],check=True)
