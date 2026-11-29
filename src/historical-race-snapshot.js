// An explicitly published revision can preserve original pre-post races by
// referencing the immutable prior certified dashboard and F4 pair. No model
// numbers are combined within an individual race. Fail closed on mismatch.
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
export async function readHistoricalRaceSnapshot(env,card){
 const p=card?.historical_race_snapshot;if(!p)return null;
 if(p.schema_version!==1||!Array.isArray(p.race_numbers)||!p.race_numbers.every(n=>Number.isInteger(n)&&card.races.some(r=>r.race_number===n))||new Set(p.race_numbers).size!==p.race_numbers.length)throw Error("Historical snapshot manifest");
 const slug=String(card.track_name).toLowerCase().replace(/[^a-z0-9]+/g,"-"),root="projections/qa/"+card.race_date+"/swd925/"+slug+"/original-";
 if(!p.dashboard_key.startsWith(root+"dashboard-")||!p.ordered_key.startsWith(root+"ordered-"))throw Error("Historical snapshot keys");
 const [a,b]=await Promise.all([env.CARDS_BUCKET.get(p.dashboard_key),env.CARDS_BUCKET.get(p.ordered_key)]);
 if(!a||!b)throw Error("Original forecast missing");
 const [ar,br]=await Promise.all([a.text(),b.text()]);
 if(await sha(ar)!==p.dashboard_sha256||await sha(br)!==p.ordered_sha256)throw Error("Original forecast hashes");
 const base=JSON.parse(ar),source=JSON.parse(br);
 if(base.race_date!==card.race_date||base.track_name!==card.track_name||base.projection_status!=="scratch_final"||source.f4_receipt_sha256!==base.model_receipts?.f4_sha256||Object.keys(p.original_model_receipts).some(k=>p.original_model_receipts[k]!==base.model_receipts[k]))throw Error("Original forecast lineage");
 if(!p.race_numbers.every(n=>base.races.some(r=>r.race_number===n)&&source.races.some(r=>r.race_number===n)))throw Error("Original forecast roster");
 return {base,source,numbers:new Set(p.race_numbers)};
}
