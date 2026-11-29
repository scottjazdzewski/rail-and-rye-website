// Official chart results only. Integer cents; no payout estimates.
const day="2026-11-29",fold=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
export function validateResults(feed,slate,at=Date.now()){
 if(feed?.schemaVersion!==1||feed.date!==slate.date||!Array.isArray(feed.races))throw Error("Invalid results manifest");
 const raceMap=new Map(slate.races.map(r=>[r.track+"-"+r.num,r])),out=new Map(),seen=new Set(),held=[];
 for(const race of feed.races){
  const key=race.track+"-"+race.race,r=raceMap.get(key);
  if(seen.has(key))throw Error("Duplicate results race "+key);seen.add(key);
  try{
   if(!r||race.status!=="official"||!Number.isSafeInteger(race.revision)||race.revision<1||!Number.isFinite(r.post)||r.post>at||!/^([a-f0-9]{64})$/i.test(race.sourceSha256||"")||!race.sourceRef)throw Error("Missing official source, race or revision");
   if(race.currency!==r.currency||!Array.isArray(race.runners)||!race.runners.length||!Number.isSafeInteger(race.distributedCents)||race.distributedCents<0)throw Error("Currency or purse ledger invalid");
   if(r.currency==="CAD"&&race.fxUsdPerCad!==.72)throw Error("Beta CAD conversion must match frozen provisional rate");
   const listed=new Map(r.horses.map(h=>[h.program,h])),found=new Set(),rows=[];
   for(const h of race.runners){
    const original=listed.get(h.program);
    if(!original||fold(h.name)!==fold(original.name)||found.has(h.program))throw Error("Runner identity mismatch");
    found.add(h.program);
    if(!["finished","dnf","dq","scratched"].includes(h.status)||!Number.isSafeInteger(h.earningsCents)||h.earningsCents<0||h.status==="scratched"&&h.earningsCents!==0)throw Error("Invalid individual earnings");
    if(h.status==="finished"&&(!Number.isInteger(h.finish)||h.finish<1||h.finish>r.horses.length))throw Error("Missing official finish");
    if(h.finish!=null&&(!Number.isInteger(h.finish)||h.finish<1||h.finish>r.horses.length))throw Error("Invalid official finish");
    rows.push([key+"-"+h.program,{status:h.status,finish:h.finish??null,earningsCents:h.earningsCents,usdCents:r.currency==="CAD"?Math.round(h.earningsCents*.72):h.earningsCents,revision:race.revision}]);
   }
   if(found.size!==listed.size||race.runners.reduce((sum,h)=>sum+h.earningsCents,0)!==race.distributedCents)throw Error("Incomplete field or purse distribution mismatch");
   if(!race.runners.some(h=>h.status==="finished"&&h.finish===1))throw Error("Missing official winner");
   for(const [id,h] of rows)out.set(id,h);
  }catch(e){held.push({race:key,reason:e.message});}
 }
 return {results:out,held,officialRaces:seen.size-held.length};
}
export async function loadFantasyResults(env,url,date=day,at=Date.now()){
 const read=async path=>{const res=await env.ASSETS.fetch(new Request(new URL(path,url)));if(!res.ok)throw Error("Results asset unavailable");return res.json();};
 const [slate,feed]=await Promise.all([read("/fantasy/slate-"+date+".json"),read("/fantasy/results-"+date+".json")]);
 return validateResults(feed,slate,at);
}
export function scoreRoster(roster,results){
 let earnedCents=0,scored=0,pending=0;
 const horses=roster.map(h=>{const result=results.get(h.id)||null;if(result){earnedCents+=result.usdCents;scored++;}else pending++;return {...h,result};});
 return {horses,earnedCents,scored,pending};
}
export function rankEntries(rows,results){
 const sorted=rows.map(e=>({...e,...scoreRoster(e.roster,results)})).sort((a,b)=>b.earnedCents-a.earnedCents||a.username.localeCompare(b.username));
 return sorted.map((e,i)=>({...e,rank:i&&sorted[i-1].earnedCents===e.earnedCents?sorted.findIndex(x=>x.earnedCents===e.earnedCents)+1:i+1}));
}
