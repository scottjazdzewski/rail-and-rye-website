import {COMPETITIVE_REVISION_AUTHORITY,COMPETITIVE_SCOPE,verifyCompetitiveDelivery} from './pick-competitive-revision.js';
import {CHALLENGE_AUTHORITY,OPEN_CHALLENGE_POLICY,DISPLAY_CHALLENGE_POLICY,verifyDisplayDelivery,verifyChallengeRevision} from './pick-construction-challenge.js';
import {FAMILY_POLICY,FAMILY_REVISION_AUTHORITY,FAMILY_SCOPE,verifyFamilyReview} from './pick-family-review.js';
import {CT_AUTH,CT_POLICY,CT_SCOPE,CT_PIN,verifyCT} from './pick-ct-core-review-1209.js';
import {PICK_QUALITY_POLICY,CORE_PASS_POLICY,WHOLE_SEQUENCE_REVISION_POLICY,verifyWholeSequenceRevision} from './pick-quality-gate.js';
import {verifyFinishedSequence} from "./finished-pick-delivery.js";
import {BALANCE_1209_AUTHORITY,BALANCE_1209_POLICY,BALANCE_1209_PACKET,balance1209Tracks,verifyBalance1209} from './pick-balance-review-1209.js';
import {constructProductionCard} from "./pick-tickets-v34.js";
// Construction-only revisions: owner-authorized CSF 1.1 and 1.2, with issued history retained.
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,"0")).join("");
const need=(x,m)=>{if(!x)throw Error("CSF revision: "+m)};
const slug=x=>x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const CSF_REVISION_AUTHORITY="CSF-1.2-owner-2026-12-02";
export const CSF_LEGACY_AUTHORITY="CSF-1.1-owner-2026-12-02";
export const CSF_PRIVATE_OUTPUT_AUTHORITY="CSF-1.4-owner-2026-12-03";
export const RR_PICK_POLICY="RR-PICK-1.0-2026-12-05";
export const RR_PICK_MIGRATION_AUTHORITY="RR-PICK-1.0-full-slate-owner-2026-12-05";
export const QUALITY_MIGRATION_AUTHORITY="RR-PICK-1.1-full-slate-owner-2026-12-05";
export const CORE_PASS_MIGRATION_AUTHORITY="RR-PICK-1.1-core-pass-full-slate-owner-2026-12-06";
export const REVIEW_1206_AUTHORITY='RR-PICK-1.1-owner-ticket-review-2026-12-06';
export const WHOLE_1209_AUTHORITY='RR-PICK-whole-sequence-full-slate-owner-2026-12-09';
export const isCsfRevisionAuthority=v=>v===COMPETITIVE_REVISION_AUTHORITY||v===CHALLENGE_AUTHORITY||v===FAMILY_REVISION_AUTHORITY||v===CT_AUTH||v===BALANCE_1209_AUTHORITY||v===WHOLE_1209_AUTHORITY||v===REVIEW_1206_AUTHORITY||v===CORE_PASS_MIGRATION_AUTHORITY||v===QUALITY_MIGRATION_AUTHORITY||v===RR_PICK_MIGRATION_AUTHORITY||v===CSF_REVISION_AUTHORITY||v===CSF_LEGACY_AUTHORITY||v===CSF_PRIVATE_OUTPUT_AUTHORITY;
export const csfApprovalKey=(c,authority=CSF_REVISION_AUTHORITY)=>"pick-tickets/construction-revisions/"+c.date+"/"+slug(c.track)+"/"+(authority===COMPETITIVE_REVISION_AUTHORITY?"rrpick-competitive-v1":authority===CHALLENGE_AUTHORITY?"rrpick-challenge-v1":authority===FAMILY_REVISION_AUTHORITY?"rrpick-family-v1":authority===CT_AUTH?"rrpick-ct-core-1209":authority===BALANCE_1209_AUTHORITY?"rrpick-balance-1209":authority===WHOLE_1209_AUTHORITY?"rrpick-whole-1209":authority===REVIEW_1206_AUTHORITY?"rrpick11-reviewed":authority===CORE_PASS_MIGRATION_AUTHORITY?"rrpick11-core-pass":authority===QUALITY_MIGRATION_AUTHORITY?"rrpick11":authority===RR_PICK_MIGRATION_AUTHORITY?"rrpick10":authority===CSF_LEGACY_AUTHORITY?"csf11":authority===CSF_PRIVATE_OUTPUT_AUTHORITY?"csf14":"csf12")+"-r"+String(c.revision).padStart(5,"0")+".json";
export const csfParentKey=(c,h)=>"pick-tickets/customer-revisions/"+c.date+"/"+slug(c.track)+"/csf-parent-r"+String(c.revision-1).padStart(5,"0")+"-"+h+".json";
export function sequencePost(date,value){
 const m=String(value??"").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?(?:\s*ET)?$/i);
 if(!m)return NaN;
 let h=+m[1],min=+m[2];if(min>59||m[3]&&(h<1||h>12)||!m[3]&&h>23)return NaN;
 if(m[3])h=h%12+(m[3].toUpperCase()==="PM"?12:0);
 const guess=Date.parse(date+"T"+String(h).padStart(2,"0")+":"+m[2]+":00Z");
 // Derive the Eastern offset for the racing date, including daylight saving.
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
 const local=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
 return guess+(guess-local);
}
export function verifyCsfRevisionShape(parent,card,approval){
 need(parent.date===card.date&&parent.track===card.track&&parent.status===card.status&&card.revision===parent.revision+1&&parent.source_input_sha256===card.source_input_sha256&&parent.scratch_verified_at===card.scratch_verified_at&&eq(parent.scratches_by_race,card.scratches_by_race)&&eq(parent.post_times_by_race,card.post_times_by_race)&&parent.source_scope===card.source_scope,"source or identity changed");
 const when=Date.parse(approval.published_at);
 need(Number.isFinite(when)&&parent.sequences.length===card.sequences.length,"invalid time or menu");
 const selected=new Set(approval.updated_indices);
 if(approval.kind===CHALLENGE_AUTHORITY&&approval.policy===OPEN_CHALLENGE_POLICY){
  const open=parent.sequences.flatMap((s,i)=>sequencePost(card.date,parent.post_times_by_race?.[String(s.start_race)])>when+120000?[i]:[]);
  need(eq(open,approval.open_indices),'exact unstarted sequence inventory');
 }
 const quality=approval.kind===QUALITY_MIGRATION_AUTHORITY;
 const core=approval.kind===CORE_PASS_MIGRATION_AUTHORITY;
 const whole1209=approval.kind===WHOLE_1209_AUTHORITY;
 const balance1209=approval.kind===BALANCE_1209_AUTHORITY;
 const ct1209=approval.kind===CT_AUTH;
 const whole=ct1209||balance1209||whole1209||core||quality||approval.kind===RR_PICK_MIGRATION_AUTHORITY;
 if(whole)need((ct1209?card.date==="2026-12-09"&&card.track==="Charles Town"&&card.sequences.length===11&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY:balance1209?card.date==="2026-12-09"&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY&&balance1209Tracks[card.track]===card.sequences.length:whole1209?card.date==="2026-12-09"&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY:core?card.date==="2026-12-06"&&card.formula_version===CORE_PASS_POLICY:card.date==="2026-12-05"&&card.formula_version===(quality?PICK_QUALITY_POLICY:RR_PICK_POLICY))&&approval.scope===(ct1209?CT_SCOPE:balance1209?"OWNER_AUTHORIZED_THREE_TRACK_REPLACEMENT":"OWNER_AUTHORIZED_FULL_SLATE_REPLACEMENT")&&selected.size===card.sequences.length,"full-slate migration scope");
 need(Array.isArray(approval.updated_indices)&&selected.size===approval.updated_indices.length&&selected.size>0&&[...selected].every(i=>Number.isSafeInteger(i)&&i>=0&&i<card.sequences.length),"invalid sequence inventory");
 for(const [i,s] of card.sequences.entries()){
  const p=parent.sequences[i];
  need(p.name===s.name&&p.start_race===s.start_race&&p.end_race===s.end_race&&p.tickets[0].unit_cents===s.tickets[0].unit_cents&&eq(p.race_fields,s.race_fields)&&eq(p.review_probabilities,s.review_probabilities),"menu or field changed");
  if(selected.has(i)&&!whole&&(approval.kind!==CHALLENGE_AUTHORITY||approval.policy===OPEN_CHALLENGE_POLICY)){need(sequencePost(card.date,card.post_times_by_race?.[String(s.start_race)])>when+120000,"started or imminent sequence revised");}
  else if(!selected.has(i))need(eq(p,s),"unselected sequence changed");
 }
 return true;
}
export async function verifyCsfPublishedRevision(env,card,raw,md,normalize,assertFloor){
 need(isCsfRevisionAuthority(md.csf_revision_authority)&&md.customer_publish_approved==="true"&&md.publication_mode==="owner-approved-gpt"&&md.content_sha256===await sha(raw)&&md.source_sha256===card.source_input_sha256&&md.revision===String(card.revision),"customer metadata");
 const a=await env.CARDS_BUCKET.get(csfApprovalKey(card,md.csf_revision_authority));need(a?.customMetadata?.customer_publish_approved==="true","approval missing");
 const ar=await a.text(),v=JSON.parse(ar);need(await sha(ar)===md.csf_approval_sha256&&a.customMetadata.sha256===md.csf_approval_sha256&&v.kind===md.csf_revision_authority&&v.date===card.date&&v.track===card.track&&v.revision===card.revision&&v.customer_sha256===md.content_sha256&&v.source_input_sha256===card.source_input_sha256&&v.published_at===md.published_at&&Date.parse(v.published_at)<=Date.now()+60000&&/^[a-f0-9]{64}$/.test(v.parent_sha256),"approval binding");
 const p=await env.CARDS_BUCKET.get(csfParentKey(card,v.parent_sha256));need(p?.customMetadata?.customer_publish_approved==="true","issued parent missing");
 const pr=await p.text();need(await sha(pr)===v.parent_sha256,"parent hash differs");
 const parent=normalize(JSON.parse(pr));verifyCsfRevisionShape(parent,card,v);
 if(md.csf_revision_authority===CHALLENGE_AUTHORITY){
  need(v.prior_revision===parent.revision&&md.csf_version===v.policy&&md.pick_final_review_audit_sha256===await sha(JSON.stringify(v.review))&&v.validation_status==='PRIVATE_CHALLENGE_AND_SOURCE_PARITY_PASS',"challenge approval binding");
  if(v.policy===DISPLAY_CHALLENGE_POLICY)verifyDisplayDelivery(parent,card,v);else verifyChallengeRevision(parent,card,v);
 }
 if(md.csf_revision_authority===COMPETITIVE_REVISION_AUTHORITY){
  need(v.scope===COMPETITIVE_SCOPE&&v.policy===COMPETITIVE_REVISION_AUTHORITY&&md.csf_version===COMPETITIVE_REVISION_AUTHORITY&&md.pick_competitive_review_policy===COMPETITIVE_REVISION_AUTHORITY&&v.prior_revision===parent.revision&&v.validation_status==='PRIVATE_COMPETITIVE_REPLAY_AND_SOURCE_PARITY_PASS'&&/^[a-f0-9]{64}$/.test(v.private_output_sha256)&&v.private_output_sha256===md.private_output_sha256&&await sha(JSON.stringify(v.review))===md.pick_final_review_audit_sha256,'competitive approval binding');
  await verifyCompetitiveDelivery(pr,parent,card,v);
 }
 if(md.csf_revision_authority===FAMILY_REVISION_AUTHORITY){
  need(v.scope===FAMILY_SCOPE&&v.policy===FAMILY_POLICY&&md.csf_version===FAMILY_POLICY&&md.pick_family_review_policy===FAMILY_POLICY&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY&&v.prior_revision===parent.revision&&v.validation_status==='PRIVATE_FAMILY_REVIEW_AND_SOURCE_PARITY_PASS'&&/^[a-f0-9]{64}$/.test(v.private_output_sha256)&&v.private_output_sha256===md.private_output_sha256&&await sha(JSON.stringify(v.review))===md.pick_final_review_audit_sha256,'family approval binding');
  verifyFamilyReview(card.sequences,v.review,{baseline:parent.sequences,previous:parent.sequences,changedIndices:v.updated_indices});
 }
 if(md.csf_revision_authority===CSF_REVISION_AUTHORITY){
  need(md.csf_version==="CSF-1.2"&&v.policy==="CSF-1.2"&&v.engineering_commit==="9b3be9b01963818f19776ece15b6bc1280af2774"&&v.prior_revision===parent.revision,"version or authority binding");
  need(Array.isArray(v.audit)&&v.audit.length===v.updated_indices.length,"audit coverage");
  const rebuilt=constructProductionCard(parent.sequences,{date:card.date,csfVersion:"CSF-1.2"});
  const sequences=parent.sequences.map((s,i)=>v.updated_indices.includes(i)?{...rebuilt[i].sequence,race_fields:s.race_fields,review_probabilities:s.review_probabilities}:s);
  const expected=normalize({...parent,revision:card.revision,publication_mode:"owner-approved-gpt",sequences});
  need(eq(expected,card),"independent CSF 1.2 reconstruction differs");
  need(eq(v.audit,v.updated_indices.map(i=>({i,...rebuilt[i].audit}))),"constructor audit differs");
 }
 if(md.csf_revision_authority===CSF_PRIVATE_OUTPUT_AUTHORITY){
  // Private owner-approved construction: only finished customer outputs reach this reader.
  // The private operator certifies construction. Keep parent, arithmetic, source and full-menu gates.
  need(md.csf_version==="CSF-1.4"&&v.policy==="CSF-1.4"&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS"&&/^[a-f0-9]{64}$/.test(v.private_output_sha256)&&v.private_output_sha256===md.private_output_sha256,"private output approval binding");
  for(const i of v.updated_indices){
   const old=parent.sequences[i],next=card.sequences[i];
   need(old.play_status!=="PASS"||next.play_status==="PASS","PASS cannot be promoted");
   need(next.tickets.length===1&&old.tickets.length===1&&next.tickets[0].role===old.tickets[0].role&&next.tickets[0].title===old.tickets[0].title,"ticket presentation identity");
   const t=next.tickets[0],hit=t.legs.reduce((h,l)=>h*l.programs.reduce((p,k)=>p+next.review_probabilities[String(l.race_number)][k],0)/100,1);
   need(Number.isFinite(hit)&&Math.abs(parseFloat(t.hit_rate_display)-100*hit)<=.050000001&&next.hit_rate_display===t.hit_rate_display,"finished output arithmetic");
  }
 }
 if(md.csf_revision_authority===RR_PICK_MIGRATION_AUTHORITY){
  need(md.csf_version===RR_PICK_POLICY&&v.policy===RR_PICK_POLICY&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS"&&/^[a-f0-9]{64}$/.test(v.private_output_sha256)&&v.private_output_sha256===md.private_output_sha256,"new engine approval binding");
  const ranks={PASS:0,CONDITIONAL:1,PLAY:2},seen=new Map();
  for(const [i,s] of card.sequences.entries()){
   const old=parent.sequences[i];verifyFinishedSequence(s,old);
   need(ranks[s.play_status]<=ranks[old.play_status]&&s.tickets[0].title===old.tickets[0].title,"classification or title changed");
   for(const l of s.tickets[0].legs){const p=seen.get(l.race_number);need(!p||eq(p,l.programs),"overlapping leg differs");seen.set(l.race_number,l.programs);}
  }
 }
 if([QUALITY_MIGRATION_AUTHORITY,CORE_PASS_MIGRATION_AUTHORITY].includes(md.csf_revision_authority)){
  const policy=md.csf_revision_authority===CORE_PASS_MIGRATION_AUTHORITY?CORE_PASS_POLICY:PICK_QUALITY_POLICY;
  need(md.csf_version===policy&&v.policy===policy&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS"&&/^[a-f0-9]{64}$/.test(v.private_output_sha256)&&v.private_output_sha256===md.private_output_sha256&&v.quality_audit_status==="PASS"&&/^[a-f0-9]{64}$/.test(v.quality_audit_sha256),"quality revision approval");
  const ranks={PASS:0,CONDITIONAL:1,PLAY:2};
  for(const [i,s] of card.sequences.entries()){verifyFinishedSequence(s,parent.sequences[i]);need(ranks[s.play_status]<=ranks[parent.sequences[i].play_status],"classification promotion");}
 }
 if(md.csf_revision_authority===CT_AUTH){
  need(card.date==="2026-12-09"&&card.track==="Charles Town"&&card.sequences.length===11&&v.policy===CT_POLICY&&v.scope===CT_SCOPE&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_BALANCE_REVIEW_AND_SOURCE_PARITY_PASS"&&v.private_output_sha256===CT_PIN&&v.private_output_sha256===md.private_output_sha256&&Array.isArray(v.review)&&v.review.length===11,"Charles Town review approval");
  for(const [j,s] of card.sequences.entries())verifyCT(parent.sequences[j],s,v.review[j]);
 }
 if(md.csf_revision_authority===BALANCE_1209_AUTHORITY){
  need(card.date==="2026-12-09"&&balance1209Tracks[card.track]===card.sequences.length&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY&&v.policy===BALANCE_1209_POLICY&&v.scope==="OWNER_AUTHORIZED_THREE_TRACK_REPLACEMENT"&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_BALANCE_REVIEW_AND_SOURCE_PARITY_PASS"&&v.private_output_sha256===BALANCE_1209_PACKET&&v.private_output_sha256===md.private_output_sha256&&Array.isArray(v.review)&&v.review.length===card.sequences.length,"three-track historical review approval");
  for(const [j,s] of card.sequences.entries())verifyBalance1209(parent.sequences[j],s,v.review[j]);
 }
 if(md.csf_revision_authority===WHOLE_1209_AUTHORITY){
  need(card.date==="2026-12-09"&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY&&v.policy===WHOLE_SEQUENCE_REVISION_POLICY&&v.scope==="OWNER_AUTHORIZED_FULL_SLATE_REPLACEMENT"&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS"&&v.private_output_sha256==="412d98e16305ce55b2da3d1f81c0812a1519d843e066df0b81c91416594036e6"&&v.private_output_sha256===md.private_output_sha256,"whole-slate approval binding");
  for(const [j,s] of card.sequences.entries())verifyWholeSequenceRevision(parent.sequences[j],s);
 }
 if(md.csf_revision_authority===REVIEW_1206_AUTHORITY){
  need(card.date==="2026-12-06"&&card.formula_version===CORE_PASS_POLICY&&parent.formula_version===CORE_PASS_POLICY&&parent.revision===2&&card.revision===3&&v.policy===CORE_PASS_POLICY&&v.scope==="OWNER_AUTHORIZED_FOUR_SEQUENCE_REVIEW"&&v.prior_revision===parent.revision&&v.validation_status==="PRIVATE_REVIEW_AND_SOURCE_PARITY_PASS"&&v.private_output_sha256==="1cbd6e55ebe0cf6df646acd5210f999c1990ddde0327e061004ca055071f33e3"&&v.private_output_sha256===md.private_output_sha256,"targeted review authority");
  const expected={"Belmont Park":[[1,5,"CONDITIONAL","CONDITIONAL"]],"Los Alamitos Race Course":[[1,5,"CONDITIONAL","PASS"]],"Mahoning Valley":[[1,5,"CONDITIONAL","PASS"],[3,5,"PASS","CONDITIONAL"]]}[card.track];
  need(expected&&expected.length===v.updated_indices.length&&Array.isArray(v.review)&&v.review.length===expected.length,"targeted review inventory");
  const covered=(q,l)=>l.programs.reduce((a,k)=>a+q.review_probabilities[String(l.race_number)][k],0)/100;
  for(const i of v.updated_indices){
   const a=parent.sequences[i],b=card.sequences[i],r=v.review.find(x=>x.index===i);
   need(expected.some(e=>eq(e,[a.start_race,a.end_race,a.play_status,b.play_status]))&&r&&typeof r.reason==="string","targeted review identity");
   verifyFinishedSequence(b,a);
   if(card.track==="Belmont Park"){
    const before=a.tickets[0],after=b.tickets[0],oldC=before.legs.map(l=>covered(a,l)),newC=after.legs.map(l=>covered(b,l));
    need(eq(before.legs.map(l=>l.programs.length),[3,2,2,3,2])&&eq(after.legs.map(l=>l.programs.length),[2,3,2,3,2])&&before.total_cents===after.total_cents&&Math.min(...newC)>Math.min(...oldC)&&oldC.reduce((x,y)=>x*y,1)-newC.reduce((x,y)=>x*y,1)<.00033&&r.reason==="SAME_COST_BALANCED_COVERAGE_OWNER_REVIEW","specific balanced coverage review");
    for(const l of after.legs){const p=b.review_probabilities[String(l.race_number)],ranked=Object.keys(p).sort((x,y)=>p[y]-p[x]||(x<y?-1:x>y?1:0));need(eq(l.programs,ranked.slice(0,l.programs.length)),"ranked prefix");}
   }else{
    need(eq({...a,play_status:b.play_status},b),"classification-only review changed ticket");
    need(r.reason===(b.play_status==="PASS"?"REBALANCE_WOULD_BREAK_SHORTER_SEQUENCE_COVERAGE":"PROVISIONAL_EFFICIENCY_BOUNDARY_REVIEW"),"classification reason");
   }
  }
 }
 for(const s of card.sequences)assertFloor(s);
 return v;
}
