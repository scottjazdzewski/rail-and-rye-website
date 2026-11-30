import os,json,hashlib,urllib.request,urllib.error,datetime,boto3
from pick_private_score_bridge import BUCKET,REPO
D="2026-11-30";due="2026-11-30T08:00:00Z";sql_due="2026-11-30 08:00:00"
assert os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o["Metadata"]
def sha(b):return hashlib.sha256(b).hexdigest()
root=f"projections/qa/{D}/"
raw,meta=get(root+"staged-release.json");m=json.loads(raw);q=json.loads(get(root+"staged-catalog-receipt.json")[0])
assert m["status"]=="VERIFIED_STAGED" and m["scope"]=="VERIFIED_COMPLETE_SLATE" and m["release_at"]==q["release_at"]==due and meta["customer_publish_approved"]=="true"
assert m["source_sha256"]==q["source_sha256"] and len(m["tracks"])==len(q["tracks"])==4
expected={"Mountaineer":(8,70),"Mahoning Valley":(8,64),"Parx Racing":(9,66),"Zia Park":(10,82)}
assert {t["name"] for t in m["tracks"]}=={t["track"] for t in q["tracks"]}==set(expected)
for t in m["tracks"]:
 b,bm=get(f"projections/dashboard/{D}/{t['slug']}.json");f,fm=get(f"projections/f4-ordered/{D}/{t['slug']}.json")
 assert sha(b)==t["dashboard_sha256"] and sha(f)==t["ordered_sha256"] and bm["customer_publish_approved"]=="true" and bm["release_at"]==fm["release_at"]==due
 c=json.loads(b);assert c["race_date"]==D and (len(c["races"]),sum(len(r["entries"]) for r in c["races"]))==expected[t["name"]] and c["swd_interim_policy"]["gamma"]==0.925
 print("EARLY_RELEASE_CARD_VERIFIED",t["name"],flush=True)
token=os.environ.get("CLOUDFLARE_API_TOKEN","").strip()
assert token,"No authorized D1 API token available"
account=os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()
url="https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/9109de34-c3f1-4482-af87-02c3461b84f1/query"
def query(sql,params):
 req=urllib.request.Request(url,data=json.dumps({"sql":sql,"params":params}).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST")
 try:
  with urllib.request.urlopen(req,timeout=20) as resp: v=json.load(resp)
 except urllib.error.HTTPError as e:raise RuntimeError("D1 API HTTP "+str(e.code)) from None
 assert v["success"] and v["result"][0]["success"],"D1 query failed"
 return v["result"][0]
ids=[t["id"] for t in q["tracks"]];assert len(set(ids))==4
marks=",".join("?" for _ in ids)
select="SELECT p.id,p.track,p.status,p.category,p.race_date,p.pdf_expires_at,s.release_at FROM products p JOIN product_release_schedule s ON p.id=s.product_id WHERE p.id IN ("+marks+")"
rows=query(select,ids)["results"]
assert len(rows)==4 and {r["track"] for r in rows}==set(expected) and all(r["status"]=="published" and r["category"]=="Race Cards" and r["race_date"]==D and r["pdf_expires_at"]=="2026-12-01 08:00:00" for r in rows)
now=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
if now<sql_due:
 assert all(r["release_at"]==sql_due or r["release_at"]<=now for r in rows)
 query("UPDATE product_release_schedule SET release_at=? WHERE product_id IN ("+marks+") AND release_at=? AND (SELECT COUNT(*) FROM products WHERE id IN ("+marks+") AND category='Race Cards' AND race_date=? AND status='published')=4",[now,*ids,sql_due,*ids,D])
rows=query(select,ids)["results"];assert len(rows)==4 and all(r["release_at"]<=now for r in rows)
print("EARLY_RELEASE_D1_READBACK_PASS tracks=4 races=35 runners=282",flush=True)
for endpoint in ["/api/fantasy-preview?date=2026-11-30","/api/products"]:
 try:
  req=urllib.request.Request("https://railandryeracing.com"+endpoint,headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
  with urllib.request.urlopen(req,timeout=15) as resp: data=json.load(resp)
 except (OSError,ValueError) as exc:
  print("LIVE_HTTP_PROBE_UNAVAILABLE",endpoint,type(exc).__name__,flush=True);continue
 if "fantasy-preview" in endpoint:
  assert data["date"]==D and data["complete"] and len(data["races"])==35 and sum(len(r["horses"]) for r in data["races"])==282
  print("FANTASY_LIVE_PASS 35 races 282 runners",flush=True)
 else:
  tracks={p.get("track") for p in data["products"] if p.get("category")=="Race Cards" and p.get("race_date")==D}
  assert set(expected)<=tracks,"Public catalog missing early cards"
  print("PUBLIC_EARLY_RELEASE_PASS 4 tracks",flush=True)
