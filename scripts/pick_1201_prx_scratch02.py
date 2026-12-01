"""Dec 1 Parx Pick Tickets-only exact output publication. No Race Card writes."""
import os,json,base64,zlib,hashlib,subprocess,tempfile,copy
from pathlib import Path
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
D="2026-12-01";slug="parx-racing";track="Parx Racing"
def sha(x):return hashlib.sha256(x).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(v,msg):
 if not v:raise RuntimeError(msg)
def stamp(x):return datetime.fromisoformat(x.replace("Z","+00:00"))
def run(*args):subprocess.run(args,check=True)
need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
e=json.loads(Path("private-ingest/pick-20261201/prx-scratch02.json").read_text());enc=e["ciphertext"].encode();need(e["scope"]=="PICK_TICKETS_ONLY" and e["date"]==D and sha(enc)==e["cipher_sha256"],"Encrypted output identity")
box=SealedBox(private_key());dec=zlib.decompressobj();raw=dec.decompress(box.decrypt(base64.b64decode(enc,validate=True)),300001);need(dec.eof and not dec.unused_data and len(raw)<300001 and sha(raw)==e["raw_sha256"],"Output payload integrity")
v=json.loads(raw);n=v["notice"];att=v["att"];notice=sha(compact(n));received=n["observed_at"];now=datetime.now(timezone.utc)
need(n["date"]==D and n["track"]==track and n["condition"]=="Good" and n["scratches"]=={"5":["2"],"8":["2"]} and n["screenshot_sha256"]=="c060c175709a406865520894be64c26758a4619027427988a0b07149e09c5a80","Notice identity")
need(0<=(now-stamp(received)).total_seconds()<1800,"Notice expired")
need(att["tri_receipt_sha256"]=="0b91c2f156065d902a52a0d2af0d49e426982c85367093f1c9850b2c5b008e99" and att["f4_receipt_sha256"]=="6cf1e89b4f01714bb4314a290c991a430c15c7253bd61cf50945154efd7fa87a" and att["active_runners"]==56 and att["races"]==9 and v["source_sha256"]=="973e16bcac74a21bd0ec47a9ceef1422cef35184201776767077d925d16c419c","Exact local engine receipt identity")
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k,opt=False):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o["Metadata"]
 except ClientError as x:
  if opt and x.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
  raise
suffix=D+"/"+slug+".json";bk="projections/dashboard/"+suffix;fk="projections/f4-ordered/"+suffix;pk="projections/qa/"+D+"/final-fields/"+slug+".json";ck="racing-intelligence/product-tabs/pick-tickets/"+suffix
b,bm=get(bk);o,om=get(fk);old,oldmeta=get(ck);card=json.loads(old);need(len(card["sequences"])==12 and oldmeta.get("content_sha256")==sha(old),"Customer edition incomplete")
base=json.loads(b);ordered=json.loads(o)
if any(r.get("scratches") for r in base["races"]):
 original,_=get("race-day-pulse/prescratch/"+suffix)
 base=json.loads(original)
need(base["race_date"]==D and base["track_name"]==track and len(base["races"])==9,"Original source identity")
proof_races=[];models=[];pwin={};total=0
for r in base["races"]:
 rn=r["race_number"];item=v["races"][str(rn)];orig={str(e["program_number"]):e for e in r["entries"]};source={x[0]:x for x in item["original"]};expect={"2":"Countthebrave" if rn==5 else "Cody Pass"} if rn in (5,8) else {}
 need(set(orig)==set(source) and all(orig[k]["horse_name"]==source[k][1] and abs(orig[k]["win_probability_exact"]/100-source[k][2])<1e-10 for k in orig),"Original PWIN/identity mismatch R"+str(rn))
 rows=item["runners"];actual={x[0]:x for x in rows};need(set(actual)==set(orig)-set(expect) and all(orig[k]["horse_name"]==name for k,name in expect.items()) and all(orig[k]["horse_name"]==x[1] for k,x in actual.items()),"Final roster mismatch")
 entries=[];pwin[str(rn)]={}
 for x in rows:
  a=copy.deepcopy(orig[x[0]]);f=dict(zip(v["keys"],x[2:]));a["win_probability_exact"]=100*f["exact_p1"];a["f4_probabilities"]={**a.get("f4_probabilities",{}),**f};entries.append(a);pwin[str(rn)][x[0]]=a["win_probability_exact"]
  if not expect:need(abs(a["win_probability_exact"]-orig[x[0]]["win_probability_exact"])<1e-8,"Unchanged race PWIN drift")
  need(abs(sum(f.get(k,0) for k in ("exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus"))-1)<1e-8,"F4 mass")
 entries.sort(key=lambda x:-x["win_probability_exact"])
 for i,a in enumerate(entries,1):a["rank"]=i
 r["entries"]=entries;r["scratches"]=[{"program_number":k,"horse_name":name} for k,name in expect.items()];r["scratch_count"]=len(expect);total+=len(entries)
 need(abs(sum(pwin[str(rn)].values())-100)<1e-6,"Race PWIN mass")
 models.append({"race_number":rn,"programs":[x[0] for x in rows],"pwin":[x[2] for x in rows],"p2_weights":item["p2_weights"],"p3_weights":item["p3_weights"]})
 proof_races.append({"race_number":rn,"race_date":D,"track":track,"source_sha256":v["source_sha256"],"official_url":"https://www.equibase.com/static/latechanges/html/latechangesPRX-USA.html","official_retrieved_at":received,"official_evidence_sha256":n["screenshot_sha256"],"original":[{"program":k,"horse":x["horse_name"]} for k,x in orig.items()],"official":[{"program":k,"horse":x["horse_name"],"status":"SCRATCHED" if k in expect else "ACTIVE"} for k,x in orig.items()]})
need(total==56,"Final count")
line={"tri_sha256":att["tri_receipt_sha256"],"f4_sha256":att["f4_receipt_sha256"],"prescratch_parent_sha256":v["parent_f4"],"official_changes_sha256":notice}
base.update({"projection_status":"scratch_final","factor_basis":"verified_scratch_final","track_condition":"Good","model_receipts":line,"swd_interim_policy":att["swd_interim_policy"]})
ordered.update({"schema_version":2,"model_id":"TRI_F4_ORDERING_MODEL_V2_RANK_OFFSET","date":D,"track_name":track,"scratch_state":"SCRATCH_FINAL","f4_receipt_sha256":att["f4_receipt_sha256"],"prefix_file_sha256":v["prefix_sha256"],"dashboard_receipts":line,"races":models,"swd_interim_policy":att["swd_interim_policy"]})
bb=compact(base);ff=compact(ordered);proof={"schema_version":1,"status":"VERIFIED_FINAL_FIELD","race_date":D,"track":track,"unresolved_fields":0,"dashboard_sha256":sha(bb),"ordered_sha256":sha(ff),"latest_notice_sha256":notice,"latest_notice_received_at":received,"official_changes_sha256":notice,"verified_at":now.isoformat(),"races":proof_races,"official_evidence":{"source":"Owner supplied Equibase screenshot","conditions":{"dirt":"Good"}},"ssre":att}
x={"schema_version":1,"scope":"PICK_TICKETS_ONLY","proof":proof,"dashboard":bb.decode(),"ordered":ff.decode()}
subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact(x),check=True)
prior,_=get(pk,True)
if prior:
 j=json.loads(prior);need(stamp(j["latest_notice_received_at"])<=stamp(received),"Newer official notice exists; preserve it")
 if stamp(j["latest_notice_received_at"])==stamp(received):need(j["latest_notice_sha256"]==notice,"Conflicting official notice")
run("python","scripts/pick_final_field_receipt_bridge.py","pending",D,slug,notice,received)
plain=compact(x);cipher=base64.b64encode(SealedBox(private_key().public_key).encrypt(zlib.compress(plain,9))).decode();transfer={"schema_version":1,"scope":"PICK_TICKETS_ONLY","date":D,"slug":slug,"ciphertext":cipher,"cipher_sha256":sha(cipher.encode()),"raw_sha256":sha(plain)}
with tempfile.TemporaryDirectory() as td:
 p=Path(td)/"bundle.json";p.write_bytes(compact(transfer));run("python","scripts/ingest_pick_certified_field.py",str(p))
new,meta=get(ck);c=json.loads(new)
need(c["status"]=="scratch_updated" and c["source_input_sha256"]==sha(bb) and c["scratches_by_race"]=={"5":["2"],"8":["2"]} and len(c["sequences"])==12 and meta["content_sha256"]==sha(new),"Final customer readback")
for seq in c["sequences"]:
 for rn,prob in seq["review_probabilities"].items():need(set(prob)==set(pwin[rn]) and all(abs(prob[k]-pwin[rn][k])<1e-7 for k in prob),"Final customer PWIN mismatch")
 for t in seq["tickets"]:
  for leg in t["legs"]:need(not(set(leg["programs"])&({"2"} if leg["race_number"] in (5,8) else set())),"Scratch in live ticket")
print("PICK_PRX_56_RUNNERS_12_SEQUENCES_READBACK_PASS",c["revision"],flush=True)
