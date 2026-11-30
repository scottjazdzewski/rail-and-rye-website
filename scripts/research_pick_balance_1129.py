#!/usr/bin/env python3
"""Read-only research: exact prefix-count trade-offs at the existing ticket budget."""
import json, os, math, itertools, collections
import boto3
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
B="rail-and-rye-private-cards"
def get(k):
    return json.loads(s.get_object(Bucket=B,Key=k)["Body"].read())
def alternatives(q):
    t=q["tickets"][0]; cap=t["combinations"]; unit=t["unit_cents"]
    fields=q["review_probabilities"]
    old=[sum(fields[str(l["race_number"])][p] for p in l["programs"])/100 for l in t["legs"]]
    masses=[]
    for l in t["legs"]:
        rank=sorted(fields[str(l["race_number"])].values(),reverse=True)
        masses.append(list(itertools.accumulate(v/100 for v in rank)))
        assert abs(masses[-1][-1]-1)<1e-6
    best={}; oldhit=math.prod(old)
    def visit(i,counts,covs,n):
        if i==len(masses):
            h=math.prod(covs)
            for floor in (.4,.5,.55,.6):
                if min(covs)>=floor-1e-9:
                    v=(h,min(covs),-n,counts,covs)
                    if floor not in best or v>best[floor]: best[floor]=v
            return
        for k,m in enumerate(masses[i],1):
            if k*n>cap:break
            if m>=.4-1e-9:visit(i+1,counts+[k],covs+[m],n*k)
    visit(0,[],[],1)
    return old,oldhit,best
for d in ["2026-11-29","2026-11-30"]:
    stage=get(f"pick-tickets/staging/{d}/revision-0001.json")
    cards=[]
    for row in stage["tracks"]:
        c=row["card"]
        if d=="2026-11-29":
            import re
            slug=re.sub(r"[^a-z0-9]+","-",c["track"].lower()).strip("-")
            c=get(f"racing-intelligence/product-tabs/pick-tickets/{d}/{slug}.json")
        cards.append(c)
    stats=collections.Counter()
    for c in cards:
        for q in c["sequences"]:
            if not q.get("review_probabilities") or not q.get("tickets"):continue
            old,hit,alt=alternatives(q);t=q["tickets"][0]
            stats["audited"]+=1
            if min(old)<.5 and max(old)-min(old)>.35:
                stats["vulnerable"]+=1
                for floor in (.5,.55,.6):
                    if floor in alt:
                        stats[f"floor_{floor}_feasible"]+=1
                        if alt[floor][0]>=.95*hit:stats[f"floor_{floor}_within_5pct"]+=1
            if d=="2026-11-29" and c["track"]=="Mountaineer" and q["start_race"]==1 and q["end_race"]==4:
                def fmt(v):
                    return {"hit_pct":round(v[0]*100,3),"weakest_pct":round(v[1]*100,3),"combinations":-v[2],"counts":v[3],"coverage_pct":[round(x*100,3) for x in v[4]],"cost":-v[2]*t["unit_cents"]/100}
                print("MNR_EXAMPLE",json.dumps({"current":{"hit_pct":round(hit*100,3),"counts":[len(l["programs"]) for l in t["legs"]],"coverage_pct":[round(x*100,3) for x in old],"cost":t["total_cents"]/100},"alternatives":{str(k):fmt(v) for k,v in alt.items()}}),flush=True)
    print("BALANCE_AUDIT",d,json.dumps(stats),flush=True)
