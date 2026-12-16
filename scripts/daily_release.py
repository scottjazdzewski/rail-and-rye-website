"""Reusable one-runner daily release. Input: one approved checksum-bound daily control + sealed track/editorial packets + source-only DFS slate.
Regression mode decrypts and validates existing Dec 3 fixture with no R2 client or writes.
Production mode writes only absent objects, verifies exact bytes and metadata, and never replaces a conflict.
"""
import argparse,base64,hashlib,json,os,re,subprocess,sys,zlib
from datetime import datetime,date,time,timedelta,timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from daily_release_validation import validate
from pci_card_overlay import load_bundle,overlay
from pci_morning_field_hold import POLICY as PCI_FIELD_HOLD_POLICY
import boto3
from botocore.exceptions import ClientError
sha=lambda b:hashlib.sha256(b).hexdigest()
compact=lambda x:json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise ValueError(m)
def h64(v):return isinstance(v,str) and bool(re.fullmatch("[a-f0-9]{64}",v))
def open_sealed(enc,h,rawh,limit):
 need(h64(h) and h64(rawh) and sha(enc)==h,"Cipher identity")
 z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),limit+1)
 need(z.eof and not z.unused_data and len(raw)<=limit and sha(raw)==rawh,"Receipt bundle identity")
 return json.loads(raw)
class Storage:
 def __init__(self,dry):
  self.dry=dry;self.objects={};self.reads=0;self.writes=0
  self.client=None if dry else boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(self,k):
  self.reads+=1
  if self.dry:return self.objects.get(k,(None,{}))
  try:
   o=self.client.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
  except ClientError as e:
   if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
   raise
 def put(self,k,b,md):
  old,om=self.get(k)
  if old is not None:
   need(old==b and all(om.get(a)==v for a,v in md.items()),"Existing immutable stage conflict "+k)
   print("VERIFIED_EXISTING",k,flush=True);return
  if self.dry:self.objects[k]=(b,md)
  else:self.client.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=md,IfNoneMatch="*")
  self.writes+=1
  rb,rm=self.get(k);need(rb==b and all(rm.get(a)==v for a,v in md.items()),"Readback failure "+k)
  print("VERIFIED_STAGE",k,sha(b),flush=True)
LATE_INITIAL_PICK_MODE="late_initial_pick_only"
def late_pick_guard(storage,batch,now,manifest_sha):
 D=batch["date"];DUE=batch["release_at"];tz=ZoneInfo("America/New_York")
 need(batch.get("initial_release_mode")==LATE_INITIAL_PICK_MODE and now.astimezone(tz).date().isoformat()==D and now>=datetime.fromisoformat(DUE.replace("Z","+00:00")),"Late Pick date/window")
 manifest,mm=storage.get("projections/qa/"+D+"/staged-release.json")
 need(manifest and h64(manifest_sha) and sha(manifest)==manifest_sha and mm.get("customer_publish_approved")=="true" and mm.get("release_at")==DUE,"Late initial canonical manifest changed")
 for row in batch["tracks"]:
  c=row["card"];src=row["canonical_source"];slug=src["key"].rsplit("/",1)[1].removesuffix(".json")
  first=min(datetime.combine(date.fromisoformat(D),datetime.strptime(v,"%I:%M %p ET").time(),tz) for v in c["post_times_by_race"].values())
  need(first-now>=timedelta(seconds=120),"Late initial before first post required "+slug)
  b,md=storage.get(src["key"]);need(b and sha(b)==src["sha256"] and md.get("customer_publish_approved")=="true" and md.get("release_at")==DUE,"Late initial canonical source changed "+slug)
  need(not storage.get("projections/qa/"+D+"/final-fields/"+slug+".json")[0],"Late initial final field exists "+slug)
  need(not storage.get("racing-intelligence/product-tabs/pick-tickets/"+D+"/"+slug+".json")[0],"Late initial issued parent exists "+slug)

def commit_pick_plan(storage,plan):
 # Recheck the actual release boundary after canonical storage. The initial
 # plan never writes a customer or stage object until the exact source exists.
 key,body,meta,counts=plan
 batch=json.loads(body)
 if batch.get("initial_release_mode")==LATE_INITIAL_PICK_MODE:
  late_pick_guard(storage,batch,datetime.now(timezone.utc),meta.get("late_initial_manifest_sha256"))
  # Recheck the time after the remote source reads, not only at preparation.
  now=datetime.now(timezone.utc)
  need(all(datetime.fromisoformat(r["competitive_morning_witness"]["first_post_utc"].replace("Z","+00:00"))-now>=timedelta(seconds=120) for r in batch["tracks"]),"Late initial safe post window closed before write")
 else:need(datetime.now(timezone.utc)<datetime.fromisoformat(meta["release_at"].replace("Z","+00:00")),"Competitive morning staging window closed before write")
 # A full-slate stage must never compete with an already accepted per-track stage.
 if key.endswith("/revision-0001.json"):
  for row in batch["tracks"]:
   slug=row["canonical_source"]["key"].rsplit("/",1)[1].removesuffix(".json")
   need(not storage.get("pick-tickets/staging/"+batch["date"]+"/supplements/"+slug+".json")[0],"Independent stage exists; use scoped release "+slug)
 storage.put(key,body,meta)
 print("DAILY_PICK_STAGE_PASS",counts["tracks"],counts["sequences"],flush=True)

INDEPENDENT_PICK_MODES={"independent_pick_only","late_independent_pick_only"}
INDEPENDENT_PICK_SOURCE_KIND="OWNER_APPROVED_CANONICAL_TRACK_V1"

def independent_pick_release(control,m,mb,cards,proofs,storage,pci):
 # The core manifest remains a complete, immutable slate. A release request
 # contains only independently reviewed tracks, each with its own immutable
 # stage and receipt. Never write another product or replace an issued parent.
 D=control["date"];DUE=control["release_at"];SRC=control["source_sha256"]
 selected=control.get("pick_release_tracks")
 byslug={t["slug"]:t for t in m["tracks"]}
 need(isinstance(selected,dict) and selected and set(selected)<=set(byslug) and all(type(v) is int and v>0 for v in selected.values()),"Independent Pick track/count scope")
 need(sum(selected.values())==control["counts"]["sequences"],"Independent Pick sequence total")
 names={byslug[k]["name"] for k in selected}
 packet=control.get("finished_pick",{})
 need(packet.get("policy")=="RR-PICK-COMPETITIVE-OWNER-REVIEW-V1" and control.get("competitive_morning_scope")=="OWNER_AUTHORIZED_INITIAL_MORNING_V1","Independent Pick authority")
 need(set(control.get("competitive_morning_pins",{}))==set(selected) and set(control.get("pick_specs",{}))==names,"Independent Pick review scope")
 stored,md=storage.get("projections/qa/"+D+"/staged-release.json")
 need(stored==mb and md.get("customer_publish_approved")=="true" and md.get("release_at")==DUE,"Independent Pick exact core manifest required")
 enc=(Path("private-ingest")/D.replace("-","")/"finished-picks.enc.txt").read_bytes().strip()
 finished=open_sealed(enc,packet["cipher_sha256"],packet["raw_sha256"],4000000)
 need(isinstance(finished.get("tracks"),list) and len(finished["tracks"])==len(names) and {t["track"] for t in finished["tracks"]}==names,"Independent finished track inventory")
 need(finished.get("date")==D and finished.get("mode")=="morning" and finished.get("schema_version")==1 and finished.get("scope")==control["competitive_morning_scope"] and finished.get("policy")==packet["policy"],"Independent finished packet identity")
 main,mainmeta=storage.get("pick-tickets/staging/"+D+"/revision-0001.json")
 main_names=set()
 if main:
  need(mainmeta.get("stage_only")=="true" and mainmeta.get("sha256")==sha(main),"Existing main Pick stage identity")
  main_names={r["card"]["track"] for r in json.loads(main)["tracks"]}
 complete=[];held=[]
 for slug,n in selected.items():
  try:
   t=byslug[slug];name=t["name"]
   need(name not in main_names,"Track already covered by immutable main stage")
   c=next(c for c in cards if c["track_name"]==name)
   pr=next(p for p in proofs if p["track"]["name"]==name)
   need(sha(compact(c))==t["dashboard_sha256"],"Independent canonical input hash")
   raw,cm=storage.get("projections/dashboard/"+D+"/"+slug+".json")
   need(raw==compact(c) and cm.get("customer_publish_approved")=="true" and cm.get("release_at")==DUE,"Independent approved canonical input")
   sc=dict(control)
   sc["mode"]=LATE_INITIAL_PICK_MODE if control["mode"]=="late_independent_pick_only" else "independent_pick_only"
   sc["competitive_morning_pins"]={slug:control["competitive_morning_pins"][slug]}
   sc["pick_specs"]={name:control["pick_specs"][name]}
   for field in ("explicit_pick_specs","coupled_interests","non_participating_races"):
    if field in sc:sc[field]={name:sc[field][name]} if name in sc[field] else {}
   row=next(t for t in finished["tracks"] if t["track"]==name)
   f={**finished,"tracks":[row]}
   pin=sha(compact({"manifest_sha256":sha(mb),"date":D,"release_at":DUE,"source":SRC,"slug":slug,"count":n,"mode":sc["mode"],"scope":sc["competitive_morning_scope"],"pins":sc["competitive_morning_pins"],"specs":sc["pick_specs"],"explicit":sc.get("explicit_pick_specs",{}),"coupled":sc.get("coupled_interests",{}),"nonparticipating":sc.get("non_participating_races",{}),"menu_text_recovery":sc.get("menu_text_recovery",[]),"finished":f}))
   key="pick-tickets/staging/"+D+"/supplements/"+slug+".json"
   extras={"source_kind":INDEPENDENT_PICK_SOURCE_KIND,"canonical_manifest_sha256":sha(mb),"competitive_morning_scope":sc["competitive_morning_scope"],"competitive_morning_control_sha256":pin}
   if sc["mode"]==LATE_INITIAL_PICK_MODE:extras["late_initial_manifest_sha256"]=sha(mb)
   old,om=storage.get(key)
   if old is not None:
    prior=json.loads(old)
    need(om.get("stage_only")=="true" and om.get("customer_publish_approved")=="false" and om.get("sha256")==sha(old) and om.get("release_at")==DUE and om.get("source_sha256")==SRC and all(om.get(k)==v for k,v in extras.items()) and prior.get("date")==D and prior.get("finished_output_authority")==packet["policy"] and len(prior["tracks"])==1 and prior["tracks"][0]["card"]["track"]==name and len(prior["tracks"][0]["card"]["sequences"])==n,"Existing independent stage differs")
    complete.append(slug);print("DAILY_PICK_TRACK_REUSE",slug,n,flush=True);continue
   need(not storage.get("projections/qa/"+D+"/final-fields/"+slug+".json")[0],"Independent final field already changed")
   need(not storage.get("racing-intelligence/product-tabs/pick-tickets/"+D+"/"+slug+".json")[0],"Independent issued parent exists")
   x={"manifest":{**m,"tracks":[t]},"cards":[c],"proofs":[pr],"control":sc,"finished":f,"pci":pci,"canonical_raws":{slug:compact(c).decode()},"staging_at":datetime.now(timezone.utc).isoformat().replace("+00:00","Z")}
   p=subprocess.run(["node","scripts/build_daily_pick_stage.mjs"],input=compact(x),capture_output=True)
   need(p.returncode==0,"Independent Pick validation failed: "+next((v.strip() for v in p.stderr.decode(errors="replace").splitlines() if v.startswith("Error: ")),"receiver rejected track"))
   batch=json.loads(p.stdout)
   need(len(batch["tracks"])==1 and batch["tracks"][0]["card"]["track"]==name and len(batch["tracks"][0]["card"]["sequences"])==n,"Independent Pick output inventory")
   plan=(key,p.stdout,{"stage_only":"true","sha256":sha(p.stdout),"release_at":DUE,"source_sha256":SRC,"customer_publish_approved":"false",**extras},{"tracks":1,"sequences":n})
   commit_pick_plan(storage,plan)
   complete.append(slug);print("DAILY_PICK_TRACK_STAGE_PASS",slug,n,flush=True)
  except Exception as exc:
   held.append(slug);print("DAILY_PICK_TRACK_HELD",slug,type(exc).__name__,str(exc)[:250],flush=True)
 print("INDEPENDENT_PICK_RELEASE_SUMMARY",json.dumps({"date":D,"requested":sorted(selected),"staged":complete,"held":held,"not_requested":sorted(set(byslug)-set(selected)),"reads":storage.reads,"writes":storage.writes}),flush=True)
 need(not held,"Independent Pick tracks held: "+",".join(held))

def product(mode,control,m,mb,cards,proofs,e,storage,pci=None,*,defer_pick=False):
 D=control["date"];DUE=control["release_at"];SRC=control["source_sha256"];counts=control["counts"]
 def put(k,b,extra=None):
  md={"stage_only":"true","sha256":sha(b),"release_at":DUE,"source_sha256":SRC,"customer_publish_approved":"false",**(extra or {})}
  if control.get("expected_regression_sha256") and k.endswith("/revision-0001.json"):
   need(sha(b)==control["expected_regression_sha256"][mode],"Regression bytes differ "+mode)
  storage.put(k,b,md)
 if mode=="pick":
  packet=control.get("finished_pick",{});legacy=("RR-PICK-1.1-CORE-PASS-2026-12-06" if D>="2026-12-07" else "RR-PICK-1.1-QUALITY-2026-12-05" if D>="2026-12-06" else "CSF-1.4")
  competitive=packet.get("policy")=="RR-PICK-COMPETITIVE-OWNER-REVIEW-V1"
  need((packet.get("policy")==legacy or competitive) and h64(packet.get("cipher_sha256")) and h64(packet.get("raw_sha256")),"Private finished Pick packet required")
  stage_key="pick-tickets/staging/"+D+"/revision-0001.json"
  extras={}
  if competitive:
   need(control.get("competitive_morning_scope")=="OWNER_AUTHORIZED_INITIAL_MORNING_V1" and isinstance(control.get("competitive_morning_pins"),dict) and set(control["competitive_morning_pins"])=={t["slug"] for t in m["tracks"]},"Separate authenticated initial review control")
   # Pin the full reviewed transport/control and exact canonical manifest.
   # A successful prior immutable stage may be reused after the short
   # qualification clock expires, without opening the scoring or review lanes.
   control_hash=sha(compact({"control":control,"manifest_sha256":sha(mb)}))
   extras={"competitive_morning_scope":control["competitive_morning_scope"],"competitive_morning_control_sha256":control_hash}
   if control.get("mode")==LATE_INITIAL_PICK_MODE:extras["late_initial_manifest_sha256"]=sha(mb)
   old,md=storage.get(stage_key)
   if old is not None:
    need(md.get("stage_only")=="true" and md.get("customer_publish_approved")=="false" and md.get("sha256")==sha(old) and md.get("release_at")==DUE and md.get("source_sha256")==SRC and all(md.get(k)==v for k,v in extras.items()),"Existing competitive stage differs from approved control")
    prior=json.loads(old);need(prior.get("date")==D and prior.get("finished_output_authority")==packet["policy"] and prior.get("source_archive_sha256")==SRC and len(prior["tracks"])==counts["tracks"] and sum(len(t["card"]["sequences"]) for t in prior["tracks"])==counts["sequences"],"Existing competitive stage scope")
    print("DAILY_PICK_STAGE_REUSE",counts["tracks"],counts["sequences"],flush=True);return
  enc=(Path("private-ingest")/D.replace("-","")/"finished-picks.enc.txt").read_bytes().strip()
  finished=open_sealed(enc,packet["cipher_sha256"],packet["raw_sha256"],4000000)
  if D>='2026-12-11' and pci is None: pci,_=load_bundle(D,open_sealed)
  x={"manifest":m,"cards":cards,"proofs":proofs,"control":control,"finished":finished,"pci":pci}
  if competitive:
   x.update(canonical_raws={t["slug"]:compact(next(c for c in cards if c["track_name"]==t["name"])).decode() for t in m["tracks"]},staging_at=datetime.now(timezone.utc).isoformat().replace("+00:00","Z"))
  p=subprocess.run(["node","scripts/build_daily_pick_stage.mjs"],input=compact(x),capture_output=True);need(p.returncode==0,"Finished Pick output validation failed: "+next((line.strip() for line in p.stderr.decode(errors="replace").splitlines() if line.startswith("Error: ")), "Pick receiver rejected the packet"))
  batch=json.loads(p.stdout);need(len(batch["tracks"])==counts["tracks"] and sum(len(t["card"]["sequences"]) for t in batch["tracks"])==counts["sequences"],"Sequence inventory")
  if competitive:
   plan=(stage_key,p.stdout,{"stage_only":"true","sha256":sha(p.stdout),"release_at":DUE,"source_sha256":SRC,"customer_publish_approved":"false",**extras},counts)
   if defer_pick:return plan
   commit_pick_plan(storage,plan);return
  need(not defer_pick,"Deferred preparation is competitive-only")
  put(stage_key,p.stdout,extras)
  print("DAILY_PICK_STAGE_PASS",counts["tracks"],counts["sequences"],flush=True)
  return
 need(e["date"]==D and e["source"]==SRC and e["release_at"]==DUE and len(e["decisions"])==counts["decisions"],"Editorial packet identity")
 ed=e["radar"] if mode=="radar" else e["target"]["customer_edition"]
 need(mode in ("radar","target"),"Unknown product")
 proofhash=sha(compact(e["decisions"]));need(proofhash==e["radar"]["receipts"]["editorial_qa_sha256"]==e["target"]["editorial_sha256"],"Editorial decision binding")
 # Validate all qualified rows and editorial dispositions against the complete stored slate.
 rows={ (c["track_name"],r["race_number"],h["program_number"]):h for c in cards for r in c["races"] for h in r["entries"]}
 ml=lambda h:float(re.split(r"[-/]",h["morning_line"])[0])/float(re.split(r"[-/]",h["morning_line"])[1])
 eligible=set()
 for c in cards:
  for r in c["races"]:
   fav=min(r["entries"],key=ml); unique=sum(ml(h)==ml(fav) for h in r["entries"])==1
   for h in r["entries"]:
    p=h["win_probability_exact"]/100;v=ml(h);k=(c["track_name"],r["race_number"],h["program_number"])
    if v>=6 and p>=1/7 and p*(1+v)-1>=.5:eligible.add(("Radar",*k))
    if unique and h!=fav and v>ml(fav) and h["win_probability_exact"]-fav["win_probability_exact"]>=10 and v>1/p-1:eligible.add(("Target",*k))
 decisions={(d["product"],d["track"],d["race"],d["program"]):d["decision"] for d in e["decisions"]}
 need(len(decisions)==len(e["decisions"]) and set(decisions)==eligible and set(decisions.values())<={"PASS","HOLD"},"Editorial coverage")
 expected={k for k,v in decisions.items() if v=="PASS" and k[0]==("Radar" if mode=="radar" else "Target")}
 actual={("Radar",h["track"],h["race_number"],h["program_number"]) for h in ed["candidates"]} if mode=="radar" else {("Target",h["track"],h["race_number"],h["attack"]["program_number"]) for h in ed["targets"]}
 need(actual==expected and len(actual)==counts[mode],"Editorial selection coverage")
 p=subprocess.run(["node","scripts/verify_daily_editorial.mjs",mode],input=compact({"cards":cards,"edition":ed}),capture_output=True)
 need(p.returncode==0,"Product validator/parity failure: "+p.stderr.decode(errors="replace")[-500:])
 root="intelligence/longshot-radar/staging/"+D+"/" if mode=="radar" else "intelligence/target-list/staging/"+D+"/"
 put(root+"editorial-decisions-0001.json",compact(e["decisions"]))
 if mode=="radar":put(root+"revision-0001.json",p.stdout)
 else:
  target=e["target"];target["source_manifest_sha256"]=sha(mb)
  for receipt in target["source_receipts"]:
   pr=next(v for v in proofs if v["track"]["name"]==receipt["track"]);r=pr["receipt"];need(receipt["receipt_sha256"]==next(c for c in cards if c["track_name"]==receipt["track"])["model_receipts"]["tri_sha256"] and receipt["score_sha256"]==r["scored_pwin_output_sha256"] and receipt["effective_79_sha256"]==r["scored_79_feature_matrix_sha256"] and receipt["audit_sha256"]==r["trainer_jockey_model_input_audit_sha256"] and receipt["pdf_sha256"]==pr["original_pdf_sha256"] and receipt["listed_runners"]==r["starters"]+len(pr["excluded"]),"Target actual source receipt")
   if D>="2026-12-10":
    mt=pr["track"];receipt.update(track_code=pr["track_code"],races=mt["races"],runners=r["starters"],receipt_status=r["status"],tj_role_receipt=r["permanent_tj_v4_role_proof"],max_mass_error=r["max_race_probability_mass_error"])
  if D>="2026-12-10":
   target.update(race_date=D,release_at=DUE,source_zip_sha256=SRC,source_track_count=counts["tracks"],source_race_count=counts["races"],source_active_runners=counts["active"],source_listed_runners=counts["listed"],source_exclusions=[dict(x,track=pr["track"]["name"]) for pr in proofs for x in pr["excluded"]])
   need(all(x.get("track_code") for x in target["source_receipts"]),"Target track codes")
  for field in target["selected_race_full_fields"]:
   r=next(r for c in cards if c["track_name"]==field["track"] for r in c["races"] if r["race_number"]==field["race"]);need(r["entries"]==field["runners"],"Target field changed")
  put(root+"revision-0001.json",compact(target),{"editorial_sha256":proofhash})
 print("DAILY_"+mode.upper()+"_STAGE_PASS",len(actual),flush=True)

def main():
 parser=argparse.ArgumentParser();parser.add_argument("--verify-only",action="store_true");a=parser.parse_args()
 need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
 cp=Path("tests/fixtures/daily-release-20261203.json" if a.verify_only else "private-ingest/daily-release/current.json")
 control=json.loads(cp.read_text());D=control["date"];DUE=control["release_at"];SRC=control["source_sha256"];counts=control["counts"]
 day=date.fromisoformat(D);tz=ZoneInfo("America/New_York");due=datetime.combine(day,time(3),tz).astimezone(timezone.utc)
 need(control["schema_version"]==1 and due.isoformat().replace("+00:00","Z")==DUE and h64(SRC) and h64(control["bundle_sha256"]),"Control identity")
 now=datetime.now(tz)
 recovery=not a.verify_only and control.get("mode")=="late_partial_cards"
 late_initial=not a.verify_only and control.get("mode")=="late_initial_20261212"
 late_pick=not a.verify_only and control.get("mode")==LATE_INITIAL_PICK_MODE
 independent_pick=not a.verify_only and control.get("mode") in INDEPENDENT_PICK_MODES
 if recovery:
  need(D=="2026-12-05" and SRC=="68f85a6b3ff3426bee04dec69a731a3228b7684446633b302c617ae49b0c96dd" and now.date()==day and now.astimezone(timezone.utc)>=due and "expected_regression_sha256" not in control,"Outside authorized December 5 card recovery window")
  need(control.get("missing_source_tracks")==["Charles Town","Gulfstream Park","Los Alamitos Race Course"] and counts["tracks"]==10 and counts["races"]==88 and counts["active"]==782,"Exact recovery scope")
 elif late_initial:
  # Explicit owner-authorized December 12 initial edition; no historical or other-date exception.
  need(D=="2026-12-12" and SRC=="a07b41377da72626d5e7bd46639fa6652a0b7aeac3a4621b172f50898401899d" and now.date()==day and now.astimezone(timezone.utc)>=due and "expected_regression_sha256" not in control,"Outside authorized December 12 initial release window")
 elif independent_pick and control["mode"]=="late_independent_pick_only":need(now.date()==day and now.astimezone(timezone.utc)>=due and "expected_regression_sha256" not in control,"Independent late Pick same-day authority")
 elif late_pick:need(now.date()==day and now.astimezone(timezone.utc)>=due and control.get("finished_pick",{}).get("policy")=="RR-PICK-COMPETITIVE-OWNER-REVIEW-V1" and "expected_regression_sha256" not in control,"Late Pick same-day authority")
 elif not a.verify_only:need(now.astimezone(timezone.utc)<due and day in (now.date(),now.date()+timedelta(days=1)) and "expected_regression_sha256" not in control,"Outside authorized staging window")
 need(all(type(counts[k]) is int and counts[k]>=0 for k in ("tracks","races","active","listed","dd","sequences","decisions","radar","target")) and 1<=counts["tracks"]<=25 and counts["races"]>0 and counts["active"]>0 and counts["listed"]>=counts["active"],"Inventory invalid")
 P=Path("private-ingest")/D.replace("-","")
 local=json.loads((P/"manifest.json").read_text())
 need(local["date"]==D and local["release_at"]==DUE and local["source_sha256"]==SRC and len(local["tracks"])==counts["tracks"],"Source manifest")
 slugs=[t["slug"] for t in local["tracks"]];need(len(set(slugs))==len(slugs) and all(re.fullmatch("[a-z0-9-]+",x) for x in slugs),"Track slug")
 encrypted={slug:(P/(slug+".txt")).read_text().strip() for slug in slugs}
 need(sha(compact({"manifest":local,"encrypted":encrypted}))==control["bundle_sha256"],"Bundle hash")
 pci=None; pci_holds=[]; pci_rated=0
 if not a.verify_only and D>='2026-12-05':
  pci,pm=load_bundle(D,open_sealed)
  need(pm['source_sha256']==SRC and pm['tracks']==counts['tracks'] and pm['runners']==counts['active'] and pm['races']==counts['races'] and set(pci['tracks'])==set(slugs),'Mandatory PCI morning inventory')
  if pci['schema_version']==2:
   need(control.get('pci_hold_policy')==PCI_FIELD_HOLD_POLICY and control.get('pci_expected_hold')=={'rated_runners':pm['rated_runners'],'held_runners':pm['held_runners'],'held_races':pm['held_races'],'ledger_sha256':pci['ledger_sha256']},'Explicit authenticated PCI field hold authorization')
  else:need(not control.get('pci_hold_policy') and not control.get('pci_expected_hold'),'Unexpected PCI hold control')
 cards=[];proofs=[];tracks=[];objects=[];conditional=0;prescratched=0;pool_count=0
 for t in local["tracks"]:
  slug=t["slug"];d=open_sealed(encrypted[slug].encode(),t["cipher_sha256"],t["raw_sha256"],200000)
  c,f,pending=d["card"],d["model"],d["pending"]
  if pending:
   need(t.get("original_pdf_sha256")==d["original_pdf_sha256"] and t.get("track_code")==f.get("track_code"),"Unassigned rider source identity")
   nr=json.loads(d["tri_receipt_raw"])["rating_resolution_gate"]
   need(nr["status"]=="PASS" and nr["unresolved_fields"]==0 and nr["score_input_changes"].get("jockey_availability_neutralized",0)>=len(pending),"Unassigned rider neutral proof")
  validate(c,f,pending,t,local)
  if recovery or late_initial or late_pick:
   first=min(datetime.combine(day,datetime.strptime(r["post_time_et"].replace(" ET",""),"%I:%M %p").time(),tz) for r in c["races"])
   need(first-datetime.now(tz)>=timedelta(seconds=60),"Recovery before first post required "+t["slug"])
  need(h64(d["original_pdf_sha256"]) and h64(d["scoring_pdf_sha256"]),"Missing source identity")
  r=json.loads(d["tri_receipt_raw"]);fr=json.loads(d["f4_receipt_raw"])
  need(sha(d["tri_receipt_raw"].encode())==c["model_receipts"]["tri_sha256"] and sha(d["f4_receipt_raw"].encode())==c["model_receipts"]["f4_sha256"],"Receipt hash")
  need(r["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and r["frozen_runtime_archive_sha256"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and r["swd_interim_policy"]["gamma"]==.925 and r["rating_resolution_gate"]["unresolved_fields"]==0 and r["races"]==t["races"] and r["starters"]==t["runners"] and fr["status"]=="PASS" and fr["scratch_state"]=="PRESCRATCH" and fr["pwin_output_sha256"]==r["scored_pwin_output_sha256"] and fr["pwin_receipt_sha256"]==c["model_receipts"]["tri_sha256"] and fr["consumed_feature_matrix_sha256"]==r["scored_79_feature_matrix_sha256"] and fr["pwin_mutated"] is False,"Actual model proof")
  exclusions=d["conditional_roster"];conditional+=len(exclusions);prescratched+=sum(x["status"]=="SCRATCHED" for x in exclusions);pool_count+=len(c["daily_double_pools"])
  active={(r["race_number"],e["program_number"]) for r in c["races"] for e in r["entries"]};excluded={(x["race"],x["program"]) for x in exclusions}
  need(len(excluded)==len(exclusions) and not active&excluded and all(x["status"] in ("SCRATCHED","NOT_DRAWN") and x["horse"] for x in exclusions),"Conditional roster")
  cb,fb=compact(c),compact(f)
  meta={"source_sha256":SRC,"badge_sha256":f["badge_sha256"],"f4_receipt_sha256":f["f4_receipt_sha256"],"stage":"PRESCRATCH","customer_publish_approved":"true","release_at":DUE,"release_sha256":t["raw_sha256"]}
  if pci is not None:
   pt=pci['tracks'][slug];pm,pr=overlay(cb,pt,morning=True)
   pci_rated+=pr['rated']
   if pr['held_races']:
    need(pci['schema_version']==2 and control.get('pci_hold_policy')==PCI_FIELD_HOLD_POLICY,'Unapproved morning PCI hold')
    for hold in pt['held_fields']:
     need(hold['source_pdf_sha256']==d['original_pdf_sha256'],'PCI hold source PDF differs')
    missing=sum(len(race['entries']) for race in c['races'] if race['race_number'] in pr['held_races'])
    need(pr['rated']+missing==t['runners'] and missing>0,'PCI field hold coverage')
    pci_holds.append({'track':t['name'],'races':pr['held_races'],'runners':missing})
   else:need(pr['rated']==t['runners'],'Mandatory complete morning PCI')
   meta=meta|pm
   pcirec=compact({'schema_version':1,'status':'VERIFIED_PCI_DISPLAY_PARTIAL' if pr['held_races'] else 'VERIFIED_PCI_DISPLAY_REVISION','date':D,'slug':slug,'ledger_sha256':pci['ledger_sha256'],'rules_sha256':pci['rules_sha256'],'checkpoint_sha256':pt['checkpoint_sha256'],'tri_sha256':pt['tri_sha256'],'f4_sha256':pt['f4_sha256'],**pr})
   objects.append(('production/pci/'+D+'/'+slug+'/'+pr['rated_sha256']+'.json',pcirec,{'customer_publish_approved':'true','sha256':sha(pcirec)}))
   print('PCI_MORNING_FIELD_HOLD' if pr['held_races'] else 'PCI_MORNING_COMPLETE',slug,pr['rated'],pr['held_races'],flush=True)
  roster=compact({"race_date":D,"track":t["name"],"original_pdf_sha256":d["original_pdf_sha256"],"scoring_pdf_sha256":d["scoring_pdf_sha256"],"conditional_roster":exclusions,"pending_jockeys":pending})
  objects.extend([("projections/dashboard/"+D+"/"+slug+".json",cb,meta),("projections/f4-ordered/"+D+"/"+slug+".json",fb,meta),("projections/qa/"+D+"/conditional-roster/"+slug+".json",roster,meta),("race-day-pulse/prescratch/"+D+"/"+slug+".json",cb,{"stage":"PRESCRATCH_PULSE_BASE","original_source_sha256":sha(cb)})])
  mt={"name":t["name"],"slug":slug,"races":t["races"],"runners":t["runners"],"dashboard_sha256":sha(cb),"ordered_sha256":sha(fb),"unassigned_jockey_count":len(pending)}
  tracks.append(mt);cards.append(c);proofs.append({"track":mt,"track_code":t["track_code"],"receipt":r,"f4":fr,"scoring_pdf_sha256":d["scoring_pdf_sha256"],"original_pdf_sha256":d["original_pdf_sha256"],"excluded":exclusions})
 need(sum(t["races"] for t in tracks)==counts["races"] and sum(t["runners"] for t in tracks)==counts["active"] and conditional==counts["listed"]-counts["active"] and pool_count==counts["dd"],"Slate totals")
 if pci is not None and pci['schema_version']==2:
  expected=control['pci_expected_hold'];need(pci_rated==expected['rated_runners'] and sum(h['runners'] for h in pci_holds)==expected['held_runners'] and sum(len(h['races']) for h in pci_holds)==expected['held_races'] and pci_rated+expected['held_runners']==counts['active'],'PCI verified hold inventory')
 else:need(not pci_holds,'Unapproved PCI field holds')
 m={"schema_version":1,"status":"VERIFIED_STAGED","scope":"VERIFIED_COMPLETE_SLATE","missing_source_tracks":[],"race_date":D,"release_at":DUE,"source_sha256":SRC,"tracks":tracks}
 if recovery:
  need(sorted([t["name"] for t in tracks]+control["missing_source_tracks"])==control["expected_tracks"] and len(set(control["expected_tracks"]))==13,"Recovery inventory")
  m["scope"]="VERIFIED_PARTIAL_SLATE"
  m["missing_source_tracks"]=control["missing_source_tracks"]
 if pci_holds:m['pci_status']='PARTIAL_CONFIDENCE_HELD';m['pci_held_fields']=pci_holds
 mb=compact(m)
 storage=Storage(a.verify_only);fail=['pci'] if pci_holds else []
 if independent_pick:
  need(not pci_holds,"Independent Pick requires complete confidence")
  independent_pick_release(control,m,mb,cards,proofs,storage,pci)
  return
 if late_pick:
  # Exact prior core, confidence and baseline stage required. No other writes.
  need(not pci_holds,"Late initial requires complete confidence")
  stored,md=storage.get("projections/qa/"+D+"/staged-release.json")
  need(stored==mb and md.get("customer_publish_approved")=="true" and md.get("release_at")==DUE,"Late initial existing manifest differs")
  for k,b,expected in objects:
   old,om=storage.get(k);need(old==b and all(om.get(a)==v for a,v in expected.items()),"Late initial existing source differs "+k)
  plan=product('pick',control,m,mb,cards,proofs,None,storage,pci,defer_pick=True)
  if plan is not None:commit_pick_plan(storage,plan)
  print("LATE_INITIAL_PICK_ONLY_COMPLETE",D,counts["tracks"],counts["sequences"],"reads",storage.reads,"writes",storage.writes,flush=True)
  return
 # Prepare the exact reviewed Pick stage once before the track storage loop.
 # An invalid Pick packet does not stop independent core/editorial products.
 early_pick=not recovery and control.get('finished_pick',{}).get('policy')=='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1'
 pick_plan=None
 if early_pick:
  try:pick_plan=product('pick',control,m,mb,cards,proofs,None,storage,pci,defer_pick=True)
  except Exception as exc:fail.append('pick');print('DAILY_PRODUCT_HELD','pick',type(exc).__name__,str(exc)[:250],flush=True)
 for k,b,md in objects:
  try:storage.put(k,b,md)
  except Exception as exc:
   if not k.startswith("race-day-pulse/prescratch/"):raise
   print("PULSE_BASELINE_HELD",k,str(exc)[:120],flush=True);fail.append("pulse")
 storage.put("projections/qa/"+D+"/staged-release.json",mb,{"customer_publish_approved":"true","release_at":DUE})
 if recovery:
  need(not fail,"Pulse baseline write held")
  print("LATE_PARTIAL_CARD_STORAGE_VERIFIED",json.dumps({"date":D,"tracks":len(tracks),"races":counts["races"],"runners":counts["active"],"missing":m["missing_source_tracks"]}),flush=True)
  return
 # DFS uses only source morning lines/purses and the independent frozen salary engine.
 try:
  checkdfs="""import fs from 'node:fs';import {validStage} from './src/fantasy-calendar.js';import {frozenBetaSlate} from './src/fantasy-beta-slate.js';const [d,nr,nh,source]=process.argv.slice(1);const x=JSON.parse(fs.readFileSync('public/fantasy/slate-'+d+'.json'));if(!validStage(x,d)||x.races.length!==+nr||x.sourceManifest.expectedHorses!==+nh||x.sourceManifest.sourceSha256!==source)throw Error('DFS source slate differs');for(const size of [5,10,15]){const p=frozenBetaSlate(x,size);if(p.horses.size!==+nh||[...p.horses.values()].some(h=>!Number.isFinite(h.salary)||h.salary<100))throw Error('Salary validation');}console.log('DFS_SOURCE_AND_SALARY_PASS',nh);"""
  subprocess.run(["node","--input-type=module","-e",checkdfs,D,str(counts["races"]),str(counts["listed"]-prescratched),SRC],check=True)
 except Exception as exc:fail.append("dfs");print("DFS_HELD",str(exc)[:120],flush=True)
 # Decrypt one editorial packet for both products; missing editorial never blocks Pick.
 e=None
 try:
  ed=control["editorial"];need(type(ed["parts"]) is int and 1<=ed["parts"]<=40,"Editorial parts")
  enc=b"".join((P/("editorial-part%02d.txt"%i)).read_bytes().strip() for i in range(ed["parts"]))
  e=open_sealed(enc,ed["cipher_sha256"],ed["raw_sha256"],1000000)
 except Exception as exc:print("EDITORIAL_PACKET_HELD",str(exc)[:120],flush=True)
 target_editorial=e
 # Scoped recovery of an unpublished Target List after the Radar stage is immutable.
 if control.get("target_editorial"):
  need(not a.verify_only and D=="2026-12-07" and e is not None,"Target recovery scope")
  override=control["target_editorial"]
  fixed=open_sealed((P/"target-editorial-corrected.enc.txt").read_bytes().strip(),override["cipher_sha256"],override["raw_sha256"],1000000)
  def without_target_copy(packet):
   q=json.loads(json.dumps(packet))
   q["radar"]["receipts"].pop("editorial_qa_sha256")
   q["target"].pop("editorial_sha256")
   q["target"]["customer_edition"]["source"].pop("editorial_sha256")
   for row in q["decisions"]:
    if row["product"]=="Target" and row["decision"]=="PASS":row.pop("analysis")
   for rows in (q["target"]["targets"],q["target"]["customer_edition"]["targets"]):
    for row in rows:row.pop("analysis")
   return q
  need(without_target_copy(fixed)==without_target_copy(e),"Target recovery changed more than editorial copy")
  copy_by={(row["track"],row["race"],row["program"]):row["analysis"] for row in fixed["decisions"] if row["product"]=="Target" and row["decision"]=="PASS"}
  need(fixed["target"]["targets"]==fixed["target"]["customer_edition"]["targets"] and all(copy_by[(row["track"],row["race_number"],row["attack"]["program_number"])]==row["analysis"] for row in fixed["target"]["targets"]),"Target recovery editorial decision mismatch")
  target_editorial=fixed
 for mode in ("pick","radar","target"):
  try:
   if mode=="pick" and early_pick:
    if pick_plan is not None:commit_pick_plan(storage,pick_plan)
   else:product(mode,control,m,mb,cards,proofs,target_editorial if mode=="target" else e,storage,pci)
  except Exception as exc:fail.append(mode);print("DAILY_PRODUCT_HELD",mode,type(exc).__name__,str(exc)[:250],flush=True)
 print("DAILY_RELEASE_SUMMARY",json.dumps({"date":D,"mode":"dry_replay" if a.verify_only else "private_stage","tracks":counts["tracks"],"races":counts["races"],"active":counts["active"],"storage_reads":0 if a.verify_only else storage.reads,"storage_writes":0 if a.verify_only else storage.writes,"held":fail}),flush=True)
 if fail:raise SystemExit("Held: "+", ".join(fail))
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("DAILY_RELEASE_HOLD "+type(e).__name__+": "+str(e)[:500])
