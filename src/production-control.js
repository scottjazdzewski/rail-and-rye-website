import {loadCanonical,auditPick,auditMorningResearch,trackKey,sha256,PARITY_POLICY} from "./production-parity.js";
import {readProductTabEdition} from "./product-tab-content.js";
import {readLongshotRadarEdition} from "./longshot-radar.js";
import {readTargetListEdition} from "./target-list.js";
import {approvedPickStage,mainPickStageKey,supplementalPickStageKey} from "./pick-stage-sources.js";
import {releaseAt3amEastern,pdfExpiryFromRaceDate} from "./publication-schedule.js";
import {frozenBetaSlate,fantasyPreviewResponse} from "./fantasy-beta-slate.js";
import {formatPrice,formatCatalog} from "./fantasy-formats.js";
import {pulseReleaseEnabled} from "./race-day-pulse.js";
const categories=["Race Cards","Pick Tickets","Longshot Radar","Target List"];
const okDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d??"")&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
function racingDate(now){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
 return new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day)-(+parts.hour<3?86400000:0)).toISOString().slice(0,10);
}
const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const time=v=>Date.parse(String(v??"").replace(" ","T")+(/Z$/.test(String(v??""))?"":"Z"));
const compactIssues=issues=>issues.slice(0,40);
const row=(name,status,detail,issues=[])=>({name,status,detail,issue_count:issues.length,issues:compactIssues(issues)});
const fault=(scope,reason)=>({scope,reason});
async function readJson(bucket,key){
 const o=await bucket.get(key);if(!o)return null;const raw=await o.text();
 return {data:JSON.parse(raw),metadata:o.customMetadata??{},sha256:await sha256(raw)};
}
export async function productionStatus(env,url,now=Date.now()){
 const active=racingDate(now),date=url.searchParams.get("date")||active;
 if(!okDate(date)||date<shift(active,-1)||date>shift(active,1))throw Error("Choose yesterday, today or tomorrow's racing date");
 const b=env.CARDS_BUCKET;if(!b||!env.STORE_DB)throw Error("Production storage unavailable");
 const due=Date.parse(releaseAt3amEastern(date,0).replace(" ","T")+"Z"),isDue=now>=due&&now<time(pdfExpiryFromRaceDate(date));
 const idx=await loadCanonical(env,date);
 const manifest=await readJson(b,"projections/qa/"+date+"/staged-release.json");
 const sourceIssues=[];
 if(!manifest)sourceIssues.push(fault(date,"Canonical initial manifest absent"));
 else{
  const m=manifest.data;
  if(m.race_date!==date||m.status!=="VERIFIED_STAGED"||manifest.metadata.customer_publish_approved!=="true"||!Array.isArray(m.tracks))sourceIssues.push(fault(date,"Manifest identity/approval not verified"));
  for(const t of m.tracks??[]){
   const card=idx.tracks.get(t.slug),object=idx.objects.get(t.slug);
   if(!card||!object)sourceIssues.push(fault(t.slug,"Manifest track missing"));
   else if(card.projection_status==="prescratch"&&object.sha256!==t.dashboard_sha256)sourceIssues.push(fault(t.slug,"Initial source checksum differs"));
   else if(card.projection_status==="scratch_final"){
    const proof=await readJson(b,"projections/qa/"+date+"/final-fields/"+t.slug+".json");
    if(!proof||proof.metadata.customer_publish_approved!=="true"||proof.data.status!=="VERIFIED_FINAL_FIELD"||proof.data.dashboard_sha256!==object.sha256||proof.data.unresolved_fields!==0)sourceIssues.push(fault(t.slug,"Current scratch revision proof missing or differs"));
   }
  }
 }
 // Additional current scratch-final tracks are separately certified, not part of the original manifest.
 for(const [t,c] of idx.tracks){
  if(manifest?.data.tracks?.some(v=>v.slug===t))continue;
  const object=idx.objects.get(t);
  const proof=await readJson(b,"projections/qa/"+date+"/final-fields/"+t+".json").catch(()=>null);
  const intake=await readJson(b,"production/supplements/"+date+"/"+t+"/catalog-intake.json").catch(()=>null);
  if(c.projection_status==="scratch_final"&&intake?.metadata.customer_publish_approved==="true"&&intake.metadata.sha256===intake.sha256&&intake.data.status==="VERIFIED_SUPPLEMENT_STORAGE"&&intake.data.dashboard_sha256===object?.sha256&&proof?.metadata.customer_publish_approved==="true"&&proof.data.dashboard_sha256===object.sha256&&proof.data.unresolved_fields===0)continue;
  const supplement=await readJson(b,"projections/qa/"+date+"/supplemental-release/"+t+".json").catch(()=>null);
  if(c.projection_status==="prescratch"&&supplement?.metadata.customer_publish_approved==="true"&&supplement.data.original_manifest_sha256===manifest?.sha256&&supplement.data.track?.dashboard_sha256===object?.sha256)continue;
  sourceIssues.push(fault(t,"Supplemental source authority missing or differs"));
 }
 const sql="SELECT p.id,p.title,p.category,p.track,p.race_date,p.pdf_key,p.pdf_expires_at,p.status,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.race_date=? AND p.status='published' AND NOT EXISTS (SELECT 1 FROM bundle_only_assets a WHERE a.product_id=p.id) LIMIT 150";
 const catalog=(await env.STORE_DB.prepare(sql).bind(date).all()).results??[];
 const entries=catalog.filter(p=>categories.includes(p.category)&&p.pdf_key!=="__rr_bundle__"&&Number.isFinite(time(p.pdf_expires_at))&&time(p.pdf_expires_at)>now);
 const live=entries.filter(p=>!p.release_at||time(p.release_at)<=now);
 const expected=idx.tracks.size;
 const checks=[row("Source manifest identity",sourceIssues.length?"hold":"verified",manifest?((manifest.data.tracks??[]).length+" initial tracks; "+Math.max(0,idx.tracks.size-(manifest.data.tracks??[]).length)+" supplemental tracks; "+manifest.sha256.slice(0,12)):"Not staged",sourceIssues),row("TRI / F4 internal consistency",idx.issues.length?"hold":"verified",idx.races.size+" races · "+idx.runners.size+" runners · current field mass and display checks",idx.issues)];
 // Byte identity and internal PWIN/F4 mass are not independent source or
 // calculation certification. Until complete evidence is integrated, expose
 // these gates as unresolved rather than infer PASS from shared outputs.
 checks.splice(0,0,row("Independent source fidelity","awaiting","Original PDF facts, official exclusions and model-relevant inputs require separate source audit; manifest identity alone is insufficient"));
 // The historical issue is an input-lineage failure, not evidence of a
 // same-input model defect. Preserve HOLD until source/calculation proof exists.
 let reproducibility=row("Calculation reproducibility","awaiting","Frozen runtime, actual consumed feature matrices and identical-input replay proof not yet established");
 if(date==="2026-12-02"){
  const hash="0904a32910bfe7c26dde23676c7dee48f133fdbc9e3ae446264f29c01f5ae819";
  const evidence=await readJson(b,"production/audit/"+date+"/calculation-input-lineage-"+hash+".json").catch(()=>null);
  if(evidence?.sha256===hash&&evidence.metadata.sha256===hash&&evidence.data.status==="INPUT_LINEAGE_AUDITED_NOT_CALCULATION_CERTIFIED"&&evidence.data.race_date===date&&evidence.data.comparisons?.length===8){
   const different=evidence.data.comparisons.filter(t=>t.same_input_bytes===false),same=evidence.data.comparisons.filter(t=>t.same_input_bytes===true&&t.fresh_pwin_sha256===t.radar_pwin_sha256);
   reproducibility=row("Calculation reproducibility","hold",different.length+" tracks used different prepared scoring PDFs; "+same.length+" identical-input tracks reproduced PWIN hashes. Source-preparation safeguards added; original consumed matrices not recovered.",different.map(t=>fault(t.track,"Prepared input differs; exact historical score replay not established")));
  }else reproducibility=row("Calculation reproducibility","hold","Historical source-preparation divergence requires retained evidence",[fault(date,"Calculation lineage receipt unavailable or not verified")]);
 }
 // A completed pre-off correction supersedes the historical divergence, only
 // when its immutable receipt binds the current approved canonical manifest.
 if(date==="2026-12-02"){
  const correction=await readJson(b,"production/corrections/"+date+"/source-preparation-0002/release-receipt.json").catch(()=>null);
  const p=correction?.data,mt=manifest?.data?.tracks??[];
  if(correction?.sha256==="cf61b9296e0dfd07f624bc0e0a5f1d86cc90b883e205e8bfec59be9581f66c62"&&correction.metadata.sha256===correction.sha256&&correction.metadata.customer_publish_approved==="true"&&p.status==="VERIFIED_CORRECTION_PUBLISHED"&&p.date===date&&p.customer_reader_validation==="PASS"&&p.catalog_verified===true&&p.new_manifest_sha256===manifest?.sha256&&p.tracks?.length===5&&new Set(p.tracks.map(t=>t.track)).size===5&&p.tracks.reduce((n,t)=>n+t.races.length,0)===11&&p.tracks.reduce((n,t)=>n+t.runners,0)===378&&p.tracks.every(t=>mt.some(m=>m.slug===t.track&&m.dashboard_sha256===t.dashboard_sha256&&m.ordered_sha256===t.ordered_sha256))&&!sourceIssues.length&&!idx.issues.length){
   reproducibility=row("Calculation reproducibility","verified","Corrected prescratch edition published: 5 tracks, 378 runners replayed; 11 affected races replaced. Historical original matrix unavailable; new edition independently reproduced.");
  }
 }
 checks.splice(2,0,reproducibility);
 const pickStage=await approvedPickStage(b,mainPickStageKey(date),date).catch(()=>null);
 const checkProduct=async(cat,fn)=>{
  const candidates=entries.filter(p=>p.category===cat),released=live.filter(p=>p.category===cat);
  try{
   const result=await fn(isDue?released:candidates);
   const issues=result.issues??[];
   checks.push(row(cat,issues.length?"hold":result.count===0?"awaiting":isDue?"verified":"staged",result.detail,issues));
  }catch(e){checks.push(row(cat,"hold","Reader or validation failed",[fault(cat,String(e?.message??e).slice(0,200))]));}
 };
 await checkProduct("Race Cards",async products=>{
  const names=new Set(products.map(p=>trackKey(p.track)).filter(Boolean));
  const missing=[...idx.tracks.keys()].filter(t=>!names.has(t));
  const edition=isDue?await readProductTabEdition(env,"Race Cards",date,products):null;
  const available=isDue?new Set((edition?.cards??[]).map(c=>trackKey(c.card?.track_name))):names;
  const issues=[...idx.issues,...sourceIssues,...missing.map(t=>fault(t,"Catalog listing missing")),...[...idx.tracks.keys()].filter(t=>!available.has(t)).map(t=>fault(t,"Customer reader unavailable"))];
  return {count:available.size,detail:available.size+"/"+expected+" tracks "+(isDue?"reader-verified":"catalog-staged"),issues};
 });
 await checkProduct("Pick Tickets",async products=>{
  const edition=await readProductTabEdition(env,"Pick Tickets",date,products);
  const cards=edition?.cards??[],issues=[],seen=new Set();let sequences=0;
  for(const c of cards){
   const t=trackKey(c.track);seen.add(t);sequences+=c.sequences.length;
   let proof=pickStage?.batch.tracks.find(r=>trackKey(r.card?.track)===t);
   if(!proof)proof=(await approvedPickStage(b,supplementalPickStageKey(date,c.track),date,{supplement:true}).catch(()=>null))?.batch.tracks[0];
   const a=auditPick(idx,c,proof?.coupled_interests??{});issues.push(...a.issues);
   if(!proof){
    const supplemental=await readJson(b,"production/supplements/"+date+"/"+t+"/pick-menu.json").catch(()=>null);
    const m=supplemental?.data;
    const pick=await readJson(b,"racing-intelligence/product-tabs/pick-tickets/"+date+"/"+t+".json").catch(()=>null);
    const menu=c.sequences.map(q=>[q.tickets[0].unit_cents,q.start_race,q.end_race-q.start_race+1,q.name]).map(([unit,start,length,name])=>JSON.stringify([length,start,unit,name])).sort();
    const verified=supplemental?.metadata.customer_publish_approved==="true"&&supplemental.metadata.sha256===supplemental.sha256&&m.status==="VERIFIED_FINAL_SOURCE_MENU"&&m.date===date&&m.track===c.track&&m.dashboard_sha256===idx.objects.get(t)?.sha256&&m.customer_sha256===pick?.sha256&&m.sequence_count===c.sequences.length&&JSON.stringify(menu)===JSON.stringify(m.menu.map(v=>JSON.stringify(v)).sort());
    if(!verified)issues.push(fault(t,"Initial or supplemental wagering-menu receipt unavailable"));
   }
   if(proof&&c.menu_missing_upcoming?.length)issues.push(fault(t,"Upcoming supported sequences missing"));
  }
  for(const t of idx.tracks.keys())if(!seen.has(t))issues.push(fault(t,"Customer Pick reader missing"));
  return {count:cards.length,detail:cards.length+"/"+expected+" tracks · "+sequences+" readable sequences",issues};
 });
 await checkProduct("Longshot Radar",async products=>{
  const edition=await readLongshotRadarEdition(env,date);
  if(!edition)return {count:0,detail:"No approved edition; zero selections not certified",issues:[]};
  const a=auditMorningResearch(idx,edition,'Longshot Radar');
  if(!products.length&&edition.candidates.length)a.issues.push(fault("Longshot Radar","Catalog listing missing"));
  return {count:edition.candidates.length,detail:edition.candidates.length+" morning selections · "+a.deferred+" on revised fields (as issued; current parity not applicable)",issues:a.issues};
 });
 await checkProduct("Target List",async products=>{
  const edition=await readTargetListEdition(env,date);
  if(!edition)return {count:0,detail:"No approved edition; zero selections not certified",issues:[]};
  const a=auditMorningResearch(idx,edition,'Target List');
  if(!products.length&&edition.targets.length)a.issues.push(fault("Target List","Catalog listing missing"));
  return {count:edition.targets.length,detail:edition.targets.length+" morning selections · "+a.deferred+" on revised fields (as issued; current parity not applicable)",issues:a.issues};
 });
 // Historical Pulse items are deliberately historical, not current probabilities.
 // Read the archive only: the live Pulse endpoint can write it, which an audit must not do.
 try{
  const archive=await readJson(b,"race-day-pulse/public/"+date+(date>="2026-11-28"?"-ssre141":"")+".json");
  checks.push(row("Race Day Pulse",!pulseReleaseEnabled(env,now)?"disabled":"monitoring",archive&&archive.metadata.public_safe_derived==="true"?(archive.data.items??[]).length+" archived public insights; current insight parity not audited":"No archived insight; empty is not automatically a failure"));
 }catch{checks.push(row("Race Day Pulse","hold","Archive unreadable"));}
 try{
  const response=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+date+".json",url)));
  if(!response.ok)throw Error("Dated slate missing");
  const data=await response.json();if(data.date!==date)throw Error("Wrong dated fantasy source");
  const preview=await fantasyPreviewResponse(env,url,date);if(!preview.ok)throw Error("Official scratch overlay unavailable");
  const live=await preview.json();if(!live.complete)throw Error(live.status||"Customer DFS slate held");
  const formats=formatCatalog(env),details=[];let scratched=0,held=0,pending=0;
  for(const f of formats){
   const base=formatPrice(data,f),current=formatPrice(live,f);
   const ledger=p=>JSON.stringify([...p.horses.values()].map(h=>[h.id,h.name,h.post,h.salary]));
   if(ledger(base)!==ledger(current))throw Error("Frozen "+f.name+" salary ledger changed");
   details.push(f.name+" "+(await sha256(ledger(current))).slice(0,12));
   if(f.id==="master"){scratched=[...current.horses.values()].filter(h=>h.scratched).length;held=[...current.horses.values()].filter(h=>h.held&&!h.scratched).length;}
  }
  for(const [key,u] of Object.entries(live.manualRaceChanges||{}))if(u.scratches?.length&&!live.raceMetadata?.[key]?.current)pending+=u.scratches.length;
  checks.push(row("DFS pricing","verified",data.races.length+" races · "+frozenBetaSlate(data).horses.size+" listed runners · frozen salary fingerprints "+details.join(" / ")));
  checks.push(row("DFS scratches","verified",scratched+" scratched · "+held+" held · "+pending+" notice(s) awaiting TRI field confirmation · scratch-only revision "+live.scratchRevision+(live.scratchUpdatedAt?" · "+live.scratchUpdatedAt:" · no separate notice yet")+" · salaries unchanged"));
 }catch(e){checks.push(row("DFS pricing & scratches","hold",String(e.message??e).slice(0,140),[fault("DFS","Customer slate or scratch readback not verified")]));}
 // Owner-only status, derived from durable current release receipts. No polling.
 const scratchTracks=[...idx.tracks].filter(([,c])=>c.projection_status==="scratch_final");
 const releaseStates=await Promise.all(scratchTracks.map(async([t,c])=>{
  const root="production/scratch-release/"+date+"/"+t+"/",r=await readJson(b,root+"latest.json").catch(()=>null);
  if(!r)return {track:t,state:"legacy",detail:"Separate certified field receipt; unified delivery marker not available"};
  const v=r.data,ck="projections/dashboard/"+date+"/"+t+".json";
  if(r.metadata.customer_publish_approved!=="true"||r.metadata.content_sha256!==r.sha256||v.status!=="VERIFIED_SCRATCH_RELEASE"||v.date!==date||v.slug!==t||v.objects?.[ck]!==idx.objects.get(t)?.sha256)return {track:t,state:"hold",detail:"Latest unified release differs from current canonical card"};
  const delivery=await readJson(b,root+"delivery-receipts/"+v.packet_sha256+".json").catch(()=>null),d=delivery?.data;
  const verified=delivery?.metadata.customer_publish_approved==="true"&&delivery.metadata.sha256===delivery.sha256&&d.status==="VERIFIED_CUSTOMER_DELIVERY"&&d.date===date&&d.slug===t&&d.packet_sha256===v.packet_sha256&&d.release_receipt_sha256===r.sha256;
  return {track:t,state:verified?"verified":"storage",detail:v.scratches+" withdrawals · "+v.runners+" active · published "+v.published_at};
 }));
 const failed=releaseStates.filter(v=>v.state==="hold").map(v=>fault(v.track,v.detail));
 checks.push(row("Unified scratch releases",failed.length?"hold":releaseStates.length?"monitoring":"awaiting",releaseStates.length?releaseStates.map(v=>v.track+": "+v.state+" ("+v.detail+")").join(" | "):"No scratch-final edition yet",failed));
 const bundles=catalog.filter(p=>p.pdf_key==="__rr_bundle__"&&time(p.pdf_expires_at)>now&&(!isDue||!p.release_at||time(p.release_at)<=now));
 checks.push(row("Daily bundles",bundles.length?"registered":"awaiting",bundles.length+" catalog bundles; entitlement coverage not yet audited"));
 const issueCount=checks.reduce((n,c)=>n+c.issue_count,0);
 return {date,active_date:active,choices:[shift(active,-1),active,shift(active,1)],checked_at:new Date(now).toISOString(),release_at:new Date(due).toISOString(),release_due:isDue,policy:PARITY_POLICY,tracks:expected,races:idx.races.size,runners:idx.runners.size,issue_count:issueCount,checks,complete:false,scope:"Read-only parity and delivery snapshot; independent source/calculation certification and settlement not established"};
}
export async function handleProductionStatus(request,env){
 const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"};
 if(request.method!=="GET")return new Response(JSON.stringify({error:"Method not allowed"}),{status:405,headers});
 try{return new Response(JSON.stringify(await productionStatus(env,new URL(request.url))),{headers});}
 catch(e){return new Response(JSON.stringify({error:"Production audit unavailable: "+String(e.message??e).slice(0,200)}),{status:503,headers});}
}
