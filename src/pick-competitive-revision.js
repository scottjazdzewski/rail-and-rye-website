// Explicit, owner-authorized SAME-FIELD, PRE-OFF compatibility revision.
// This is not a constructor. Keep the existing v1 customer envelope and
// scoring source, but stamp a distinct construction approval. Qualification
// artifacts alone never grant authority; the existing protected publisher
// must bind them to a separately approved sealed request and current R2 parent.
import {preflightReferenceControllerShadow} from './pick-reference-preflight.js';
import {verifyFinishedSequence} from './finished-pick-delivery.js';
import {sequenceRaceNumbers} from './pick-sequence-legs.js';
export const COMPETITIVE_REVISION_AUTHORITY='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1';
export const COMPETITIVE_SCOPE='OWNER_AUTHORIZED_UNSTARTED_PICK_ONLY';
export const COMPETITIVE_WIRE_POLICY='RR-PICK-COMPETITIVE-INTEGRATION-QUAL-V3';
export const COMPETITIVE_POLICY_SHA256='7c2015e6fc263c81be19cc1205e04ba36cba6a71072371dc603124b9a4aacd6c';
const need=(v,m)=>{if(!v)throw Error('Competitive revision: '+m)};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const key=s=>JSON.stringify([s.name,sequenceRaceNumbers(s),s.tickets?.[0]?.unit_cents??s.unit_cents]);
const rank={PASS:0,CONDITIONAL:1,PLAY:2};
const clockLimit=300000;
export async function competitiveProjection(parentRaw,parent,review,publishedAt){
 need(review?.kind===COMPETITIVE_REVISION_AUTHORITY&&review.scope===COMPETITIVE_SCOPE&&review.policy_sha256===COMPETITIVE_POLICY_SHA256&&hash(review.audit_file_sha256),'explicit reviewed policy');
 need(typeof review.wire_raw==='string'&&typeof review.source_raw==='string'&&review.pins&&review.clock,'exact private source artifacts');
 const w=JSON.parse(review.wire_raw),now=Date.parse(publishedAt),checked=Date.parse(review.clock.now);
 need(w.formula_version===COMPETITIVE_WIRE_POLICY&&w.policy_sha256===COMPETITIVE_POLICY_SHA256&&w.parent_schema_version===1&&w.mode==='correction','same-field legacy policy');
 need(Number.isFinite(now)&&Number.isFinite(checked)&&checked<=now&&now-checked<=clockLimit,'current release source freshness');
 need(parent.status==='initial_current'&&parent.revision===1&&parent.formula_version==='RR-PICK-1.1-CORE-PASS-2026-12-06','unchanged initial legacy parent only');
 need(await sha(parentRaw)===w.parent_sha256&&w.source_sha256===parent.source_input_sha256,'current original parent');
 const proof=await preflightReferenceControllerShadow(review.wire_raw,review.source_raw,review.pins,review.clock,parentRaw);
 need(proof.legacy_parent_verified===true&&proof.actual_parent_verified===true&&proof.reference_count===parent.sequences.length&&proof.publication_eligible===false,'complete exact qualification');
 const byKey=new Map(w.sequences.map(s=>[key(s),s]));need(byKey.size===parent.sequences.length,'menu inventory');
 const changed=[],sequences=parent.sequences.map((p,i)=>{
  const s=byKey.get(key(p));need(s&&s.reference_state==='RECTANGLE'&&s.tickets?.length===1&&rank[s.play_status]<=rank[p.play_status],'feasible reference and prior label');
  need(Date.parse(s.post_time_utc)>now+120000,'started or imminent sequence');
  const old=p.tickets[0],t=s.tickets[0],legs=t.legs.map(l=>({race_number:l.race_number,programs:l.programs}));
  if(eq(old.legs,legs)&&old.total_cents===t.total_cents&&s.play_status===p.play_status)return p;
  changed.push(i);
  const hit=t.hit_rate_display,rec=s.play_status==='PASS'?'Pass. Reference only.':s.play_status==='CONDITIONAL'?'Conditional.':'Play.';
  return verifyFinishedSequence({...p,play_status:s.play_status,hit_rate_display:hit,recommendation:rec,tickets:[{...old,legs,combinations:t.combinations,total_cents:t.total_cents,hit_rate_display:hit,notes:t.combinations+' combinations; '+hit+' modeled hit.'}]},p);
 });
 need(changed.length>0,'no changed sequences');
 return {sequences,changed,proof};
}
// Called only by the existing authenticated sealed-packet publisher. Validate
// actual independent audit bodies, not a candidate-derived approval flag.
export async function verifyCompetitiveAudit(review,auditRaw,approvedPins,expectedPolicy=COMPETITIVE_POLICY_SHA256){
 need(approvedPins&&['candidate_sha256','source_expectation_sha256','private_audit_sha256'].every(k=>hash(approvedPins[k])&&approvedPins[k]===review.pins[k])&&approvedPins.audit_file_sha256===review.audit_file_sha256&&approvedPins.policy_sha256===expectedPolicy&&review.policy_sha256===expectedPolicy,'independent sealed request pins');
 need(typeof auditRaw==='string'&&auditRaw.endsWith('\n')&&await sha(auditRaw)===review.audit_file_sha256&&await sha(auditRaw.slice(0,-1))===review.pins.private_audit_sha256,'private audit bytes');
 const a=JSON.parse(auditRaw),w=JSON.parse(review.wire_raw);
 need(w.policy_sha256===expectedPolicy&&approvedPins.parent_sha256===w.parent_sha256&&approvedPins.source_card_sha256===w.source_sha256,'approved current parent/source pins');
 need(Array.isArray(a)&&a.length===w.sequences.length,'private complete audit');
 const byPool=new Map(a.map(r=>[r.pool?.id,r]));need(byPool.size===a.length,'private unique pools');
 for(const s of w.sequences){
  const r=byPool.get(s.pool_id),t=s.tickets[0],q=r?.house_ticket;
  need(r&&q&&r.status===s.play_status&&Number.isSafeInteger(r.legal_rectangles)&&r.legal_rectangles>0&&eq(q.programs,t.legs.map(l=>l.programs))&&q.combinations===t.combinations&&q.cost_cents===t.total_cents,'private exact selected reference');
  const omitted=t.legs.flatMap(l=>s.race_fields.find(f=>f.race_number===l.race_number).programs.filter(k=>!l.programs.includes(k)&&s.review_probabilities[String(l.race_number)][k]>0).map(k=>String(l.race_number)+'/'+k)).sort();
  const actual=r.omitted_contender_challenges?.map(x=>String(x.race)+'/'+x.program).sort();
  need(eq(omitted,actual)&&Array.isArray(r.field_profile)&&r.field_profile.length===t.legs.length&&Array.isArray(r.marginals),'private all-contender challenge inventory');
 }
 return true;
}
export async function verifyCompetitiveDelivery(parentRaw,parent,card,approval){
 const q=await competitiveProjection(parentRaw,parent,approval.review,approval.published_at);
 need(eq(q.changed,approval.updated_indices)&&eq(q.sequences,card.sequences)&&card.formula_version===parent.formula_version,'exact competitive customer projection');
 return true;
}
