// Owner-approved four-sequence review. Verify exact current issued parent, private evidence,
 // current canonical fields and full customer view. No new constructor.
import fs from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {CORE_PASS_POLICY} from '../src/pick-quality-gate.js';
import {REVIEW_1206_AUTHORITY,CORE_PASS_MIGRATION_AUTHORITY,csfApprovalKey,csfParentKey,verifyCsfPublishedRevision,sequencePost} from '../src/pick-csf-revision.js';
import {verifyFinishedSequence} from '../src/finished-pick-delivery.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {restoreDailyPickMenus} from '../src/pick-ticket-menu-completeness.js';
import {publicPick} from '../src/product-tab-content.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
globalThis.crypto??=webcrypto;
const {packet,objects,packetHash,stamp,verifyOnly=false}=JSON.parse(fs.readFileSync(0,'utf8'));
const D='2026-12-06',P='racing-intelligence/product-tabs/pick-tickets/'+D+'/',C='projections/dashboard/'+D+'/',M='pick-tickets/construction-policy/'+D+'/rr-pick-owner-review.json',B='pick-tickets/construction-policy/'+D+'/rr-pick-core-pass.json',S='pick-tickets/staging/'+D+'/revision-0001.json';
const need=(ok,msg)=>{if(!ok)throw Error(msg)},sha=s=>createHash('sha256').update(s).digest('hex'),slug=x=>x.toLowerCase().replace(/[^a-z0-9]+/g,'-'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sort=x=>Array.isArray(x)?x.map(sort):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sort(x[k])])):x;
const equal=(a,b)=>eq(sort(a),sort(b));
need(packet.date===D&&packet.policy==='RR-PICK-1.1-TARGETED-COVERAGE-PASS-REVIEW'&&packet.schema_version===1&&packetHash==='1cbd6e55ebe0cf6df646acd5210f999c1990ddde0327e061004ca055071f33e3'&&packet.tracks.length===3&&packet.tracks.reduce((n,t)=>n+t.rows.length,0)===4,'Exact review scope');
need(objects[B]?.md.customer_publish_approved==='true'&&JSON.parse(objects[B].raw).packet_sha256===packet.parent_packet_sha256,'Original live policy binding');
need(objects[S]?.md.stage_only==='true'&&sha(objects[S].raw)===objects[S].md.sha256,'Immutable stage binding');
const stage=JSON.parse(objects[S].raw),out={},obj=(raw,md)=>({raw,md}),add=(k,v)=>{out[k]=v;objects[k]=v;};
const env={CARDS_BUCKET:{get:async k=>objects[k]?{customMetadata:objects[k].md,text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),arrayBuffer:async()=>new TextEncoder().encode(objects[k].raw).buffer}:null,list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})},STORE_DB:{}};
if(!verifyOnly){
 for(const t of packet.tracks){
  const k=P+slug(t.track)+'.json',po=objects[k],co=objects[C+slug(t.track)+'.json'],sr=stage.tracks.find(x=>x.card.track===t.track);
  need(po?.md.customer_publish_approved==='true'&&po.md.csf_revision_authority===CORE_PASS_MIGRATION_AUTHORITY&&co?.md.customer_publish_approved==='true'&&sha(co.raw)===t.source_hash&&sr,'Current source or parent changed: '+t.track);
  const old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(po.raw))),parentHash=sha(po.raw);
  need(old.track===t.track&&old.date===D&&old.revision===2&&old.formula_version===CORE_PASS_POLICY&&old.source_input_sha256===t.source_hash,'Parent identity');
  await verifyCsfPublishedRevision(env,old,po.raw,po.md,normalizePickTickets,assertTicketFloor);
  await assertCurrentProductParity(env,D,'Pick Tickets',old,sr.coupled_interests??{});
  const seq=old.sequences.slice(),indices=[];
  for(const r of t.rows){
   need(Number.isInteger(r.index)&&!indices.includes(r.index)&&equal(seq[r.index],r.before),'Exact reviewed sequence changed: '+t.track);
   need(sequencePost(D,old.post_times_by_race[String(r.before.start_race)])>Date.parse(stamp)+120000,'Sequence already started or imminent: '+t.track);
   verifyFinishedSequence(r.after,r.before);assertTicketFloor(r.after);seq[r.index]=r.after;indices.push(r.index);
  }
  const next=requireCustomerPickPwin(normalizePickTickets({...old,revision:3,sequences:seq})),raw=JSON.stringify(next),digest=sha(raw);
  const approval=JSON.stringify({schema_version:1,kind:REVIEW_1206_AUTHORITY,policy:CORE_PASS_POLICY,scope:'OWNER_AUTHORIZED_FOUR_SEQUENCE_REVIEW',date:D,track:t.track,revision:3,prior_revision:2,parent_sha256:parentHash,source_input_sha256:t.source_hash,customer_sha256:digest,published_at:stamp,updated_indices:indices,validation_status:'PRIVATE_REVIEW_AND_SOURCE_PARITY_PASS',private_output_sha256:packetHash,review:t.rows.map(r=>({index:r.index,reason:r.reason,explanation:r.explanation}))});
  const md={...po.md,revision:'3',content_sha256:digest,published_at:stamp,csf_revision_authority:REVIEW_1206_AUTHORITY,csf_approval_sha256:sha(approval),private_output_sha256:packetHash};
  add(csfParentKey(next,parentHash),po);add(csfApprovalKey(next,REVIEW_1206_AUTHORITY),obj(approval,{customer_publish_approved:'true',sha256:sha(approval)}));add(k,obj(raw,md));
  await verifyCsfPublishedRevision(env,next,raw,md,normalizePickTickets,assertTicketFloor);
 }
 const mr=JSON.stringify({date:D,policy:CORE_PASS_POLICY,packet_sha256:packetHash,tracks:3,reviewed_sequences:4,published_at:stamp});
 add(M,obj(mr,{customer_publish_approved:'true',sha256:sha(mr)}));
}
const issued=await readPublishedPickTicketCards(env,D),views=(await restoreDailyPickMenus(env,D,issued)).map(publicPick).filter(Boolean);
need(issued.length===9&&views.length===9&&issued.reduce((n,c)=>n+c.sequences.length,0)===98&&views.reduce((n,c)=>n+c.sequences.length,0)===98,'Full customer slate missing');
const counts={PLAY:0,CONDITIONAL:0,PASS:0};
for(const c of issued){
 const v=views.find(x=>x.track===c.track);need(v&&!v.last_published_reference&&!v.menu_restored_count&&!v.construction_hold_count,'Stale customer view');
 for(const [i,q] of c.sequences.entries()){
  const d=v.sequences[i];need(d?.tickets.length===1&&eq(q.tickets[0].legs,d.tickets[0].legs)&&q.tickets[0].total_cents===d.tickets[0].total_cents&&q.hit_rate_display===d.hit_rate_display&&q.play_status===d.play_status,'Missing customer ticket or arithmetic');counts[q.play_status]++;
 }
}
for(const t of packet.tracks){const c=issued.find(x=>x.track===t.track);need(c.revision===3,'Review revision absent');for(const r of t.rows)need(equal(c.sequences[r.index],r.after),'Review readback differs');}
need(counts.PLAY===16&&counts.CONDITIONAL===41&&counts.PASS===41,'Review classification inventory');
process.stdout.write(JSON.stringify({updates:out,tracks:9,sequences:98,count:counts}));
