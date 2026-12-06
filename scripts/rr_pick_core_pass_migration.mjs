// Finished customer revision only. All source and finished-field checks precede writes.
import fs from 'node:fs';import {webcrypto,createHash} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {CORE_PASS_POLICY,verifyQualityTrack} from '../src/pick-quality-gate.js';
import {CORE_PASS_MIGRATION_AUTHORITY,csfApprovalKey,csfParentKey,verifyCsfPublishedRevision} from '../src/pick-csf-revision.js';
import {verifyFinishedSequence} from '../src/finished-pick-delivery.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {restoreDailyPickMenus} from '../src/pick-ticket-menu-completeness.js';
import {publicPick} from '../src/product-tab-content.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
globalThis.crypto??=webcrypto;
const {packet,objects,packetHash,stamp,verifyOnly=false}=JSON.parse(fs.readFileSync(0,'utf8'));
const D='2026-12-06',P='racing-intelligence/product-tabs/pick-tickets/'+D+'/',C='projections/dashboard/'+D+'/',M='pick-tickets/construction-policy/'+D+'/rr-pick-core-pass.json',S='pick-tickets/staging/'+D+'/revision-0001.json',F='projections/qa/'+D+'/staged-release.json';
const need=(ok,msg)=>{if(!ok)throw Error(msg)},sha=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),rank={PASS:0,CONDITIONAL:1,PLAY:2};
need(packet.schema_version===1&&packet.date===D&&packet.policy===CORE_PASS_POLICY&&packet.mode==='owner_authorized_full_slate_replacement'&&packet.tracks.length===9&&new Set(packet.tracks.map(t=>t.slug)).size===9&&packet.tracks.reduce((n,t)=>n+t.labels.length,0)===98,'Exact slate authority');
need(objects[S]?.md.stage_only==='true'&&objects[S].md.sha256===packet.stage_sha256&&sha(objects[S].raw)===packet.stage_sha256&&objects[F]?.md.customer_publish_approved==='true'&&sha(objects[F].raw)===packet.manifest_sha256,'Immutable stage binding');
const stage=JSON.parse(objects[S].raw),manifest=JSON.parse(objects[F].raw);
need(stage.date===D&&stage.revision===1&&stage.prescratch===true&&Date.parse(stage.release_at)<=Date.now()&&stage.tracks.length===9&&manifest.race_date===D,'Stage identity');
const out={},obj=(raw,md)=>({raw,md}),add=(k,v)=>{out[k]=v;objects[k]=v;};
const env={CARDS_BUCKET:{get:async k=>objects[k]?{customMetadata:objects[k].md,text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),arrayBuffer:async()=>new TextEncoder().encode(objects[k].raw).buffer}:null,list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})},STORE_DB:{}};
if(!verifyOnly){
 for(const t of packet.tracks){
  const k=P+t.slug+'.json',co=objects[C+t.slug+'.json'],po=objects[k],sr=stage.tracks.find(x=>x.card.track===t.track);
  need(co?.md.customer_publish_approved==='true'&&po?.md.customer_publish_approved==='true'&&sha(co.raw)===t.source&&sr,'Current source changed: '+t.slug);
  const card=JSON.parse(co.raw),old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(po.raw))),initial=requireCustomerPickPwin(normalizePickTickets(sr.card)),parentHash=sha(po.raw);
  need(old.track===t.track&&card.track_name===t.track&&old.date===D&&card.race_date===D&&old.source_input_sha256===t.source&&old.sequences.length===t.labels.length&&old.revision===1&&eq(old,initial)&&po.md.initial_stage_sha256===packet.stage_sha256,'Current parent is not exact morning edition: '+t.slug);
  need(['tri_sha256','f4_sha256'].every(k=>/^[a-f0-9]{64}$/.test(t.source_receipts[k])&&card.model_receipts[k]===t.source_receipts[k]),'Scorer receipt changed');
  await assertCurrentProductParity(env,D,'Pick Tickets',old,sr.coupled_interests??{});
  need(t.picks.length===old.sequences.length,'Full selection inventory');
  const sequences=old.sequences.map((s,i)=>{
   const o=s.tickets[0],legs=o.legs.map((l,j)=>({race_number:l.race_number,programs:t.picks[i][j]}));
   need(legs.every(l=>Array.isArray(l.programs)&&l.programs.length),'Missing finished race picks');
   const n=legs.reduce((v,l)=>v*l.programs.length,1),h=legs.reduce((v,l)=>v*l.programs.reduce((m,p)=>m+s.review_probabilities[String(l.race_number)][p],0)/100,1),hit=(100*h).toFixed(1)+'%';
   const next={...s,play_status:t.labels[i],hit_rate_display:hit,recommendation:'',tickets:[{...o,legs,combinations:n,total_cents:n*o.unit_cents,hit_rate_display:hit,notes:''}]};
   need(rank[next.play_status]<=rank[s.play_status],'Status promotion versus morning authority');verifyFinishedSequence(next,s);assertTicketFloor(next);return next;
  });
  verifyQualityTrack(sequences,t.audit,CORE_PASS_POLICY);
  const next=requireCustomerPickPwin(normalizePickTickets({...old,revision:old.revision+1,formula_version:CORE_PASS_POLICY,publication_mode:'owner-approved-gpt',sequences})),raw=JSON.stringify(next),digest=sha(raw);
  const approval=JSON.stringify({schema_version:1,kind:CORE_PASS_MIGRATION_AUTHORITY,policy:CORE_PASS_POLICY,scope:'OWNER_AUTHORIZED_FULL_SLATE_REPLACEMENT',date:D,track:t.track,revision:next.revision,prior_revision:old.revision,parent_sha256:parentHash,source_input_sha256:t.source,customer_sha256:digest,published_at:stamp,updated_indices:sequences.map((_,i)=>i),validation_status:'PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS',quality_audit_status:'PASS',quality_audit_sha256:sha(JSON.stringify(t.audit)),private_output_sha256:packetHash});
  const md={...po.md,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(next.revision),source_sha256:t.source,content_sha256:digest,published_at:stamp,csf_revision_authority:CORE_PASS_MIGRATION_AUTHORITY,csf_approval_sha256:sha(approval),csf_version:CORE_PASS_POLICY,private_output_sha256:packetHash};
  add(csfParentKey(next,parentHash),po);add(csfApprovalKey(next,CORE_PASS_MIGRATION_AUTHORITY),obj(approval,{customer_publish_approved:'true',sha256:sha(approval)}));add(k,obj(raw,md));
  await verifyCsfPublishedRevision(env,next,raw,md,normalizePickTickets,assertTicketFloor);
 }
 const mr=JSON.stringify({date:D,policy:CORE_PASS_POLICY,packet_sha256:packetHash,tracks:9,sequences:98,published_at:stamp});
 add(M,obj(mr,{customer_publish_approved:'true',sha256:sha(mr)}));
}
const issued=await readPublishedPickTicketCards(env,D),views=(await restoreDailyPickMenus(env,D,issued)).map(publicPick).filter(Boolean);
need(issued.length===9&&views.length===9&&issued.reduce((n,c)=>n+c.sequences.length,0)===98&&views.reduce((n,c)=>n+c.sequences.length,0)===98,'Customer reader slate missing');
let count={PLAY:0,CONDITIONAL:0,PASS:0},overlaps=0;
for(const t of packet.tracks){
 const c=issued.find(c=>c.track===t.track),v=views.find(v=>v.track===t.track);
 need(c?.formula_version===CORE_PASS_POLICY&&!c.last_published_reference&&!v?.last_published_reference&&!v?.menu_restored_count&&!v?.construction_hold_count&&!v?.reference_rebuilt_count,'Unexpected stale edition: '+t.slug);
 verifyQualityTrack(c.sequences,t.audit,CORE_PASS_POLICY);const seen={};
 for(const [i,q] of c.sequences.entries()){
  const display=v.sequences[i];need(!display.historical_reference&&q.play_status===t.labels[i]&&display.play_status===q.play_status,'Display mismatch: '+t.slug);
  need(display.tickets.length===1&&eq(q.tickets[0].legs,display.tickets[0].legs)&&display.tickets[0].combinations===q.tickets[0].combinations&&display.tickets[0].total_cents===q.tickets[0].total_cents&&display.hit_rate_display===q.hit_rate_display,'Customer ticket missing or differs');
  if(q.play_status==='PASS')need(display.recommendation.includes('not recommended'),'PASS reference label missing');
  count[q.play_status]++;
  for(const [j,l] of q.tickets[0].legs.entries()){need(eq(l.programs,t.picks[i][j]),'Finished selection mismatch');overlaps+=seen[l.race_number]||0;seen[l.race_number]=(seen[l.race_number]||0)+1;}
 }
}
need(count.PLAY===16&&count.CONDITIONAL===42&&count.PASS===40,'Status counts');
process.stdout.write(JSON.stringify({updates:out,tracks:9,sequences:98,overlaps,count}));
