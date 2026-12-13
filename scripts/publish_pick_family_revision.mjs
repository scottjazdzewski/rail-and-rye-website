import {COMPETITIVE_REVISION_AUTHORITY,COMPETITIVE_SCOPE,competitiveProjection,verifyCompetitiveAudit} from '../src/pick-competitive-revision.js';
// Owner-authorized Pick-only receiver: validates privately finished revisions; never constructs selections.
import fs from 'node:fs';import {createHash,webcrypto} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {verifyFinalFieldReceipt,verifyPickAgainstFinalField,requireFinalPickField} from '../src/pick-final-field-gate.js';
import {requireSSRERelease} from '../src/ssre-release-gate.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
import {restoreDailyPickMenus} from '../src/pick-ticket-menu-completeness.js';
import {publicPick} from '../src/product-tab-content.js';
import {verifyCsfPublishedRevision,verifyCsfRevisionShape,csfApprovalKey,csfParentKey,sequencePost} from '../src/pick-csf-revision.js';
import {FAMILY_POLICY,FAMILY_REVISION_AUTHORITY,FAMILY_SCOPE,verifyFamilyReview} from '../src/pick-family-review.js';
import {FINAL_PICK_REVIEW_POLICY,CORE_PASS_POLICY} from '../src/pick-quality-gate.js';
import {sequenceKey} from '../src/pick-sequence-legs.js';
import {approvedPickStageForTrack} from '../src/pick-stage-sources.js';
import {validateStagedPickBatch} from '../src/pick-tickets-staging.js';
globalThis.crypto??=webcrypto;
const x=JSON.parse(fs.readFileSync(0,'utf8')),t=x.track,D=x.date,T=t.slug,N=t.track,now=Date.parse(x.stamp),m=new Map(Object.entries(x.objects)),out={};
const need=(v,s)=>{if(!v)throw Error('FAMILY_REVISION: '+s)},sha=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),obj=(raw,meta)=>({raw,meta});
const file=k=>{const v=m.get(k);return v?{customMetadata:v.meta,etag:sha(v.raw),httpEtag:'"'+sha(v.raw)+'"',text:async()=>v.raw,json:async()=>JSON.parse(v.raw),arrayBuffer:async()=>new TextEncoder().encode(v.raw).buffer}:null;};
const bucket={get:async k=>file(k),head:async k=>file(k),list:async({prefix=''})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)&&m.get(k)).map(key=>({key,etag:sha(m.get(key).raw)})),truncated:false})},env={CARDS_BUCKET:bucket,STORE_DB:{}};
const suffix=D+'/'+T+'.json',pk='racing-intelligence/product-tabs/pick-tickets/'+suffix,ck='projections/dashboard/'+suffix,fk='projections/f4-ordered/'+suffix,qk='projections/qa/'+D+'/final-fields/'+T+'.json',mk='production/supplements/'+D+'/'+T+'/pick-menu.json';
const oldObj=m.get(pk),co=m.get(ck),fo=m.get(fk),qo=m.get(qk),mo=m.get(mk);
const morning=typeof t.stage_sha256==='string',competitive=t.review?.kind===COMPETITIVE_REVISION_AUTHORITY;
need(!competitive||morning,'competitive revision requires unchanged released morning stage');
need((morning?[oldObj,co,fo]:[oldObj,co,fo,qo,mo]).every(v=>v?.meta?.customer_publish_approved==='true'),'approved parent inventory');
need(sha(oldObj.raw)===t.parent_sha256&&sha(co.raw)===t.canonical_sha256&&oldObj.meta.content_sha256===t.parent_sha256,'current issued parent changed');
const old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(oldObj.raw))),card=JSON.parse(co.raw),model=JSON.parse(fo.raw);
need(old.date===D&&old.track===N&&old.formula_version===CORE_PASS_POLICY&&card.track_name===N&&old.source_input_sha256===t.canonical_sha256&&(competitive?Object.keys(card.model_receipts).length===2&&Object.keys(t.model_receipts).length===2&&['tri_sha256','f4_sha256'].every(k=>card.model_receipts[k]===t.model_receipts[k]):eq(card.model_receipts,t.model_receipts)),'exact source/field identity');
let field=null,coupled={};
if(morning){
 need(!qo&&old.status==='initial_current'&&old.revision===1&&card.projection_status==='prescratch'&&oldObj.meta.initial_stage_sha256===t.stage_sha256,'not an unchanged issued morning edition');
 const stage=await approvedPickStageForTrack(bucket,D,N);
 need(stage&&stage.sha===t.stage_sha256&&Date.parse(stage.batch.release_at)<=now&&oldObj.meta.staged_release_at===stage.batch.release_at,'approved released stage mismatch');
 const validated=validateStagedPickBatch(stage.batch),row=stage.batch.tracks.find(v=>v.card.track===N),prior=validated.find(v=>v.track===N);
 need(row&&prior&&eq(prior,old)&&row.canonical_source?.sha256===t.canonical_sha256,'issued parent differs from approved stage');
 if(!competitive)need(eq(requireCustomerPickPwin(normalizePickTickets({...old,sequences:t.baseline_sequences})),old),'private review baseline differs from issued parent');
 coupled=row.coupled_interests??{};
 await assertCurrentProductParity(env,D,'Pick Tickets',old,coupled);
}else{
 const proof=JSON.parse(qo.raw);
 need(old.status==='scratch_updated'&&proof.dashboard_sha256===t.canonical_sha256&&proof.ordered_sha256===sha(fo.raw),'scratch source/field identity');
 need(oldObj.meta.pick_final_review_policy===FINAL_PICK_REVIEW_POLICY&&oldObj.meta.pick_final_review_card_sha256===t.parent_sha256,'original final ticket approval missing');
 field=verifyFinalFieldReceipt(proof,card,model);requireSSRERelease(proof,card,model);verifyPickAgainstFinalField(old,field);
 await requireFinalPickField(env,old,{publishedAt:oldObj.meta.published_at});
}
const before=(await readPublishedPickTicketCards(env,D)).find(c=>c.track===N);need(before&&!before.last_published_reference&&before.revision===old.revision,'issued customer reader parent');
need(t.updated_indices.length>0&&t.updated_indices.every(i=>Number.isInteger(i)&&i>=0&&i<old.sequences.length),'changed sequence inventory');
for(const i of t.updated_indices)need(sequencePost(D,old.post_times_by_race[String(old.sequences[i].start_race)])>now+120000,'started or imminent sequence');
let projected=null;
if(competitive){
 await verifyCompetitiveAudit(t.review,t.audit_raw,t.approved_competitive_pins);
 projected=await competitiveProjection(oldObj.raw,old,t.review,x.stamp);
 need(eq(projected.changed,t.updated_indices),'exact competitive changed indices');
}
const next=requireCustomerPickPwin(normalizePickTickets({...old,revision:old.revision+1,sequences:competitive?projected.sequences:t.sequences,...(morning?{publication_mode:'owner-approved-gpt'}:{})}));
if(morning&&!competitive){
 const changed=new Set(t.updated_indices),balance=t.review.balance_review;
 if(balance){
  const selected=new Set(balance.candidates.filter(r=>r.decision==='REALLOCATE').map(r=>r.evidence.index));
  need(selected.size===changed.size&&[...changed].every(i=>selected.has(i)),'exact reviewed balance revision inventory');
  need(next.sequences.every((s,i)=>{const b=old.sequences[i];if(!changed.has(i))return eq(s,b);const q=s.tickets[0],p=b.tickets[0];return eq(s,{...b,hit_rate_display:s.hit_rate_display,tickets:[{...p,combinations:q.combinations,total_cents:q.total_cents,legs:q.legs,hit_rate_display:q.hit_rate_display}]})&&!eq(q.legs,p.legs);}), 'balance revision changed non-construction content');
 }else need(next.sequences.every((s,i)=>eq(s,{...old.sequences[i],play_status:changed.has(i)?s.play_status:old.sequences[i].play_status})&&changed.has(i)===(s.play_status!==old.sequences[i].play_status)),'morning revision may change labels only');
}
if(!competitive)verifyFamilyReview(next.sequences,t.review,{baseline:old.sequences,previous:old.sequences,changedIndices:t.updated_indices});
for(const s of next.sequences)assertTicketFloor(s);if(field)verifyPickAgainstFinalField(next,field);
const revisionAuthority=competitive?COMPETITIVE_REVISION_AUTHORITY:FAMILY_REVISION_AUTHORITY,reviewPolicy=competitive?COMPETITIVE_REVISION_AUTHORITY:FAMILY_POLICY;
const raw=JSON.stringify(next),digest=sha(raw),approval={schema_version:1,kind:revisionAuthority,policy:reviewPolicy,scope:competitive?COMPETITIVE_SCOPE:FAMILY_SCOPE,date:D,track:N,revision:next.revision,prior_revision:old.revision,parent_sha256:t.parent_sha256,source_input_sha256:t.canonical_sha256,customer_sha256:digest,published_at:x.stamp,updated_indices:t.updated_indices,validation_status:competitive?'PRIVATE_COMPETITIVE_REPLAY_AND_SOURCE_PARITY_PASS':'PRIVATE_FAMILY_REVIEW_AND_SOURCE_PARITY_PASS',private_output_sha256:x.packetHash,review:t.review};
verifyCsfRevisionShape(old,next,approval);
const ar=JSON.stringify(approval),md={...oldObj.meta,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(next.revision),source_sha256:t.canonical_sha256,content_sha256:digest,published_at:x.stamp,csf_revision_authority:revisionAuthority,csf_approval_sha256:sha(ar),csf_version:reviewPolicy,private_output_sha256:x.packetHash,pick_final_review_policy:FINAL_PICK_REVIEW_POLICY,pick_final_review_card_sha256:digest,pick_final_review_audit_sha256:sha(JSON.stringify(t.review)),pick_family_review_policy:FAMILY_POLICY,...(competitive?{pick_competitive_review_policy:COMPETITIVE_REVISION_AUTHORITY}:{})};
function save(k,v){m.set(k,v);out[k]=v;}
save(csfParentKey(next,t.parent_sha256),oldObj);save(csfApprovalKey(next,revisionAuthority),obj(ar,{customer_publish_approved:'true',sha256:sha(ar)}));save(pk,obj(raw,md));
if(mo){
 const menu=JSON.parse(mo.raw);need(menu.date===D&&menu.track===N&&menu.dashboard_sha256===t.canonical_sha256&&menu.customer_sha256===t.parent_sha256&&menu.sequence_count===next.sequences.length,'issued menu binding');menu.customer_sha256=digest;const mr=JSON.stringify(menu);save(mk,obj(mr,{...mo.meta,sha256:sha(mr)}));
}
await verifyCsfPublishedRevision(env,next,raw,md,normalizePickTickets,assertTicketFloor);
await assertCurrentProductParity(env,D,'Pick Tickets',next,coupled);
const read=(await readPublishedPickTicketCards(env,D)).find(c=>c.track===N);need(read&&!read.last_published_reference&&read.revision===next.revision&&read.sequences.length===next.sequences.length,'updated customer reader');
const restored=await restoreDailyPickMenus(env,D,[read]),view=publicPick(restored[0]);need(view&&view.sequences.length===next.sequences.length&&!view.menu_restored_count&&!view.last_published_reference,'customer menu gate');
for(const [i,s] of next.sequences.entries()){const r=view.sequences[i];need(sequenceKey(s)===sequenceKey(r)&&r.play_status===s.play_status&&eq(r.tickets[0].legs,s.tickets[0].legs)&&r.tickets[0].total_cents===s.tickets[0].total_cents,'public ticket mismatch');}
process.stdout.write(JSON.stringify({updates:out,track:N,revision:next.revision,sequences:next.sequences.length,changed:t.updated_indices.length,customer_sha256:digest}));
