// Private finished output only; receiver validates the exact complete issued slate.
import fs from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {CORE_PASS_POLICY,WHOLE_SEQUENCE_REVISION_POLICY,verifyWholeSequenceRevision} from '../src/pick-quality-gate.js';
import {WHOLE_1209_AUTHORITY,csfApprovalKey,csfParentKey,verifyCsfPublishedRevision} from '../src/pick-csf-revision.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {restoreDailyPickMenus} from '../src/pick-ticket-menu-completeness.js';
import {publicPick} from '../src/product-tab-content.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
globalThis.crypto??=webcrypto;
const {packet,objects,packetHash,stamp,verifyOnly=false}=JSON.parse(fs.readFileSync(0,'utf8'));
const D='2026-12-09',P='racing-intelligence/product-tabs/pick-tickets/'+D+'/',C='projections/dashboard/'+D+'/',S='pick-tickets/staging/'+D+'/revision-0001.json',F='projections/qa/'+D+'/staged-release.json';
const need=(ok,msg)=>{if(!ok)throw Error(msg)},sha=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),close=(a,b)=>Math.abs(a-b)<1e-10;
need(packet.schema_version===1&&packet.date===D&&packet.policy===WHOLE_SEQUENCE_REVISION_POLICY&&packet.scope==='OWNER_AUTHORIZED_FULL_SLATE_REPLACEMENT'&&packetHash==='412d98e16305ce55b2da3d1f81c0812a1519d843e066df0b81c91416594036e6'&&packet.tracks.length===9&&new Set(packet.tracks.map(t=>t.slug)).size===9&&packet.tracks.reduce((n,t)=>n+t.rows.length,0)===89,'Exact slate authority');
need(objects[S]?.md.stage_only==='true'&&sha(objects[S].raw)===objects[S].md.sha256&&sha(objects[F].raw)==='6dd3df8bb37e5cbfbb8b9e4287aef0fd0f59294558a18733be52a828fde36fcd','Immutable stage and manifest binding');
const stage=JSON.parse(objects[S].raw),manifest=JSON.parse(objects[F].raw);
need(stage.date===D&&stage.revision===1&&stage.prescratch===true&&Date.parse(stage.release_at)<=Date.now()&&stage.tracks.length===9&&manifest.race_date===D,'Stage identity');
const out={},obj=(raw,md)=>({raw,md}),add=(k,v)=>{out[k]=v;objects[k]=v;};
const file=k=>objects[k]?{customMetadata:objects[k].md,etag:sha(objects[k].raw),httpEtag:'"'+sha(objects[k].raw)+'"',text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),arrayBuffer:async()=>new TextEncoder().encode(objects[k].raw).buffer}:null;
const env={CARDS_BUCKET:{get:async k=>file(k),head:async k=>file(k),list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key,etag:sha(objects[key].raw)})),truncated:false})},STORE_DB:{}};
const menu=s=>[s.name,s.start_race,s.end_race,s.tickets[0].unit_cents];
const path=s=>s.tickets[0].legs.map(l=>l.programs);
const hit=s=>s.tickets[0].legs.reduce((h,l)=>h*l.programs.reduce((v,p)=>v+s.review_probabilities[String(l.race_number)][p],0)/100,1);
const issued=await readPublishedPickTicketCards(env,D);
need(issued.length===9&&issued.reduce((n,c)=>n+c.sequences.length,0)===89,'Issued parent slate absent');
if(!verifyOnly){
 for(const t of packet.tracks){
  const k=P+t.slug+'.json',co=objects[C+t.slug+'.json'],po=objects[k],sr=stage.tracks.find(x=>x.card.track===t.track);
  need(co?.md.customer_publish_approved==='true'&&po?.md.customer_publish_approved==='true'&&sha(co.raw)===t.source&&sr,'Current source changed: '+t.slug);
  const card=JSON.parse(co.raw),old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(po.raw))),parentHash=sha(po.raw);
  const read=issued.find(x=>x.track===t.track);
  need(read&&!read.last_published_reference&&read.revision===old.revision&&old.track===t.track&&card.track_name===t.track&&old.date===D&&card.race_date===D&&old.formula_version===CORE_PASS_POLICY&&old.source_input_sha256===t.source&&old.sequences.length===t.rows.length,'Issued parent identity '+t.slug);
  need(['tri_sha256','f4_sha256'].every(k=>/^[a-f0-9]{64}$/.test(t.source_receipts[k])&&card.model_receipts[k]===t.source_receipts[k]),'Scorer receipt changed '+t.slug);
  await assertCurrentProductParity(env,D,'Pick Tickets',old,sr.coupled_interests??{});
  const sequences=old.sequences.map((s,i)=>{
   const r=t.rows[i],o=s.tickets[0];
   need(eq(menu(s),r.menu)&&eq(path(s),r.prior_path)&&s.play_status===r.prior_status&&o.combinations===r.prior_N&&close(hit(s),r.prior_H),'Private reviewed parent differs '+t.slug+' '+i);
   const legs=o.legs.map((l,j)=>({race_number:l.race_number,programs:r.path[j]}));
   const N=legs.reduce((v,l)=>v*l.programs.length,1),H=legs.reduce((v,l)=>v*l.programs.reduce((m,p)=>m+s.review_probabilities[String(l.race_number)][p],0)/100,1),display=(100*H).toFixed(1)+'%';
   const next={...s,hit_rate_display:display,recommendation:'',tickets:[{...o,legs,combinations:N,total_cents:N*o.unit_cents,hit_rate_display:display,notes:''}]};
   const check=verifyWholeSequenceRevision(s,next);assertTicketFloor(next);
   need(check.N===r.N&&close(check.H,r.H)&&eq(check.floors,r.floors)&&close(check.objective_gain,r.gain),'Independent numerical review differs '+t.slug+' '+i);return next;
  });
  const next=requireCustomerPickPwin(normalizePickTickets({...old,revision:old.revision+1,publication_mode:'owner-approved-gpt',sequences})),raw=JSON.stringify(next),digest=sha(raw);
  const approval=JSON.stringify({schema_version:1,kind:WHOLE_1209_AUTHORITY,policy:WHOLE_SEQUENCE_REVISION_POLICY,scope:'OWNER_AUTHORIZED_FULL_SLATE_REPLACEMENT',date:D,track:t.track,revision:next.revision,prior_revision:old.revision,parent_sha256:parentHash,source_input_sha256:t.source,customer_sha256:digest,published_at:stamp,updated_indices:sequences.map((_,i)=>i),validation_status:'PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS',private_output_sha256:packetHash});
  const md={...po.md,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(next.revision),source_sha256:t.source,content_sha256:digest,published_at:stamp,csf_revision_authority:WHOLE_1209_AUTHORITY,csf_approval_sha256:sha(approval),csf_version:CORE_PASS_POLICY,private_output_sha256:packetHash};
  add(csfParentKey(next,parentHash),po);add(csfApprovalKey(next,WHOLE_1209_AUTHORITY),obj(approval,{customer_publish_approved:'true',sha256:sha(approval)}));add(k,obj(raw,md));
  await verifyCsfPublishedRevision(env,next,raw,md,normalizePickTickets,assertTicketFloor);
 }
}
const final=await readPublishedPickTicketCards(env,D),views=(await restoreDailyPickMenus(env,D,final)).map(publicPick).filter(Boolean);
need(final.length===9&&views.length===9&&final.reduce((n,c)=>n+c.sequences.length,0)===89&&views.reduce((n,c)=>n+c.sequences.length,0)===89,'Full customer slate missing');
let counts={PLAY:0,CONDITIONAL:0,PASS:0},narrowed=0,priorCost=0,currentCost=0;
for(const t of packet.tracks){
 const c=final.find(c=>c.track===t.track),v=views.find(v=>v.track===t.track);need(c&&v&&!c.last_published_reference&&!v.last_published_reference&&!v.menu_restored_count&&!v.construction_hold_count&&!v.reference_rebuilt_count,'Stale customer view '+t.slug);
 for(const [i,q] of c.sequences.entries()){
  const r=t.rows[i],d=v.sequences[i];need(!d.historical_reference&&eq(path(q),r.path)&&eq(path(d),r.path)&&q.tickets[0].combinations===r.N&&q.tickets[0].total_cents===r.N*r.menu[3]&&d.tickets[0].total_cents===q.tickets[0].total_cents&&q.hit_rate_display===d.hit_rate_display&&q.play_status===r.prior_status&&d.play_status===q.play_status,'Customer ticket differs '+t.slug+' '+i);
  counts[q.play_status]++;narrowed+=Number(r.N<r.prior_N);priorCost+=r.prior_N*r.menu[3];currentCost+=r.N*r.menu[3];
 }
}
need(narrowed===27&&priorCost===191400&&currentCost===147220,'Full slate arithmetic');
process.stdout.write(JSON.stringify({updates:out,tracks:9,sequences:89,narrowed,priorCost,currentCost,counts}));
