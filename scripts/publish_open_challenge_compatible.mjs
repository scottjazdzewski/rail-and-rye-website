import fs from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
import {verifyFinalFieldReceipt,verifyPickAgainstFinalField} from '../src/pick-final-field-gate.js';
import {requireSSRERelease} from '../src/ssre-release-gate.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {verifyCsfPublishedRevision,verifyCsfRevisionShape,csfApprovalKey,csfParentKey,sequencePost,CSF_PRIVATE_OUTPUT_AUTHORITY} from '../src/pick-csf-revision.js';
import {challengeOpenCard,CHALLENGE_AUTHORITY,OPEN_CHALLENGE_POLICY,OPEN_CHALLENGE_SCOPE} from '../src/pick-construction-challenge.js';
import {CORE_PASS_POLICY,FINAL_PICK_REVIEW_POLICY} from '../src/pick-quality-gate.js';
import {sequenceKey} from '../src/pick-sequence-legs.js';
import {publicPick} from '../src/product-tab-content.js';
globalThis.crypto??=webcrypto;
const x=JSON.parse(fs.readFileSync(0,'utf8')),D=x.date,T=x.slug,m=new Map(Object.entries(x.objects)),out={};
const sha=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),need=(v,m)=>{if(!v)throw Error('CHALLENGE_RELEASE: '+m)};
const file=k=>{const v=m.get(k);return v?{customMetadata:v.meta,etag:sha(v.raw),httpEtag:'"'+sha(v.raw)+'"',text:async()=>v.raw,json:async()=>JSON.parse(v.raw),arrayBuffer:async()=>new TextEncoder().encode(v.raw).buffer}:null;};
const b={get:async k=>file(k),head:async k=>file(k),list:async({prefix=''})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)&&m.get(k)).map(key=>({key,etag:sha(m.get(key).raw)})),truncated:false})},env={CARDS_BUCKET:b,STORE_DB:{}};
const suffix=D+'/'+T+'.json',pk='racing-intelligence/product-tabs/pick-tickets/'+suffix,ck='projections/dashboard/'+suffix,fk='projections/f4-ordered/'+suffix,qk='projections/qa/'+D+'/final-fields/'+T+'.json',mk='production/supplements/'+D+'/'+T+'/pick-menu.json',sk='pick-tickets/staging/'+D+'/revision-0001.json';
const oldObj=m.get(pk),co=m.get(ck),fo=m.get(fk),qo=m.get(qk),mo=m.get(mk),st=m.get(sk);
need([oldObj,co,fo].every(v=>v?.meta?.customer_publish_approved==='true'),'approved source objects');
const old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(oldObj.raw))),c=JSON.parse(co.raw),f=JSON.parse(fo.raw),hash=sha(oldObj.raw),canonical=sha(co.raw);
need(old.date===D&&old.track===c.track_name&&old.formula_version===CORE_PASS_POLICY&&old.source_input_sha256===canonical&&oldObj.meta.content_sha256===hash,'exact current customer and field binding');
need(st?.meta?.stage_only==='true'&&st.meta.sha256===sha(st.raw),'approved stage');
let row=JSON.parse(st.raw).tracks.find(z=>z.card.track===old.track),coupled=row?.coupled_interests??{};
if(!row){const extra=m.get('pick-tickets/staging/'+D+'/supplements/'+T+'.json');if(extra){need(extra.meta.stage_only==='true'&&extra.meta.sha256===sha(extra.raw),'supplement stage');row=JSON.parse(extra.raw).tracks.find(z=>z.card.track===old.track);coupled=row?.coupled_interests??{};}}
if(row)need(eq(row.card.sequences.map(sequenceKey).sort(),old.sequences.map(sequenceKey).sort()),'complete original menu');
else{need(mo?.meta?.customer_publish_approved==='true'&&mo.meta.sha256===sha(mo.raw),'supplement source menu');const menu=JSON.parse(mo.raw);need(menu.customer_sha256===hash&&menu.sequence_count===old.sequences.length&&menu.dashboard_sha256===canonical,'supplement menu identity');}
let field=null;
if(c.projection_status==='scratch_final'){need(qo?.meta?.customer_publish_approved==='true','official proof approval');const proof=JSON.parse(qo.raw);need(proof.dashboard_sha256===canonical&&proof.ordered_sha256===sha(fo.raw),'exact official field hashes');field=verifyFinalFieldReceipt(proof,c,f);requireSSRERelease(proof,c,f);verifyPickAgainstFinalField(old,field);}
await assertCurrentProductParity(env,D,'Pick Tickets',old,coupled);
const open_indices=old.sequences.flatMap((s,i)=>sequencePost(D,old.post_times_by_race?.[String(s.start_race)])>Date.parse(x.stamp)+120000?[i]:[]);
const reviewed=challengeOpenCard(old.sequences,open_indices);
if(process.env.RR_CLOSE_COVERAGE_HOLDS==='1'){
 // No cost increase, no change to selections, no historical rewrite. An open
 // long-sequence construction hold cannot remain a PLAY or CONDITIONAL.
 for(let i=0;i<old.sequences.length;i++){
  const r=reviewed.reports[i],s=old.sequences[i];
  reviewed.sequences[i]=s;
  r.after=r.before;r.after_status=s.play_status;
  if(r.open&&r.coverage_floor_review.disposition==='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE'&&s.play_status!=='PASS'){
   reviewed.sequences[i]={...s,play_status:'PASS'};
   r.after_status='PASS';r.decision='CLOSE_COVERAGE_HOLD_AS_PASS_NO_COMPLIANT_REFERENCE';
  }
 }
}
const updated_indices=old.sequences.flatMap((s,i)=>eq(s,reviewed.sequences[i])?[]:[i]);
const reports=reviewed.reports,metrics=reports.map((r,i)=>({name:old.sequences[i].name,start:old.sequences[i].start_race,end:old.sequences[i].end_race,before:r.before.depths,after:r.after.depths,cost_before:r.before.cost_cents,cost_after:r.after.cost_cents,hit_before:r.before.hit,hit_after:r.after.hit,coverage_before:r.before.coverage,coverage_after:r.after.coverage,status_before:r.before_status,status_after:r.after_status,decision:r.decision,coverage_floor_review:r.coverage_floor_review,open:r.open,retrospective:sequencePost(D,old.post_times_by_race?.[String(old.sequences[i].start_race)])<=Date.parse(x.stamp)}));
if(!updated_indices.length){process.stdout.write(JSON.stringify({updates:out,review:reports,metrics,updated_indices,changed:0,revision:old.revision,sequences:old.sequences.length}));process.exit(0);}
const next=requireCustomerPickPwin(normalizePickTickets({...old,revision:old.revision+1,publication_mode:'owner-approved-gpt',sequences:reviewed.sequences}));
if(field)verifyPickAgainstFinalField(next,field);
const raw=JSON.stringify(next),digest=sha(raw),privateOutputHash=sha(JSON.stringify({parent_sha256:hash,policy:OPEN_CHALLENGE_POLICY,scope:OPEN_CHALLENGE_SCOPE,open_indices,review:reports,sequences:next.sequences})),approval={schema_version:1,kind:CSF_PRIVATE_OUTPUT_AUTHORITY,policy:'CSF-1.4',scope:OPEN_CHALLENGE_SCOPE,construction_policy:OPEN_CHALLENGE_POLICY,private_output_sha256:privateOutputHash,open_indices,date:D,track:old.track,revision:next.revision,prior_revision:old.revision,parent_sha256:hash,source_input_sha256:canonical,customer_sha256:digest,published_at:x.stamp,updated_indices,validation_status:'PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS',review:reports};
verifyCsfRevisionShape(old,next,approval);
const ar=JSON.stringify(approval),md={...oldObj.meta,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(next.revision),source_sha256:canonical,content_sha256:digest,published_at:x.stamp,csf_revision_authority:CSF_PRIVATE_OUTPUT_AUTHORITY,csf_approval_sha256:sha(ar),csf_version:'CSF-1.4',private_output_sha256:privateOutputHash,pick_final_review_policy:FINAL_PICK_REVIEW_POLICY,pick_final_review_card_sha256:digest,pick_final_review_audit_sha256:sha(JSON.stringify(reports)),pick_family_review_policy:'RR-PICK-FAMILY-REVIEW-V1'};
function save(k,v){m.set(k,v);out[k]=v;}
save(csfParentKey(next,hash),oldObj);save(csfApprovalKey(next,CSF_PRIVATE_OUTPUT_AUTHORITY),{raw:ar,meta:{customer_publish_approved:'true',sha256:sha(ar)}});save(pk,{raw,meta:md});
if(mo){const menu=JSON.parse(mo.raw);need(menu.customer_sha256===hash&&menu.dashboard_sha256===canonical&&menu.sequence_count===next.sequences.length,'menu current parent');menu.customer_sha256=digest;const mr=JSON.stringify(menu);save(mk,{raw:mr,meta:{...mo.meta,sha256:sha(mr)}});}
await verifyCsfPublishedRevision(env,next,raw,md,normalizePickTickets,assertTicketFloor);
await assertCurrentProductParity(env,D,'Pick Tickets',next,coupled);
const read=(await readPublishedPickTicketCards(env,D)).find(z=>z.track===old.track),v=publicPick(read);
need(read&&read.revision===next.revision&&!read.last_published_reference&&v?.sequences.length===next.sequences.length,'actual customer reader');
for(let i=0;i<next.sequences.length;i++){const q=next.sequences[i],p=v.sequences[i];need(sequenceKey(q)===sequenceKey(p)&&q.play_status===p.play_status&&eq(q.tickets[0].legs,p.tickets[0].legs)&&q.tickets[0].total_cents===p.tickets[0].total_cents,'customer selection parity');}
process.stdout.write(JSON.stringify({updates:out,review:reports,metrics,updated_indices,changed:updated_indices.length,revision:next.revision,sequences:next.sequences.length,customer_sha256:digest}));
