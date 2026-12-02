import fs from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {assertCurrentProductParity,trackKey} from '../src/production-parity.js';
import {constructProductionCard} from '../src/pick-tickets-v34.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {CSF_REVISION_AUTHORITY,csfApprovalKey,csfParentKey,sequencePost,verifyCsfRevisionShape} from '../src/pick-csf-revision.js';
globalThis.crypto??=webcrypto;
const x=JSON.parse(fs.readFileSync(0,'utf8')),D=x.date,m=new Map(Object.entries(x.objects)),sha=s=>createHash('sha256').update(s).digest('hex'),need=(v,msg)=>{if(!v)throw Error(msg)};
const obj=k=>{const v=m.get(k);return v?{text:async()=>v.raw,json:async()=>JSON.parse(v.raw),customMetadata:v.meta,etag:sha(v.raw),httpEtag:'"'+sha(v.raw)+'"'}:null};
const env={CARDS_BUCKET:{get:async k=>obj(k),head:async k=>obj(k),list:async({prefix=''})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key,etag:sha(m.get(key).raw)})),truncated:false})}};
const prefix='racing-intelligence/product-tabs/pick-tickets/'+D+'/',priorCards=await readPublishedPickTicketCards(env,D),result=[],holds=[];
for(const key of [...m.keys()].filter(k=>k.startsWith(prefix)&&/^[-a-z0-9]+\.json$/.test(k.slice(prefix.length)))){
 const old=m.get(key),raw=JSON.parse(old.raw),slug=trackKey(raw.track);
 try{
  if(old.meta.csf_revision_authority===CSF_REVISION_AUTHORITY){result.push({track:raw.track,slug,state:'ALREADY_MIGRATED'});continue;}
  const visible=priorCards.find(c=>c.track===raw.track);
  need(visible&&visible.revision===raw.revision&&!visible.last_published_reference,'Prior customer edition not current');
  const prior=requireCustomerPickPwin(normalizePickTickets(raw)),ck='projections/dashboard/'+D+'/'+slug+'.json',c=m.get(ck);
  need(c&&sha(c.raw)===prior.source_input_sha256,'Current canonical source differs');
  await assertCurrentProductParity({...env,STORE_DB:{}},D,'Pick Tickets',prior);
  const active=prior.sequences.map((s,i)=>({i,t:sequencePost(D,prior.post_times_by_race?.[String(s.start_race)])}));
  need(active.every(v=>Number.isFinite(v.t)),'Missing sequence post time');
  const selected=active.filter(v=>v.t>Date.parse(x.now)+120000).map(v=>v.i),chosen=new Set(selected);
  if(!selected.length){result.push({track:raw.track,slug,state:'ALL_STARTED',sequences:prior.sequences.length});continue;}
  // Use the actual racing date with the explicitly approved construction version.
  const rebuilt=constructProductionCard(prior.sequences,{date:D,csfVersion:'CSF-1.2',mode:'fresh'});
  const sequences=prior.sequences.map((s,i)=>{
   if(!chosen.has(i))return s;
   const v=rebuilt[i];need(v.audit.version==='CSF-1.2','Wrong construction version');
   const next={...v.sequence,race_fields:s.race_fields,review_probabilities:s.review_probabilities};assertTicketFloor(next);return next;
  });
  const card=requireCustomerPickPwin(normalizePickTickets({...prior,revision:prior.revision+1,publication_mode:'owner-approved-gpt',sequences})),body=JSON.stringify(card);
  const a={kind:CSF_REVISION_AUTHORITY,date:D,track:card.track,revision:card.revision,source_input_sha256:card.source_input_sha256,parent_sha256:sha(old.raw),customer_sha256:sha(body),published_at:x.now,updated_indices:selected,prior_revision:prior.revision,policy:'CSF-1.2',engineering_commit:'9b3be9b01963818f19776ece15b6bc1280af2774',audit:selected.map(i=>({i,...rebuilt[i].audit}))};
  verifyCsfRevisionShape(prior,card,a);const ar=JSON.stringify(a),ak=csfApprovalKey(card),pk=csfParentKey(card,a.parent_sha256);
  const md={...old.meta,customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(card.revision),content_sha256:sha(body),source_sha256:card.source_input_sha256,published_at:x.now,csf_revision_authority:CSF_REVISION_AUTHORITY,csf_version:'CSF-1.2',csf_approval_sha256:sha(ar)};
  delete md.construction_approval_sha256;
  const proposed={raw:body,meta:md},approval={raw:ar,meta:{customer_publish_approved:'true',sha256:sha(ar)}};
  m.set(pk,old);m.set(ak,approval);m.set(key,proposed);
  try{
   const read=(await readPublishedPickTicketCards(env,D)).find(c=>c.track===card.track);
   need(read&&read.revision===card.revision&&!read.last_published_reference,'Revised customer reader rejected');
  }catch(e){m.set(key,old);m.delete(ak);m.delete(pk);throw e;}
  result.push({track:card.track,slug,state:'READY',key,parentKey:pk,approvalKey:ak,proposed,approval,sourceKey:ck,sourceHash:sha(c.raw),priorHash:sha(old.raw),cutoff_ms:Math.min(...active.filter(v=>chosen.has(v.i)).map(v=>v.t))-120000,eligible:selected.length,started:prior.sequences.length-selected.length,changed:selected.filter(i=>JSON.stringify(prior.sequences[i])!==JSON.stringify(card.sequences[i])).length,flex:selected.filter(i=>rebuilt[i].audit.budget_flex_used).length});
 }catch(e){holds.push({track:raw.track,reason:String(e.message).slice(0,180)});}
}
process.stdout.write(JSON.stringify({results:result,holds}));
