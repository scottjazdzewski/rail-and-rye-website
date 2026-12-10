// Exact three-track construction-only revision; complete issued fields remain authoritative.
import fs from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {CORE_PASS_POLICY} from '../src/pick-quality-gate.js';
import {CT_AUTH as BALANCE_1209_AUTHORITY,CT_POLICY as BALANCE_1209_POLICY,CT_PIN as BALANCE_1209_PACKET,verifyCT as verifyBalance1209} from '../src/pick-ct-core-review-1209.js';
const balance1209Tracks={'Charles Town':11};
import {csfApprovalKey,csfParentKey,verifyCsfPublishedRevision} from '../src/pick-csf-revision.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {restoreDailyPickMenus} from '../src/pick-ticket-menu-completeness.js';
import {publicPick} from '../src/product-tab-content.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
globalThis.crypto??=webcrypto;
const {packet,objects,packetHash,stamp,verifyOnly=false}=JSON.parse(fs.readFileSync(0,'utf8'));
const D='2026-12-09',P='racing-intelligence/product-tabs/pick-tickets/'+D+'/',C='projections/dashboard/'+D+'/',S='pick-tickets/staging/'+D+'/revision-0001.json',F='projections/qa/'+D+'/staged-release.json';
const need=(ok,msg)=>{if(!ok)throw Error(msg)},sha=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),close=(a,b)=>Math.abs(a-b)<1e-10;
need(packet.schema_version===1&&packet.date===D&&packet.policy===BALANCE_1209_POLICY&&packet.scope==='OWNER_AUTHORIZED_CHARLES_TOWN_REPLACEMENT'&&packetHash===BALANCE_1209_PACKET&&packet.tracks.length===1&&new Set(packet.tracks.map(t=>t.track)).size===1&&packet.tracks.every(t=>balance1209Tracks[t.track]===t.rows.length)&&packet.tracks.reduce((n,t)=>n+t.rows.length,0)===11,'Exact three-track authority');
need(objects[S]?.md.stage_only==='true'&&sha(objects[S].raw)===objects[S].md.sha256&&sha(objects[F].raw)==='6dd3df8bb37e5cbfbb8b9e4287aef0fd0f59294558a18733be52a828fde36fcd','Immutable stage and manifest binding');
const stage=JSON.parse(objects[S].raw),manifest=JSON.parse(objects[F].raw);
need(stage.date===D&&stage.revision===1&&stage.prescratch===true&&Date.parse(stage.release_at)<=Date.now()&&stage.tracks.length===9&&manifest.race_date===D,'Stage identity');
const out={},obj=(raw,md)=>({raw,md}),add=(k,v)=>{out[k]=v;objects[k]=v;};
const file=k=>objects[k]?{customMetadata:objects[k].md,etag:sha(objects[k].raw),httpEtag:'"'+sha(objects[k].raw)+'"',text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),arrayBuffer:async()=>new TextEncoder().encode(objects[k].raw).buffer}:null;
const env={CARDS_BUCKET:{get:async k=>file(k),head:async k=>file(k),list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key,etag:sha(objects[key].raw)})),truncated:false})},STORE_DB:{}};
const menu=s=>[s.name,s.start_race,s.end_race,s.tickets[0].unit_cents],path=s=>s.tickets[0].legs.map(l=>l.programs),hit=s=>s.tickets[0].legs.reduce((h,l)=>h*l.programs.reduce((v,p)=>v+s.review_probabilities[String(l.race_number)][p],0)/100,1);
const wanted=new Set(packet.tracks.map(t=>t.track));
const issued=(await readPublishedPickTicketCards(env,D)).filter(c=>wanted.has(c.track));
need(issued.length===1&&issued.reduce((n,c)=>n+c.sequences.length,0)===11,'Issued parent inventory');
if(!verifyOnly){
 for(const t of packet.tracks){
  const k=P+t.slug+'.json',co=objects[C+t.slug+'.json'],po=objects[k],sr=stage.tracks.find(x=>x.card.track===t.track);
  need(co?.md.customer_publish_approved==='true'&&po?.md.customer_publish_approved==='true'&&sha(co.raw)===t.source&&sr,'Current source changed: '+t.slug);
  const card=JSON.parse(co.raw),old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(po.raw))),parentHash=sha(po.raw),read=issued.find(x=>x.track===t.track);
  need(read&&!read.last_published_reference&&read.revision===old.revision&&old.track===t.track&&card.track_name===t.track&&old.date===D&&card.race_date===D&&old.formula_version===CORE_PASS_POLICY&&old.source_input_sha256===t.source&&old.sequences.length===t.rows.length,'Issued parent identity '+t.slug);
  await assertCurrentProductParity(env,D,'Pick Tickets',old,sr.coupled_interests??{});
  const sequences=old.sequences.map((s,i)=>{
   const r=t.rows[i],o=s.tickets[0];
   need(eq(menu(s),r.menu)&&eq(path(s),r.prior_path)&&s.play_status===r.status&&o.combinations===r.prior_N&&close(hit(s),r.prior_H),'Private reviewed parent differs '+t.slug+' '+i);
   const legs=o.legs.map((l,j)=>({race_number:l.race_number,programs:r.path[j]})),N=legs.reduce((v,l)=>v*l.programs.length,1),H=legs.reduce((v,l)=>v*l.programs.reduce((m,p)=>m+s.review_probabilities[String(l.race_number)][p],0)/100,1),display=(100*H).toFixed(1)+'%';
   const next=r.reason==='OWNER_CORE_TAIL_TRIM'?{...s,hit_rate_display:display,tickets:[{...o,legs,combinations:N,total_cents:N*o.unit_cents,hit_rate_display:display}]}:s;
   verifyBalance1209(s,next,r);assertTicketFloor(next);return next;
  });
  const next=requireCustomerPickPwin(normalizePickTickets({...old,revision:old.revision+1,publication_mode:'owner-approved-gpt',sequences})),raw=JSON.stringify(next),digest=sha(raw);
  const approval=JSON.stringify({schema_version:1,kind:BALANCE_1209_AUTHORITY,policy:BALANCE_1209_POLICY,scope:'OWNER_AUTHORIZED_CHARLES_TOWN_REPLACEMENT',date:D,track:t.track,revision:next.revision,prior_revision:old.revision,parent_sha256:parentHash,source_input_sha256:t.source,customer_sha256:digest,published_at:stamp,updated_indices:sequences.map((_,i)=>i),validation_status:'PRIVATE_BALANCE_REVIEW_AND_SOURCE_PARITY_PASS',private_output_sha256:packetHash,review:t.rows});
  const md={...po.md,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(next.revision),source_sha256:t.source,content_sha256:digest,published_at:stamp,csf_revision_authority:BALANCE_1209_AUTHORITY,csf_approval_sha256:sha(approval),csf_version:CORE_PASS_POLICY,private_output_sha256:packetHash};
  add(csfParentKey(next,parentHash),po);add(csfApprovalKey(next,BALANCE_1209_AUTHORITY),obj(approval,{customer_publish_approved:'true',sha256:sha(approval)}));add(k,obj(raw,md));
  await verifyCsfPublishedRevision(env,next,raw,md,normalizePickTickets,assertTicketFloor);
 }
}
const final=(await readPublishedPickTicketCards(env,D)).filter(c=>wanted.has(c.track)),views=(await restoreDailyPickMenus(env,D,final)).map(publicPick).filter(c=>c&&wanted.has(c.track));
need(final.length===1&&views.length===1&&final.reduce((n,c)=>n+c.sequences.length,0)===11&&views.reduce((n,c)=>n+c.sequences.length,0)===11,'Three-track customer inventory missing');
let changed=0,coreExceptions=0,priorCost=0,currentCost=0;
for(const t of packet.tracks){
 const c=final.find(c=>c.track===t.track),v=views.find(v=>v.track===t.track);need(c&&v&&!c.last_published_reference&&!v.last_published_reference&&!v.menu_restored_count&&!v.construction_hold_count&&!v.reference_rebuilt_count,'Stale customer view '+t.slug);
 const po=objects[P+t.slug+'.json'];need(po.md.csf_revision_authority===BALANCE_1209_AUTHORITY,'Incorrect published authority');
 for(const [i,q] of c.sequences.entries()){
  const r=t.rows[i],d=v.sequences[i];need(!d.historical_reference&&eq(path(q),r.path)&&eq(path(d),r.path)&&q.tickets[0].combinations===r.N&&q.tickets[0].total_cents===r.N*r.menu[3]&&d.tickets[0].total_cents===q.tickets[0].total_cents&&q.hit_rate_display===d.hit_rate_display&&q.play_status===r.status&&d.play_status===q.play_status,'Customer ticket differs '+t.slug+' '+i);
  changed+=Number(r.reason==='OWNER_CORE_TAIL_TRIM');priorCost+=r.prior_N*r.menu[3];currentCost+=r.N*r.menu[3];
 }
}
need(changed===3&&coreExceptions===0&&priorCost-currentCost===500,'Three-track review totals');
process.stdout.write(JSON.stringify({updates:out,tracks:1,sequences:11,changed,coreExceptions,priorCost,currentCost}));
