import {PICK_QUALITY_POLICY,CORE_PASS_POLICY} from './pick-quality-gate.js';
import {verifyFinishedSequence} from "./finished-pick-delivery.js";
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
export const isCsfRevisionAuthority=v=>v===CORE_PASS_MIGRATION_AUTHORITY||v===QUALITY_MIGRATION_AUTHORITY||v===RR_PICK_MIGRATION_AUTHORITY||v===CSF_REVISION_AUTHORITY||v===CSF_LEGACY_AUTHORITY||v===CSF_PRIVATE_OUTPUT_AUTHORITY;
export const csfApprovalKey=(c,authority=CSF_REVISION_AUTHORITY)=>"pick-tickets/construction-revisions/"+c.date+"/"+slug(c.track)+"/"+(authority===CORE_PASS_MIGRATION_AUTHORITY?"rrpick11-core-pass":authority===QUALITY_MIGRATION_AUTHORITY?"rrpick11":authority===RR_PICK_MIGRATION_AUTHORITY?"rrpick10":authority===CSF_LEGACY_AUTHORITY?"csf11":authority===CSF_PRIVATE_OUTPUT_AUTHORITY?"csf14":"csf12")+"-r"+String(c.revision).padStart(5,"0")+".json";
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
 const quality=approval.kind===QUALITY_MIGRATION_AUTHORITY;
 const core=approval.kind===CORE_PASS_MIGRATION_AUTHORITY;
 const whole=core||quality||approval.kind===RR_PICK_MIGRATION_AUTHORITY;
 if(whole)need((core?card.date==="2026-12-06"&&card.formula_version===CORE_PASS_POLICY:card.date==="2026-12-05"&&card.formula_version===(quality?PICK_QUALITY_POLICY:RR_PICK_POLICY))&&approval.scope==="OWNER_AUTHORIZED_FULL_SLATE_REPLACEMENT"&&selected.size===card.sequences.length,"full-slate migration scope");
 need(Array.isArray(approval.updated_indices)&&selected.size===approval.updated_indices.length&&selected.size>0&&[...selected].every(i=>Number.isSafeInteger(i)&&i>=0&&i<card.sequences.length),"invalid sequence inventory");
 for(const [i,s] of card.sequences.entries()){
  const p=parent.sequences[i];
  need(p.name===s.name&&p.start_race===s.start_race&&p.end_race===s.end_race&&p.tickets[0].unit_cents===s.tickets[0].unit_cents&&eq(p.race_fields,s.race_fields)&&eq(p.review_probabilities,s.review_probabilities),"menu or field changed");
  if(selected.has(i)&&!whole){need(sequencePost(card.date,card.post_times_by_race?.[String(s.start_race)])>when+120000,"started or imminent sequence revised");}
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
 for(const s of card.sequences)assertFloor(s);
 return v;
}
