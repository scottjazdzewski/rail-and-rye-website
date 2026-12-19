import {readNativeMinimumPickCards} from './native-minimum-pick.js';
import {approvedLowField,OWNER_LOW_CONFIDENCE_FALLBACK} from './pci-owner-low-fallback.js';
import {COMPETITIVE_MORNING_AUTHORITY,COMPETITIVE_MORNING_SCOPE,verifyCompetitiveMorningWitness,LATE_INITIAL_PICK_MODE,lateInitialBeforePost,ownerLateBelmontInitial} from './pick-competitive-morning.js';
import {PICK_QUALITY_POLICY,CORE_PASS_POLICY,isPickQualityPolicy,qualityPolicyForDate,requiresPickQuality,verifyQualityTrack,verifyFinalPickRelease,requiresFinalTicketReview} from './pick-quality-gate.js';
import {requiresFinishedDelivery} from "./production-delivery-policy.js";
import {assertCurrentProductParity} from "./production-parity.js";
import {verifyFinishedSequence,FINISHED_PICK_AUTHORITY} from "./finished-pick-delivery.js";
import {assertTicketFloor} from "./pick-ticket-hard-floor.js";
import {usesCSF} from "./pick-cross-sequence-fidelity.js";
import {approvedPickStage,mainPickStageKey,supplementalPickStagePrefix} from "./pick-stage-sources.js";
// Owner-approved dated staging; all content remains in private R2.
import {normalizePickTickets,requireCustomerPickPwin} from "./pick-tickets.js";
import {PICK_V34_ENGINE,constructProductionCard} from "./pick-tickets-v34.js";
import {approvedPrivateAdditions,validateLockedSelection} from "./pick-tickets-output-validation.js";
import {releaseAt3amEastern,pdfExpiryFromRaceDate,racePdfExpired} from "./publication-schedule.js";
import {publishGPTProductCatalogEntry} from "./gpt-product-catalog.js";
const prefix="pick-tickets/staging/", customerPrefix="racing-intelligence/product-tabs/pick-tickets/";
const check=(x,m)=>{if(!x)throw Error(m)};
const sha=async raw=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw)))].map(x=>x.toString(16).padStart(2,"0")).join("");
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const slug=x=>x.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// The official menu may have scored races with no supported Pick-N pool.
// Keep the complete runner inventory and require explicit source-bound evidence;
// this is not permission to omit an eligible sequence or manufacture one.
export function verifyStagedRaceInventory(row,races,coupledExtra,card){
 const missing=row.non_participating_races??[];
 check(Array.isArray(missing),"Invalid nonparticipating race audit");
 const seen=new Set();
 let excludedRunners=0;
 if(missing.length){
  const i=row.independent_source,r=row.receipt;
  const verifiedIndependent=i?.kind==="SOURCE_VERIFIED_FROZEN_TRI_F4_V1"&&hash(i.source_archive_sha256)&&hash(i.source_pdf_sha256)&&hash(i.pwin_sha256)&&hash(i.tri_sha256)&&hash(i.f4_sha256)&&i.source_pdf_sha256===r?.source_pdf_sha256&&i.pwin_sha256===r?.pwin_sha256&&i.tri_sha256===r?.tri_sha256&&i.f4_sha256===r?.f4_sha256&&card.source_input_sha256===r?.pwin_sha256&&r?.tri_status==="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME"&&r?.f4_status==="PASS"&&r?.f4_p1_equals_tri===true&&r?.scratch_state==="PRESCRATCH"&&r?.unresolved_fields===0;
  check((row.canonical_source||verifiedIndependent)&&row.runner_pwin&&hash(r?.source_pdf_sha256),"Nonparticipating race requires receipt-bound source and complete original receipt");
  for(const m of missing){
   const n=m?.race_number,rs=row.runner_pwin[String(n)];
   check(Number.isSafeInteger(n)&&n>0&&!races.has(n)&&!seen.has(n)&&m.reason==="NO_SUPPORTED_PICK_N_POOL"&&m.source_pdf_sha256===row.receipt.source_pdf_sha256&&Number.isSafeInteger(m.source_page)&&m.source_page>0&&typeof m.wager_text==="string"&&m.wager_text.length>0&&!/\bpick\s*(?:[3-6]|three|four|five|six)\b/i.test(m.wager_text),"Invalid nonparticipating race evidence");
   check(Array.isArray(rs)&&rs.length>0&&new Set(rs.map(e=>e[0])).size===rs.length&&rs.every(e=>Array.isArray(e)&&typeof e[0]==="string"&&e[0]&&typeof e[1]==="string"&&e[1]&&typeof e[2]==="number"&&Number.isFinite(e[2])&&e[2]>=0&&e[2]<=1&&typeof e[3]==="number"&&Math.abs(e[2]-e[3])<1e-12)&&Math.abs(rs.reduce((a,e)=>a+e[2],0)-1)<1e-10,"Nonparticipating runner audit invalid");
   seen.add(n);excludedRunners+=rs.length;
  }
 }
 check(races.size+seen.size===row.races&&[...races.values()].reduce((n,f)=>n+f.length,0)+coupledExtra+excludedRunners===row.runners,"Incomplete field inventory");
 check([...races.keys(),...seen].every(n=>card.post_times_by_race?.[n]),"Scheduled post times missing");
 if(row.canonical_source||row.independent_source){
  const keys=Object.keys(row.runner_pwin??{}),covered=new Set([...races.keys(),...seen].map(String));
  check(keys.length===covered.size&&keys.every(k=>covered.has(k)),"Canonical scored race partition mismatch");
 }
 return true;
}

export function validateStagedPickBatch(batch){
 check(batch?.schema_version===1&&batch.product_type==="pick_tickets_scheduled_stage"&&batch.prescratch===true&&Number.isSafeInteger(batch.revision)&&batch.revision>0&&hash(batch.source_archive_sha256),"Bad staging envelope");
 const date=batch.date,release=releaseAt3amEastern(date,0);
 check(release&&batch.release_at===release.replace(" ","T")+"Z","Stage release must be 3 AM Eastern");
 check(Array.isArray(batch.tracks)&&batch.tracks.length>0&&batch.tracks.length<=25,"Invalid stage inventory");
 const competitive=batch.finished_output_authority===COMPETITIVE_MORNING_AUTHORITY;
 const quality=isPickQualityPolicy(batch.finished_output_authority);
 const activePolicy=qualityPolicyForDate(date);
 const privateFinished=competitive||quality||batch.finished_output_authority===FINISHED_PICK_AUTHORITY;
 check(!requiresPickQuality(date)||competitive||quality&&batch.finished_output_authority===activePolicy,'Current quality authority required; old logic forbidden');
 check(batch.finished_output_authority===undefined||privateFinished,"Unknown finished output authority");
 check(!requiresFinishedDelivery(date)||privateFinished,"Future stages require privately prepared finished output");
 const seen=new Set();
 return batch.tracks.map(row=>{
  const p=row.proof,r=row.receipt,raw=row.card;
  check(raw.date===date&&!seen.has(raw.track)&&raw.status==="initial_current"&&raw.formula_version===((competitive||quality)?batch.finished_output_authority:PICK_V34_ENGINE),"Wrong or duplicate staged edition");seen.add(raw.track);
  check(p?.permanent_policy_id==="TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON"&&p.pre_score_v4_policy==="FROZEN_MODEL_FEATURE_MEANS_UNIVERSAL_V4"&&p.all_roles_complete===true&&p.exact_consumed_model_matrix_verified===true&&p.trainer_jockey_roles_proven===2*row.runners&&p.complete_active_runner_count===row.runners,"Incomplete trainer/jockey proof");
  if(row.canonical_source){
   const c=row.canonical_source;
   // Independent local scoring proof above establishes roster/role coverage only.
   // The actual probabilities and receipt identities are those of the previously
   // approved common upstream projection snapshot, not that independent run.
   check(c.kind==="APPROVED_PROJECTION_SNAPSHOT_V1"&&c.key==="projections/dashboard/"+date+"/"+slug(raw.track)+".json"&&hash(c.sha256)&&hash(c.tri_sha256)&&hash(c.f4_sha256)&&c.source_archive_sha256===batch.source_archive_sha256,"Invalid canonical upstream source");
   check(raw.model_receipts?.tri_sha256===c.tri_sha256&&raw.model_receipts?.f4_sha256===c.f4_sha256&&raw.source_input_sha256===c.sha256&&raw.source_receipt?.sha256===c.f4_sha256,"Canonical receipt identity mismatch");
   check(r?.tri_status==="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME"&&r.f4_status==="PASS"&&r.unresolved_fields===0&&r.scratch_state==="PRESCRATCH"&&r.f4_p1_equals_tri===true&&["tri_sha256","f4_sha256","pwin_sha256","source_pdf_sha256"].every(k=>hash(r[k])),"Independent local audit incomplete");
   check(row.runner_pwin&&Object.keys(row.runner_pwin).length===row.races&&Object.entries(row.runner_pwin).every(([n,f])=>/^[1-9]\d*$/.test(n)&&Array.isArray(f)&&f.length>0)&&Object.values(row.runner_pwin).reduce((n,f)=>n+f.length,0)===row.runners,"Canonical runner audit incomplete");
  }else{
  check(r?.tri_status==="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME"&&r.f4_status==="PASS"&&r.unresolved_fields===0&&r.scratch_state==="PRESCRATCH"&&r.f4_p1_equals_tri===true&&["tri_sha256","f4_sha256","pwin_sha256","source_pdf_sha256"].every(k=>hash(r[k])),"Scoring receipt missing or unresolved");
  check(raw.model_receipts?.tri_sha256===r.tri_sha256&&raw.model_receipts?.f4_sha256===r.f4_sha256&&raw.source_input_sha256===r.pwin_sha256&&raw.source_receipt?.sha256===r.f4_sha256,"Receipt identity mismatch");
  }
  const card=requireCustomerPickPwin(normalizePickTickets(raw));
  if(competitive)verifyCompetitiveMorningWitness(row,batch);
  else if(requiresFinalTicketReview(date))verifyFinalPickRelease(card.sequences,row.quality_audit,batch.finished_output_authority,date);
  else if(quality)verifyQualityTrack(card.sequences,row.quality_audit,batch.finished_output_authority,date);
  const races=new Map();
  const approved=approvedPrivateAdditions(row,batch.source_archive_sha256);
  const cardwide=!privateFinished&&usesCSF(date)?constructProductionCard(card.sequences,{date}):null;
  for(const [sequenceIndex,s] of card.sequences.entries()){
   check(s.tickets.length===1&&s.tickets[0].role==="BEST_POSSIBLE","Expected one complete ticket, including PASS");
   const legs=s.race_fields.map(f=>({race_number:f.race_number,entries:f.programs.map(program=>({program_number:program,pwin:s.review_probabilities[String(f.race_number)][program]/100}))}));
   for(const l of legs){const canonical=l.entries.map(e=>[e.program_number,e.pwin]).sort((a,b)=>a[0].localeCompare(b[0]));if(races.has(l.race_number))check(equal(races.get(l.race_number),canonical),"Repeated race has different PWIN");else races.set(l.race_number,canonical)}
   if(privateFinished){
    check(row.canonical_source&&approved.size===0,"Private finished stage requires approved canonical source");
    verifyFinishedSequence(s,s);assertTicketFloor(s);
   }else validateLockedSelection(legs,s,approved.get(sequenceIndex),date,cardwide?.[sequenceIndex]);
  }
  // Coupled wagering interests are one selectable program but may contain multiple scored runners.
  // Require the complete receipt-linked runner vector for any coupled race; verify exact summed mass.
  let coupledExtra=0;
  if(row.coupled_interests!==undefined){
   check(row.coupled_interests&&typeof row.coupled_interests==="object"&&!Array.isArray(row.coupled_interests),"Invalid coupled-interest evidence");
   for(const [race,groups] of Object.entries(row.coupled_interests)){
    const field=races.get(Number(race));
    check(field&&Array.isArray(groups)&&groups.length>0,"Coupled race missing");
    const fieldMap=new Map(field),used=new Set();
    for(const group of groups){
     check(typeof group.program==="string"&&fieldMap.has(group.program)&&Array.isArray(group.members)&&group.members.length>=2&&typeof group.source_evidence==="string"&&group.source_evidence.length>10,"Invalid coupled group");
     let mass=0;
     for(const member of group.members){
      check(typeof member.program==="string"&&new RegExp("^"+group.program+"[A-Z]?$").test(member.program)&&!used.has(member.program)&&typeof member.pwin==="number"&&Number.isFinite(member.pwin)&&member.pwin>=0&&member.pwin<=1,"Invalid coupled runner");
      check(member.program===group.program||!fieldMap.has(member.program),"Coupled runner listed separately");
      used.add(member.program);mass+=member.pwin;
     }
     check(group.members.some(m=>m.program===group.program)&&Math.abs(mass-fieldMap.get(group.program))<=1e-10,"Coupled PWIN sum mismatch");
     coupledExtra+=group.members.length-1;
    }
   }
  }
  if(row.independent_source){
   const i=row.independent_source,r=row.receipt;
   check(!row.canonical_source&&i.kind==="SOURCE_VERIFIED_FROZEN_TRI_F4_V1"&&i.source_archive_sha256===batch.source_archive_sha256&&i.source_pdf_sha256===r.source_pdf_sha256&&i.pwin_sha256===r.pwin_sha256&&i.tri_sha256===r.tri_sha256&&i.f4_sha256===r.f4_sha256,"Independent source receipt mismatch");
   check(row.runner_pwin&&Object.keys(row.runner_pwin).length===row.races&&Object.values(row.runner_pwin).reduce((n,f)=>n+f.length,0)===row.runners,"Independent source runner inventory");
   for(const [rp,rs] of Object.entries(row.runner_pwin)){
    check(Array.isArray(rs)&&rs.length&&new Set(rs.map(e=>e[0])).size===rs.length&&rs.every(e=>Array.isArray(e)&&typeof e[0]==="string"&&typeof e[1]==="string"&&e[1]&&Number.isFinite(e[2])&&e[2]>=0&&e[2]<=1&&Number.isFinite(e[3])&&Math.abs(e[2]-e[3])<1e-12)&&Math.abs(rs.reduce((n,e)=>n+e[2],0)-1)<1e-10,"Independent TRI/F4 vector mismatch");
    const field=races.get(Number(rp));if(!field)continue;
    const p=new Map(rs.map(e=>[e[0],e[2]]));
    for(const g of row.coupled_interests?.[rp]||[]){let mass=0;for(const m of g.members){check(p.has(m.program)&&Math.abs(p.get(m.program)-m.pwin)<1e-12,"Independent coupled proof mismatch");mass+=p.get(m.program);p.delete(m.program);}p.set(g.program,mass);}
    check(p.size===field.length&&field.every(([k,v])=>p.has(k)&&Math.abs(p.get(k)-v)<1e-12),"Independent ticket/runner PWIN mismatch");
   }
  }
  verifyStagedRaceInventory(row,races,coupledExtra,card);
  return card;
 });
}
function easternDates(now){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const day=Date.UTC(+parts.year,+parts.month-1,+parts.day);
 return [day-86400000,day,day+86400000].map(n=>new Date(n).toISOString().slice(0,10));
}
// Prepare tomorrow's catalog while its existing release_at gate hides it;
// also retry today's stage if a previous cron did not finish. Never overwrite
// a newer customer edition or an already-updated scratch field.
async function verifyCanonicalBatch(env,date,batch){
  if(batch.tracks.some(r=>r.canonical_source)){
   const mf=await env.CARDS_BUCKET.get("projections/qa/"+date+"/staged-release.json");
   check(mf,"Canonical stage manifest absent");
   const manifest=JSON.parse(await mf.text());
   check(manifest.status==="VERIFIED_STAGED"&&manifest.race_date===date&&manifest.release_at===batch.release_at&&manifest.source_sha256===batch.source_archive_sha256,"Canonical manifest mismatch");
   for(const row of batch.tracks){
    const c=row.canonical_source;if(!c)continue;
    const mt=manifest.tracks.find(t=>t.name===row.card.track);
    check(mt&&mt.dashboard_sha256===c.sha256&&mt.races===row.races&&mt.runners===row.runners,"Canonical manifest track mismatch");
    const obj=await env.CARDS_BUCKET.get(c.key);
    check(obj&&obj.customMetadata?.customer_publish_approved==="true"&&obj.customMetadata?.release_at===batch.release_at,"Canonical source not approved");
    const txt=await obj.text();check(await sha(txt)===c.sha256,"Canonical source hash mismatch");
    const projection=JSON.parse(txt);
    check(projection.race_date===date&&projection.track_name===row.card.track&&projection.projection_status==="prescratch"&&projection.model_receipts?.tri_sha256===c.tri_sha256&&projection.model_receipts?.f4_sha256===c.f4_sha256,"Canonical source identity mismatch");
    if(row.competitive_morning_witness?.confidence_fallback!==undefined){
     const w=row.competitive_morning_witness,held=manifest.pci_held_fields?.find(x=>x.track===row.card.track);
     check(w.confidence_fallback===OWNER_LOW_CONFIDENCE_FALLBACK&&equal(w.confidence_fallback_races,[3])&&approvedLowField(projection,c.sha256)&&held?.runners===7&&equal(held.races,[3]),"Exact owner Low fallback canonical authority");
     check(row.card.sequences.every(q=>q.tickets.every(t=>t.legs.every(l=>l.race_number!==3||l.programs.length>=2))),"No single in owner Low fallback field");
    }
    const fields=new Map();
    const omitted=new Map((row.non_participating_races??[]).map(m=>[m.race_number,m]));
    const normalizedWager=v=>String(v??"").replace(/^Wagers:\\s*/i,"").replace(/\\s+/g," ").trim().toLowerCase();
    for(const race of projection.races){
     const omission=omitted.get(race.race_number);
     if(omission)check(normalizedWager(race.timeform_wagers)===normalizedWager(omission.wager_text)&&! /\\bpick\\s*(?:[3-6]|three|four|five|six)\\b/i.test(race.timeform_wagers),"Canonical nonparticipating menu mismatch");
     const rp=String(race.race_number),rs=row.runner_pwin[rp],entries=race.entries;
     check(Array.isArray(rs)&&rs.length===entries.length,"Canonical runner count mismatch");
     const by=new Map(entries.map(e=>[String(e.program_number),e]));
     check(by.size===rs.length&&new Set(rs.map(e=>e[0])).size===rs.length,"Canonical duplicate runner");
     const p=new Map();
     for(const e of rs){const v=by.get(e[0]);check(v&&Math.abs(v.win_probability_exact-100*e[2])<1e-9&&Math.abs(v.f4_probabilities?.exact_p1-e[3])<1e-12&&Math.abs(e[2]-e[3])<1e-12,"Canonical exact PWIN/F4 mismatch");p.set(e[0],100*e[2]);}
     check(Math.abs([...p.values()].reduce((a,b)=>a+b,0)-100)<1e-5,"Canonical PWIN mass");
     for(const g of row.coupled_interests?.[rp]||[]){let mass=0;for(const member of g.members){check(p.has(member.program)&&Math.abs(p.get(member.program)-100*member.pwin)<1e-9,"Canonical coupling mismatch");mass+=p.get(member.program);p.delete(member.program);}p.set(g.program,mass);}
     fields.set(rp,p);
    }
    for(const q of row.card.sequences)for(const f of q.race_fields){const p=fields.get(String(f.race_number)),v=q.review_probabilities[String(f.race_number)];check(p&&p.size===f.programs.length&&f.programs.every(k=>p.has(k)&&Math.abs(p.get(k)-v[k])<1e-9),"Canonical ticket field mismatch");}
   }
  }
}
export async function prepareScheduledPickStages(env,now=Date.now()){
 if(!env?.CARDS_BUCKET||!env?.STORE_DB)return {prepared:0};
 let prepared=0;
 for(const date of easternDates(now)){
  if(racePdfExpired(pdfExpiryFromRaceDate(date),now))continue;
  const key=prefix+date+"/revision-0001.json",marker=prefix+date+"/prepared-0001.json";
  // A completed stage is immutable; compare its current metadata to the verified marker before loading its large body.
  const info=await env.CARDS_BUCKET.head(key);if(!info||info.customMetadata?.stage_only!=="true")continue;
  check(hash(info.customMetadata.sha256),"Private stage checksum missing");
  const done=await env.CARDS_BUCKET.get(marker);
  if(done){const d=JSON.parse(await done.text());if(info.version&&d.date===date&&d.sha256===info.customMetadata.sha256&&d.storage_version===info.version&&Array.isArray(d.tracks)&&d.tracks.length>0)continue;}
  const file=await env.CARDS_BUCKET.get(key);if(!file||file.customMetadata?.stage_only!=="true")continue;
  const raw=await file.text(),digest=await sha(raw);check(digest===file.customMetadata.sha256&&digest===info.customMetadata.sha256,"Private stage checksum mismatch or concurrent update");
  const batch=JSON.parse(raw);check(batch.date===date,"Staging date/key mismatch");
  const cards=validateStagedPickBatch(batch);
  // Owner-authorized initial edition: release the exact validated prescratch stage.
  // Scratch revisions are separately gated; this never overwrites an existing edition.
  // Before any write, independently verify the exact immutable approved
  // upstream snapshot and its staging manifest. No alternate score is accepted.
  await verifyCanonicalBatch(env,date,batch);
  const results=[];
  for(const card of cards){
   const target=customerPrefix+date+"/"+slug(card.track)+".json";
   const prior=await env.CARDS_BUCKET.get(target);
   let storedCard=card;
   if(prior){
    check(prior.customMetadata?.customer_publish_approved==="true","Existing nonapproved customer object; hold");
    storedCard=requireCustomerPickPwin(normalizePickTickets(JSON.parse(await prior.text())));
    check(storedCard.track===card.track&&storedCard.date===date&&storedCard.sequences.every(s=>s.review_probabilities),"Existing edition incomplete; hold");
   }else{
    // A late initial stage must never introduce a new prescratch edition after its first post.
    if(batch.initial_release_mode===LATE_INITIAL_PICK_MODE){
     check(lateInitialBeforePost(card.post_times_by_race,batch.release_at,Math.max(now,Date.now())),"Late initial customer release past safe post window");
     check(!(await env.CARDS_BUCKET.get("projections/qa/"+date+"/final-fields/"+slug(card.track)+".json")),"Late initial field changed");
    }
    await assertCurrentProductParity(env,date,"Pick Tickets",card,batch.tracks.find(r=>r.card.track===card.track)?.coupled_interests??{});
    const content=JSON.stringify(card);
    if(batch.initial_release_mode===LATE_INITIAL_PICK_MODE)check(lateInitialBeforePost(card.post_times_by_race,batch.release_at,Math.max(now,Date.now())),"Late initial customer write past safe post window");
    await env.CARDS_BUCKET.put(target,content,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"},customMetadata:{customer_publish_approved:"true",...(card.publication_mode==="owner-approved-gpt"?{publication_mode:card.publication_mode}:{}),revision:String(card.revision),source_sha256:card.source_input_sha256,content_sha256:await sha(content),staged_release_at:batch.release_at,initial_stage_sha256:digest}});
    const confirm=await env.CARDS_BUCKET.get(target);
    check(confirm&&await confirm.text()===content,"Stage write/readback conflict");
   }
   const listing=await publishGPTProductCatalogEntry(env,{category:"Pick Tickets",race_date:date,track:card.track,title:card.track+" — "+date+" Pick Tickets"});
   check(listing?.published,"Catalog staging failed");
   const expected=releaseAt3amEastern(date,now);
   if(expected)check(listing.release_at===expected,"Unexpected future release schedule");
   const catalog=await env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON p.id=s.product_id WHERE p.id=?").bind(listing.id).first();
   check(catalog?.status==="published"&&catalog.pdf_expires_at===pdfExpiryFromRaceDate(date)&&(!expected||catalog.release_at===expected),"Catalog schedule readback failed");
   results.push({track:card.track,product_id:listing.id,sequence_count:storedCard.sequences.length,release_at:listing.release_at});
  }
  const receipt={date,sha256:digest,storage_version:file.version??null,prepared_at:new Date(now).toISOString(),release_at:batch.release_at,tracks:results};
  await env.CARDS_BUCKET.put(marker,JSON.stringify(receipt),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});
  prepared+=results.length;
 }
 const extra=await prepareSupplementalPickStages(env,now);
 // Independent reference-only catalog; existing official publications are untouched.
 let refs=0;
 for(const date of easternDates(now)){
  if(racePdfExpired(pdfExpiryFromRaceDate(date),now))continue;
  try{
   for(const card of await readNativeMinimumPickCards(env,date,{now,beforeRelease:true})){
    const marker="pick-tickets/native-reference-catalog/"+date+"/"+slug(card.track)+".json";
    if(await env.CARDS_BUCKET.head(marker))continue;
    const listing=await publishGPTProductCatalogEntry(env,{category:"Pick Tickets",race_date:date,track:card.track,title:card.track+" — "+date+" Pick Ticket references (minimum unverified)"});
    check(listing?.published,"Reference catalog staging failed");
    const catalog=await env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON p.id=s.product_id WHERE p.id=?").bind(listing.id).first();
    check(catalog?.status==="published"&&catalog.pdf_expires_at===pdfExpiryFromRaceDate(date),"Reference catalog readback failed");
    await env.CARDS_BUCKET.put(marker,JSON.stringify({date,track:card.track,product_id:listing.id}),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});refs++;
   }
  }catch(e){console.warn("Reference Pick catalog held",date,String(e).slice(0,120));}
 }
 return {prepared:prepared+extra.prepared+refs};
}

export async function prepareSupplementalPickStages(env,now=Date.now()){
 if(!env?.CARDS_BUCKET||!env?.STORE_DB)return {prepared:0};
 const date=easternDates(now)[1],b=env.CARDS_BUCKET;
 const main=await approvedPickStage(b,mainPickStageKey(date),date);
 if(!main||Date.parse(main.batch.release_at)>now)return {prepared:0};
 const prefix=supplementalPickStagePrefix(date),list=await b.list({prefix,limit:25});
 check(!list.truncated,"Incomplete supplemental Pick stage inventory");
 let prepared=0;
 for(const item of list.objects||[]){
  if(!item.key.startsWith(prefix)||!item.key.endsWith(".json"))continue;
  const extra=await approvedPickStage(b,item.key,date,{supplement:true});
  check(extra&&extra.batch.release_at===main.batch.release_at,"Supplemental stage rollover mismatch");
  const row=extra.batch.tracks[0];
  const recovery=date==="2026-12-05"&&extra.batch.finished_output_authority===FINISHED_PICK_AUTHORITY&&row.canonical_source&&!row.independent_source&&["Charles Town","Gulfstream Park","Los Alamitos Race Course"].includes(row.card.track);
  const lowFallback=["Delta Downs","Gulfstream Park"].includes(row.card.track)&&row.competitive_morning_witness?.confidence_fallback===OWNER_LOW_CONFIDENCE_FALLBACK&&equal(row.competitive_morning_witness?.confidence_fallback_races,[3]);
  const belmontOverride=date==="2026-12-18"&&row.card.track==="Belmont Park"&&row.canonical_source?.sha256==="f853e2d60fc821fcb1abf25869e6a8cb8efbb171950121551e65730abab71e79"&&extra.file.customMetadata?.late_initial_manifest_sha256==="79f3610e0860ff717f1c829634936be37f8bef10b5ea6047bac1c4972d3391be";
  const priorApproved=date==="2026-12-18"&&(row.card.track==="Oaklawn Park"||lowFallback)&&extra.file.customMetadata?.late_initial_manifest_sha256==="7fa73eb74d86cb8ef78eb1354274b3e1be547ecde64ec64e736ba6eb2ba1e9c1";
  const verifiedMorning=(priorApproved||belmontOverride)&&extra.batch.finished_output_authority===COMPETITIVE_MORNING_AUTHORITY&&extra.batch.initial_release_mode===LATE_INITIAL_PICK_MODE&&row.canonical_source&&!row.independent_source;
  check(!main.batch.tracks.some(r=>r.card.track===row.card.track)&&(verifiedMorning||recovery||row.independent_source&&!row.canonical_source),"Duplicate or nonindependent late track");
  if(verifiedMorning){
   const mf=await b.get("projections/qa/"+date+"/staged-release.json");
   const liveManifestHash=mf&&await sha(await mf.text());
   check(mf&&mf.customMetadata?.customer_publish_approved==="true"&&(liveManifestHash===extra.file.customMetadata.late_initial_manifest_sha256||(priorApproved&&liveManifestHash==="79f3610e0860ff717f1c829634936be37f8bef10b5ea6047bac1c4972d3391be")),"Exact supplemental canonical authority");
   await verifyCanonicalBatch(env,date,extra.batch);
  }
  if(recovery){
   const c=row.canonical_source,root="projections/qa/"+date+"/";
   const [po,mo,co]=await Promise.all([b.get(root+"supplemental-release/"+slug(row.card.track)+".json"),b.get(root+"staged-release.json"),b.get(c.key)]);
   check(po&&mo&&co&&po.customMetadata?.customer_publish_approved==="true"&&co.customMetadata?.customer_publish_approved==="true","Supplement approved source missing");
   const proof=JSON.parse(await po.text()),mr=await mo.text(),raw=await co.text();
   check(await sha(mr)==="211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf"&&proof.original_manifest_sha256===await sha(mr)&&proof.status==="VERIFIED_SUPPLEMENT"&&proof.race_date===date&&proof.source_sha256===extra.batch.source_archive_sha256&&proof.release_at===extra.batch.release_at&&proof.track?.name===row.card.track&&proof.track.dashboard_sha256===c.sha256&&proof.track.races===row.races&&proof.track.runners===row.runners&&await sha(raw)===c.sha256,"Supplement canonical identity");
   const card=JSON.parse(raw);check(card.track_name===row.card.track&&card.race_date===date&&card.projection_status==="prescratch"&&card.model_receipts?.tri_sha256===c.tri_sha256&&card.model_receipts?.f4_sha256===c.f4_sha256,"Supplement source receipts");
   for(const r of card.races){const v=row.runner_pwin[String(r.race_number)];check(Array.isArray(v)&&v.length===r.entries.length&&r.entries.every(e=>v.some(x=>x[0]===e.program_number&&x[1]===e.horse_name&&Math.abs(x[2]*100-e.win_probability_exact)<1e-9&&Math.abs(x[3]-e.f4_probabilities.exact_p1)<1e-12)),"Supplement exact field");}
   for(const seq of row.card.sequences)for(const field of seq.race_fields){const r=card.races.find(r=>r.race_number===field.race_number);check(r&&field.programs.length===r.entries.length&&r.entries.every(e=>field.programs.includes(e.program_number)&&Math.abs(seq.review_probabilities[String(r.race_number)][e.program_number]-e.win_probability_exact)<1e-9),"Supplement sequence parity");}
  }
  const marker="pick-tickets/staging/"+date+"/supplement-prepared/"+slug(row.card.track)+".json";
  const done=await b.get(marker);if(done&&JSON.parse(await done.text()).sha256===extra.sha)continue;
  const [card]=validateStagedPickBatch(extra.batch),content=JSON.stringify(card),target=customerPrefix+date+"/"+slug(card.track)+".json";
  let current=await b.get(target);
  if(!current){
   if(verifiedMorning){
    check((lateInitialBeforePost(card.post_times_by_race,extra.batch.release_at,Math.max(now,Date.now()))||(belmontOverride&&ownerLateBelmontInitial(date,row.canonical_source.sha256,extra.batch.release_at,Math.max(now,Date.now())))),"Late supplemental post window");
    check(!(await b.get("projections/qa/"+date+"/final-fields/"+slug(card.track)+".json")),"Late supplemental field changed");
   }
   await assertCurrentProductParity(env,date,"Pick Tickets",card,row.coupled_interests??{});
   if(verifiedMorning)check((lateInitialBeforePost(card.post_times_by_race,extra.batch.release_at,Math.max(now,Date.now()))||(belmontOverride&&ownerLateBelmontInitial(date,row.canonical_source.sha256,extra.batch.release_at,Math.max(now,Date.now())))),"Late supplemental post window");
   await b.put(target,content,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"},customMetadata:{customer_publish_approved:"true",...(card.publication_mode?{publication_mode:card.publication_mode}:{}),revision:String(card.revision),source_sha256:card.source_input_sha256,content_sha256:await sha(content),staged_release_at:extra.batch.release_at,initial_stage_sha256:extra.sha,published_at:new Date(now).toISOString()}});
   current=await b.get(target);
  }
  check(current?.customMetadata?.customer_publish_approved==="true","Late-track customer object not approved");
  const raw=await current.text(),stored=requireCustomerPickPwin(normalizePickTickets(JSON.parse(raw)));
  check(await sha(raw)===current.customMetadata.content_sha256&&stored.date===date&&stored.track===card.track,"Late-track readback mismatch");
  if(stored.status==="initial_current")check(raw===content&&current.customMetadata.initial_stage_sha256===extra.sha,"Late-track initial binding mismatch");
  const listing=await publishGPTProductCatalogEntry(env,{category:"Pick Tickets",race_date:date,track:card.track,title:card.track+" — "+date+" Pick Tickets"});
  check(listing?.published,"Late-track catalog write failed");
  const catalog=await env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON p.id=s.product_id WHERE p.id=?").bind(listing.id).first();
  check(catalog?.status==="published"&&catalog.pdf_expires_at===pdfExpiryFromRaceDate(date),"Late-track catalog readback failed");
  await b.put(marker,JSON.stringify({date,track:card.track,sha256:extra.sha,product_id:listing.id,prepared_at:new Date(now).toISOString(),sequence_count:stored.sequences.length}),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});
  prepared++;
 }
 return {prepared};
}

