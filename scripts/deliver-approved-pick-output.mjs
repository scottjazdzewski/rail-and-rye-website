// Deliver precomputed, privately approved customer outputs; no construction engine here.
import fs from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {assertCurrentProductParity,trackKey} from '../src/production-parity.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {CSF_PRIVATE_OUTPUT_AUTHORITY,csfApprovalKey,csfParentKey,sequencePost,verifyCsfRevisionShape} from '../src/pick-csf-revision.js';
globalThis.crypto??=webcrypto;
const x=JSON.parse(fs.readFileSync(0,'utf8')),D=x.packet.date,m=new Map(Object.entries(x.objects)),sha=s=>createHash('sha256').update(s).digest('hex'),need=(v,c)=>{if(!v)throw Error(c)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const obj=k=>{const v=m.get(k);return v?{text:async()=>v.raw,json:async()=>JSON.parse(v.raw),customMetadata:v.meta,etag:sha(v.raw),httpEtag:'"'+sha(v.raw)+'"'}:null;};
const env={CARDS_BUCKET:{get:async k=>obj(k),head:async k=>obj(k),list:async({prefix=''})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key,etag:sha(m.get(key).raw)})),truncated:false})},STORE_DB:{}};
const compact=s=>({name:s.name,start:s.start_race,end:s.end_race,status:s.play_status,hit:s.hit_rate_display,unit:s.tickets[0].unit_cents,cost:s.tickets[0].total_cents,combos:s.tickets[0].combinations,legs:s.tickets[0].legs});
const results=[],holds=[];
need(x.packet.schema_version===1&&x.packet.product==='pick_ticket_revision'&&x.packet.policy==='CSF-1.4'&&x.packet.tracks.length===10&&x.packet.tracks.reduce((n,t)=>n+t.next.length,0)===102,'PACKET_INVENTORY');
const prefix='racing-intelligence/product-tabs/pick-tickets/'+D+'/';
const visible=await readPublishedPickTicketCards(env,D);
for(const t of x.packet.tracks){
 const slug=trackKey(t.track),key=prefix+slug+'.json',ck='projections/dashboard/'+D+'/'+slug+'.json',noticeKey='projections/qa/'+D+'/final-fields/'+slug+'.json';
 try{
  const old=m.get(key),c=m.get(ck);need(old&&c&&old.meta.customer_publish_approved==='true'&&c.meta.customer_publish_approved==='true','MISSING_APPROVED_PARENT');
  need(!m.has(noticeKey),'NEW_NOTICE_OR_FINAL_FIELD');
  const prior=requireCustomerPickPwin(normalizePickTickets(JSON.parse(old.raw)));
  need(prior.track===t.track&&prior.date===D&&prior.status==='initial_current'&&prior.source_input_sha256===t.source_hash&&sha(c.raw)===t.source_hash,'CANONICAL_SOURCE_CHANGED');
  need(old.meta.content_sha256===sha(old.raw),'PARENT_CHECKSUM');
  const vc=visible.find(v=>v.track===t.track);need(vc&&vc.revision===prior.revision&&!vc.last_published_reference,'PRIOR_READER_NOT_CURRENT');
  await assertCurrentProductParity(env,D,'Pick Tickets',prior);
  need(t.old.length===prior.sequences.length&&t.next.length===prior.sequences.length,'MENU_INVENTORY');
  if(old.meta.csf_revision_authority===CSF_PRIVATE_OUTPUT_AUTHORITY&&old.meta.private_output_sha256===x.packet_hash){results.push({track:t.track,state:'ALREADY_PUBLISHED',sequences:prior.sequences.length,changed:0});continue;}
  const selected=[],cutoffs=[];
  const sequences=prior.sequences.map((s,i)=>{
   const a=t.old[i],b=t.next[i];need(s.tickets.length===1&&eq(compact(s),a),'PARENT_TICKET_CHANGED');
   need(a.name===b.name&&a.start===b.start&&a.end===b.end&&a.unit===b.unit,'OUTPUT_MENU_CHANGED');
   const time=sequencePost(D,prior.post_times_by_race?.[String(s.start_race)]);need(Number.isFinite(time),'MISSING_POST_TIME');
   if(eq(a,b)||time<=Date.parse(x.now)+120000)return s;
   need(a.status!=='PASS'||b.status==='PASS','PASS_PROMOTED');
   const out={...s,play_status:b.status,hit_rate_display:b.hit,recommendation:'',tickets:[{...s.tickets[0],combinations:b.combos,total_cents:b.cost,legs:b.legs,hit_rate_display:b.hit,notes:''}]};
   assertTicketFloor(out);selected.push(i);cutoffs.push(time-120000);return out;
  });
  if(!selected.length){results.push({track:t.track,state:'UNCHANGED_OR_STARTED',sequences:prior.sequences.length,changed:0});continue;}
  const card=requireCustomerPickPwin(normalizePickTickets({...prior,revision:prior.revision+1,publication_mode:'owner-approved-gpt',sequences}));
  const body=JSON.stringify(card),approval={kind:CSF_PRIVATE_OUTPUT_AUTHORITY,date:D,track:card.track,revision:card.revision,source_input_sha256:t.source_hash,parent_sha256:sha(old.raw),customer_sha256:sha(body),published_at:x.now,updated_indices:selected,prior_revision:prior.revision,policy:'CSF-1.4',validation_status:'PRIVATE_REPLAY_AND_SOURCE_PARITY_PASS',private_output_sha256:x.packet_hash};
  verifyCsfRevisionShape(prior,card,approval);const ar=JSON.stringify(approval),ak=csfApprovalKey(card,CSF_PRIVATE_OUTPUT_AUTHORITY),pk=csfParentKey(card,approval.parent_sha256);
  const md={...old.meta,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(card.revision),content_sha256:sha(body),source_sha256:t.source_hash,published_at:x.now,csf_revision_authority:CSF_PRIVATE_OUTPUT_AUTHORITY,csf_version:'CSF-1.4',csf_approval_sha256:sha(ar),private_output_sha256:x.packet_hash};
  delete md.construction_approval_sha256;
  const proposed={raw:body,meta:md},ap={raw:ar,meta:{customer_publish_approved:'true',sha256:sha(ar)}};
  m.set(pk,old);m.set(ak,ap);m.set(key,proposed);
  try{
   const read=(await readPublishedPickTicketCards(env,D)).find(c=>c.track===card.track);
   need(read&&read.revision===card.revision&&!read.last_published_reference,'REVISED_READER_REJECTED');
  }catch(e){m.set(key,old);m.delete(ak);m.delete(pk);throw e;}
  results.push({track:t.track,state:'READY',key,sourceKey:ck,noticeKey,sourceHash:t.source_hash,parentKey:pk,approvalKey:ak,proposed,approval:ap,priorHash:sha(old.raw),cutoff_ms:Math.min(...cutoffs),sequences:prior.sequences.length,changed:selected.length});
 }catch(e){holds.push({track:t.track,reason:/^[A-Z0-9_]+$/.test(String(e.message))?e.message:'PRIVATE_VALIDATION_HOLD'});}
}
process.stdout.write(JSON.stringify({results,holds}));
