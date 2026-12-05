"""Date-bound supplement: validate actual cards, receipts and PCI before immutable stage."""
from daily_release import Storage,open_sealed,need,sha,compact,validate,overlay
from pathlib import Path
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
import json,os
from pick_private_score_bridge import REPO
P=Path("private-ingest/20261205/supplements")
D="2026-12-05";DUE=D+"T08:00:00Z";SRC="68f85a6b3ff3426bee04dec69a731a3228b7684446633b302c617ae49b0c96dd";PARENT="211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf"
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
 now=datetime.now(ZoneInfo("America/New_York"));need(now.date().isoformat()==D and now.hour>=3,"Racing day")
 m=json.loads((P/"manifest.json").read_text());need(m["date"]==D and m["release_at"]==DUE and m["source_sha256"]==SRC and m["original_manifest_sha256"]==PARENT,"Manifest")
 expected={"charles-town":("Charles Town",8,74),"gulfstream-park":("Gulfstream Park",11,87),"los-alamitos-race-course":("Los Alamitos Race Course",10,79)}
 need({t["slug"]:(t["name"],t["races"],t["runners"]) for t in m["tracks"]}==expected and len(m["tracks"])==3,"Exact scope")
 storage=Storage(False);base="projections/qa/"+D+"/";orig,om=storage.get(base+"staged-release.json");need(orig and sha(orig)==PARENT and om.get("customer_publish_approved")=="true","Original manifest")
 held=[]
 for t in m["tracks"]:
  slug=t["slug"]
  try:
   d=open_sealed((P/(slug+".enc.txt")).read_bytes(),t["cipher_sha256"],t["raw_sha256"],200000)
   c,f,pending=d["card"],d["model"],d["pending"];validate(c,f,pending,t,m)
   first=min(datetime.combine(now.date(),datetime.strptime(r["post_time_et"].replace(" ET",""),"%I:%M %p").time(),now.tzinfo) for r in c["races"])
   need(first-datetime.now(now.tzinfo)>=timedelta(seconds=60),"Before first post required")
   r=json.loads(d["tri_receipt_raw"]);fr=json.loads(d["f4_receipt_raw"]);need(sha(d["tri_receipt_raw"].encode())==c["model_receipts"]["tri_sha256"] and sha(d["f4_receipt_raw"].encode())==c["model_receipts"]["f4_sha256"],"Receipt hashes")
   need(r["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and r["frozen_runtime_archive_sha256"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and r["rating_resolution_gate"]["unresolved_fields"]==0 and r["races"]==t["races"] and r["starters"]==t["runners"] and fr["status"]=="PASS" and fr["scratch_state"]=="PRESCRATCH" and fr["pwin_output_sha256"]==r["scored_pwin_output_sha256"] and fr["pwin_receipt_sha256"]==c["model_receipts"]["tri_sha256"] and fr["consumed_feature_matrix_sha256"]==r["scored_79_feature_matrix_sha256"] and fr["pwin_mutated"] is False,"Scoring proof")
   excl=d["conditional_roster"];active={(a["race_number"],e["program_number"]) for a in c["races"] for e in a["entries"]};excluded={(x["race"],x["program"]) for x in excl};need(len(excluded)==len(excl) and not active&excluded and all(x["status"] in ("NOT_DRAWN","SCRATCHED") and x["horse"] for x in excl),"Exclusions")
   cb,fb=compact(c),compact(f);pt=d["pci_track"];need(pt["source_sha256"]==SRC and pt["slug"]==slug and pt["rules_sha256"]==d["rules_sha256"],"PCI identity");pm,pr=overlay(cb,pt,morning=True);need(pr["rated"]==t["runners"] and not pr["held_races"],"PCI full coverage")
   meta={"source_sha256":SRC,"badge_sha256":f["badge_sha256"],"f4_receipt_sha256":f["f4_receipt_sha256"],"stage":"PRESCRATCH","customer_publish_approved":"true","release_at":DUE,"release_sha256":t["raw_sha256"],**pm}
   roster=compact({"race_date":D,"track":t["name"],"original_pdf_sha256":d["original_pdf_sha256"],"scoring_pdf_sha256":d["scoring_pdf_sha256"],"conditional_roster":excl,"pending_jockeys":pending})
   pcirec=compact({"schema_version":1,"status":"VERIFIED_PCI_DISPLAY_REVISION","date":D,"slug":slug,"ledger_sha256":d["ledger_sha256"],"rules_sha256":d["rules_sha256"],"checkpoint_sha256":pt["checkpoint_sha256"],"tri_sha256":pt["tri_sha256"],"f4_sha256":pt["f4_sha256"],**pr})
   for k,b,md in [("production/pci/"+D+"/"+slug+"/"+pr["rated_sha256"]+".json",pcirec,{"customer_publish_approved":"true","sha256":sha(pcirec)}),("projections/dashboard/"+D+"/"+slug+".json",cb,meta),("projections/f4-ordered/"+D+"/"+slug+".json",fb,meta),(base+"conditional-roster/"+slug+".json",roster,meta),("race-day-pulse/prescratch/"+D+"/"+slug+".json",cb,{"stage":"PRESCRATCH_PULSE_BASE","original_source_sha256":sha(cb)})]:storage.put(k,b,md)
   proof=compact({"schema_version":1,"status":"VERIFIED_SUPPLEMENT","race_date":D,"release_at":DUE,"source_sha256":SRC,"original_manifest_sha256":PARENT,"track":{"name":t["name"],"slug":slug,"races":t["races"],"runners":t["runners"],"dashboard_sha256":sha(cb),"ordered_sha256":sha(fb)}})
   storage.put(base+"supplemental-release/"+slug+".json",proof,{"customer_publish_approved":"true","release_at":DUE,"source_sha256":SRC})
   print("SUPPLEMENT_STORAGE_PASS",slug,t["races"],t["runners"],flush=True)
  except Exception as e:
   held.append(slug);print("SUPPLEMENT_HELD",slug,type(e).__name__,str(e)[:300],flush=True)
 need(not held,"Held "+str(held))
if __name__=="__main__":main()
