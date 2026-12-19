import {prepareNativeScratchPick} from './native-pick-scratch-stage.mjs';
import {customerReference} from '../src/native-minimum-pick.js';
import {acceptCompetitiveScratch,COMPETITIVE_SCRATCH_SCOPE,COMPETITIVE_SCRATCH_POLICY} from '../src/pick-competitive-scratch.js';
import {sequenceRaceNumbers,sequenceMenu,sequenceKey} from '../src/pick-sequence-legs.js';
import {PICK_QUALITY_POLICY,CORE_PASS_POLICY,isPickQualityPolicy,qualityPolicyForDate,requiresPickQuality,verifyQualityTrack,verifyReasonablenessTrack,WHOLE_SEQUENCE_REVISION_POLICY,verifyWholeSequenceRevision,verifyFinalPickRelease,requiresFinalTicketReview,FINAL_PICK_REVIEW_POLICY} from '../src/pick-quality-gate.js';
import fs from 'node:fs';
import {approvedPickStageForTrack} from '../src/pick-stage-sources.js';
import {certifiedSameState,insightForRace} from '../src/race-day-pulse.js';
import {createHash,webcrypto} from 'node:crypto';
import {indexCanonical,auditPick,requireParity,assertCurrentProductParity} from '../src/production-parity.js';
import {verifyFinalFieldReceipt,verifyPickAgainstFinalField,requireFinalPickField} from '../src/pick-final-field-gate.js';
import {requireSSRERelease} from '../src/ssre-release-gate.js';
import {verifyCertifiedScratchFinalTrack} from '../src/f4-exotics.js';
import {readMemberProjectionCards} from '../src/projections.js';
import {requireProductionPurses,requireProductionStakesNames} from '../src/projection-race-information.js';
import {PICK_V34_ENGINE} from '../src/pick-tickets-v34.js';
import {acceptFinishedPickTrack,FINISHED_PICK_AUTHORITY,RR_PICK_FINISHED_AUTHORITY} from '../src/finished-pick-delivery.js';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
globalThis.crypto??=webcrypto;
const x=JSON.parse(fs.readFileSync(0,'utf8')),p=x.package,D=p.date,slug=p.slug,name=p.track;
const sha=s=>createHash('sha256').update(s).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const m=new Map(Object.entries(x.objects)),out={};const obj=k=>{const v=m.get(k);return v?{text:async()=>v.raw,json:async()=>JSON.parse(v.raw),arrayBuffer:async()=>new TextEncoder().encode(v.raw).buffer,customMetadata:v.meta,etag:sha(v.raw),httpEtag:'"'+sha(v.raw)+'"'}:null};
const b={get:async k=>obj(k),head:async k=>obj(k),list:async({prefix=''})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key,etag:sha(m.get(key).raw)})),truncated:false}),put:async(k,v,o)=>m.set(k,{raw:typeof v==='string'?v:new TextDecoder().decode(v),meta:o.customMetadata||{}})};
const env={CARDS_BUCKET:b},save=(k,raw,meta)=>{const v={raw,meta};m.set(k,v);out[k]=v;};
const ck='projections/dashboard/'+D+'/'+slug+'.json',fk='projections/f4-ordered/'+D+'/'+slug+'.json',qk='projections/qa/'+D+'/final-fields/'+slug+'.json',pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/'+slug+'.json';
const card=JSON.parse(m.get(ck).raw),model=JSON.parse(m.get(fk).raw),proof=JSON.parse(m.get(qk).raw);
need(card.track_name===name&&card.races.length===proof.ssre.races&&card.races.reduce((n,r)=>n+r.entries.length,0)===proof.ssre.active_runners&&card.races.reduce((n,r)=>n+r.scratches.length,0)===p.notice.scratches.length,'Exact field scope');
need(sha(m.get(ck).raw)===proof.dashboard_sha256&&sha(m.get(fk).raw)===proof.ordered_sha256,'Exact final field checksum');
const field=verifyFinalFieldReceipt(proof,card,model);requireSSRERelease(proof,card,model);need(verifyCertifiedScratchFinalTrack(card,model),'Certified F4');
if(p.native_pick_revision){
 need(proof.native_source_authority?.status==='VERIFIED_NATIVE_SOURCE_DERIVED_ROSTER'&&card.source_metadata_kind==='RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1'&&card.official_entry_verified===false&&m.get(ck).meta.source_scope==='OWNER_TIMEFORM_NATIVE_CORE_V1','Native source authority required');
 // Existing owner-approved native source policy displays unavailable purse and
 // unverified printed zone; the receiver checked all original facts unchanged.
}else{requireProductionPurses(card);requireProductionStakesNames(card);}
const paired=await certifiedSameState(env,card,obj(ck),D,Date.parse(x.now));
need(paired,'Actual Pulse same-state receipt gate');
const pulseCount=card.races.filter(r=>insightForRace(D,name,paired.original.races.find(v=>v.race_number===r.race_number),r,x.now,proof.dashboard_sha256,true)).length;

const member=(await readMemberProjectionCards(env,[{id:'mvr-qa',category:'Race Cards',race_date:D,track:name}])).filter(v=>v.product_id==='mvr-qa'&&v.card.track_name===name&&v.race_date===D);
need(member.length===1&&member[0].card.races.length===proof.ssre.races&&member[0].card.races.reduce((n,r)=>n+r.entries.length,0)===proof.ssre.active_runners,'Actual Race Card customer reader');
if(p.native_pick_revision){
 need(!m.get(pk)&&!p.finished_pick&&!p.competitive_scratch,'Native scratch must not replace prior official tickets');
 const rev=prepareNativeScratchPick({date:D,slug,track:name,objects:Object.fromEntries(m),priorCardRaw:x.prior_card_raw,finalCardRaw:m.get(ck).raw,revision:p.native_pick_revision,customerReference});
 for(const sequence of rev.display.sequences)assertTicketFloor(sequence);
 const display={...rev.display,status:'scratch_updated',scratches_by_race:Object.fromEntries(card.races.filter(r=>r.scratches.length).map(r=>[String(r.race_number),r.scratches.map(s=>s.program_number)]))};
 verifyPickAgainstFinalField(display,field);
 save(rev.key,rev.object.raw,rev.object.meta);
 process.stdout.write(JSON.stringify({objects:out,pick_sequences:rev.sequences,pulse_qualified_races:pulseCount,research_edition_policy:'MORNING_ONLY_UNCHANGED',native_pick_revision:true}));
}else{
const previous=normalizePickTickets(JSON.parse(m.get(pk).raw)),approvedStage=await approvedPickStageForTrack(b,D,name),initial=approvedStage?.batch.tracks.find(v=>v.card.track===name);
need(approvedStage&&Date.parse(approvedStage.batch.release_at)<=Date.parse(x.now),'Original verified Pick stage unavailable');
if(previous.status==='initial_current')need(m.get(pk).meta.initial_stage_sha256===approvedStage.sha,'Issued stage binding mismatch');
need(previous.track===name&&initial,'Verified original wagering menu');
const uncouplings=p.notice.other_changes?.uncouple??[],retained=p.notice.retained_coupled_interests??{},retainedParity={};
for(const [race,groups] of Object.entries(initial.coupled_interests??{}))for(const g of groups){
 const r=proof.races.find(x=>x.race_number===Number(race)),w=r?.uncoupled_interests?.find(x=>x.program===g.program),members=g.members.map(x=>x.program);
 const kept=retained[race]?.find(z=>z.program===g.program);
 if(kept){
  const v=r?.coupled_interests?.find(z=>z.program===g.program),entries=card.races.find(z=>z.race_number===Number(race))?.entries??[];
  need(p.competitive_scratch&&kept.source_evidence===g.source_evidence&&JSON.stringify(kept.members)===JSON.stringify(members)&&v&&JSON.stringify(v.members)===JSON.stringify(members)&&v.official_url===kept.official_url&&v.official_evidence_sha256===proof.latest_notice_sha256&&kept.official_evidence_sha256===proof.latest_notice_sha256&&members.every(k=>r.official.some(z=>z.program===k&&z.status==='ACTIVE')&&entries.some(e=>e.program_number===k)),'Retained coupling must match original approved group and active official field');
  (retainedParity[race]??=[]).push({program:g.program,source_evidence:kept.source_evidence,members:members.map(k=>({program:k,pwin:entries.find(e=>e.program_number===k).win_probability_exact/100}))});
  continue;
 }
 need(w&&w.official_url===p.notice.official_url&&w.official_evidence_sha256===proof.latest_notice_sha256&&JSON.stringify([...w.members].sort())===JSON.stringify([...members].sort())&&members.filter(k=>r.official.some(x=>x.program===k&&x.status==='ACTIVE')).length===1&&w.remaining_program===g.program&&r.official.some(x=>x.program===g.program&&x.status==='ACTIVE')&&members.filter(k=>k!==g.program).every(k=>w.withdrawn_members.includes(k)&&r.official.some(x=>x.program===k&&x.status==='SCRATCHED')&&uncouplings.some(u=>u.race===Number(race)&&u.program===g.program&&u.withdrawn_partner===k)),'Original coupling must be explicitly resolved by official withdrawals');
}
need(Object.keys(retained).length===Object.keys(retainedParity).length&&Object.entries(retained).every(([r,gs])=>gs.length===retainedParity[r]?.length)&&proof.races.every(r=>(r.coupled_interests??[]).length===(retainedParity[String(r.race_number)]??[]).length),'Complete retained coupling inventory');
const menu=c=>c.sequences.map(sequenceKey).sort();
need(JSON.stringify(menu(previous))===JSON.stringify(menu(initial.card)),'Wagering menu changed');
const bettingField=l=>{const v=Object.fromEntries(l.entries.map(e=>[e.program_number,e.win_probability_exact]));for(const g of retainedParity[String(l.race_number)]??[]){const sum=g.members.reduce((a,m)=>a+v[m.program],0);for(const m of g.members)delete v[m.program];v[g.program]=sum;}return v;};
const seqs=previous.sequences.map(q=>{const legs=sequenceRaceNumbers(q).map(n=>card.races.find(r=>r.race_number===n));return {...q,race_fields:legs.map(l=>({race_number:l.race_number,programs:l.entries.map(e=>e.program_number).filter(k=>!(retainedParity[String(l.race_number)]??[]).some(g=>g.program!==k&&g.members.some(m=>m.program===k)))})),review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),bettingField(l)]))};});
const marker=m.get('pick-tickets/construction-policy/'+D+'/rr-pick-1-0.json');
const core=previous.formula_version===CORE_PASS_POLICY||D>='2026-12-07'||Boolean(m.get('pick-tickets/construction-policy/'+D+'/rr-pick-core-pass.json'));
const quality=requiresPickQuality(D)||isPickQualityPolicy(previous.formula_version)||Boolean(m.get('pick-tickets/construction-policy/'+D+'/rr-pick-quality.json'));
const migrated=previous.formula_version===RR_PICK_FINISHED_AUTHORITY;
if(marker&&!quality){const control=JSON.parse(marker.raw);need(marker.meta.customer_publish_approved==='true'&&control.date===D&&control.policy===RR_PICK_FINISHED_AUTHORITY&&migrated,'Retired Pick policy cannot overwrite approved revision');}
const authority=quality?(core?CORE_PASS_POLICY:PICK_QUALITY_POLICY):migrated?RR_PICK_FINISHED_AUTHORITY:FINISHED_PICK_AUTHORITY;
const competitive=p.competitive_scratch!==undefined;
if(!competitive)need(p.finished_pick?.policy===authority,'Current Pick policy required');
else need(!p.finished_pick&&!p.prior_pick_witness&&!p.whole_sequence_refinement&&!p.preserve_owner_review,'Separate competitive scratch packet only');
// Private, sealed prior sequence witness: resolve current serialized parent hash only
// after verifying the complete exact previously issued ticket state.
if(p.prior_pick_witness){
 const w=p.prior_pick_witness,stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
 const view=q=>({name:q.name,start_race:q.start_race,end_race:q.end_race,...(q.leg_races!==undefined?{leg_races:q.leg_races}:{}),play_status:q.play_status,hit_rate_display:q.hit_rate_display,race_fields:q.race_fields,review_probabilities:q.review_probabilities,tickets:q.tickets.map(t=>({role:t.role,legs:t.legs,unit_cents:t.unit_cents,combinations:t.combinations,total_cents:t.total_cents,hit_rate_display:t.hit_rate_display}))});
 need(w.revision===previous.revision&&w.formula_version===previous.formula_version&&w.source_input_sha256===previous.source_input_sha256&&JSON.stringify(stable(w.sequences.map(view)))===JSON.stringify(stable(previous.sequences.map(view))),'Exact previously issued Pick witness differs');
 const row=p.finished_pick.tracks.find(t=>t.track===name);need(row&&row.parent_sha256===null,'Private witness parent mode');row.parent_sha256=sha(m.get(pk).raw);
}
const competitiveResult=competitive?await acceptCompetitiveScratch({review:p.competitive_scratch,approvedPins:x.approved_competitive_pins,parentRaw:m.get(pk).raw,parentMetadata:m.get(pk).meta,priorCardRaw:x.prior_card_raw,currentCardRaw:m.get(ck).raw,proof,expected:seqs,pciMetadata:m.get(ck).meta,publishedAt:x.now,initialStage:approvedStage,normalizeInitial:normalizePickTickets}):null;
let built=competitive?competitiveResult.sequences:acceptFinishedPickTrack(p.finished_pick,{date:D,mode:'scratch',track:name,sourceHash:proof.dashboard_sha256,sourceReceipts:card.model_receipts,expected:seqs,parentHash:sha(m.get(pk).raw),authority});
const finalAudit=p.finished_pick?.tracks.find(t=>t.track===name)?.audit;
const canon=requiresFinalTicketReview(D);let familyResult=null;
if(competitive){
 // All source, full menu, audit, prior label and numeric gates were verified above.
}else if(canon){
 need(!p.whole_sequence_refinement&&!p.preserve_owner_review,'CANON: submit the final reviewed packet, not an intermediate baseline or late overlay');
 const confidenceByRunner={};
 const pci=m.get(ck).meta;
 if(typeof pci.pci_levels==='string'&&pci.pci_levels_sha256===sha(pci.pci_levels)&&pci.pci_parent_sha256===proof.dashboard_sha256){
  for(const token of pci.pci_levels.split(',').filter(Boolean)){
   const match=/^(\d+)\/([0-9]+[A-Za-z]*)=([HML])$/.exec(token);
   need(match&&card.races.some(r=>r.race_number===Number(match[1])&&r.entries.some(e=>e.program_number===match[2])),'Borderline single PCI identity');
   const key=match[1]+'/'+match[2];need(!Object.hasOwn(confidenceByRunner,key),'Duplicate PCI identity');confidenceByRunner[key]=match[3];
  }
 }
 familyResult=verifyFinalPickRelease(built,finalAudit,authority,D,{requireFamily:D>='2026-12-10',previous:previous.sequences,requireSingleReview:D>='2026-12-10',confidenceByRunner,requireConfidence:D>='2026-12-10'});
 if(!familyResult.family){const rank={PASS:0,CONDITIONAL:1,PLAY:2};for(const [i,s] of built.entries())need(rank[s.play_status]<=rank[previous.sequences[i].play_status],'Classification promotion');}
}else if(quality){
 let reviewBuilt=built;
 if(p.preserve_owner_review){
  const w=p.preserve_owner_review,i=w.index,a=previous.sequences[i],z=built[i];
  const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
  const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
  need(D==='2026-12-06'&&name==='Mahoning Valley'&&previous.revision===3&&m.get(pk).meta.csf_revision_authority==='RR-PICK-1.1-owner-ticket-review-2026-12-06'&&w.authority===m.get(pk).meta.csf_revision_authority&&w.reason==='PROVISIONAL_EFFICIENCY_BOUNDARY_REVIEW'&&a?.name==='Pick 3'&&a.start_race===3&&a.end_race===5&&a.play_status==='CONDITIONAL'&&z.play_status==='CONDITIONAL'&&eq(a.review_probabilities,z.review_probabilities)&&eq(a.tickets,z.tickets)&&eq(a.race_fields.map(r=>[r.race_number,[...r.programs].sort()]),z.race_fields.map(r=>[r.race_number,[...r.programs].sort()])),'Exact unchanged owner-reviewed ticket required');
  for(const q of built)if(q.play_status!=='PASS'&&q.end_race-q.start_race>2)for(let r=Math.max(q.start_race,3);r<=Math.min(q.end_race,5);r++)need(z.tickets[0].legs[r-3].programs.every(k=>q.tickets[0].legs[r-q.start_race].programs.includes(k)),'Owner-reviewed shorter coverage conflict');
  reviewBuilt=built.map((q,j)=>j===i?{...q,play_status:'PASS'}:q);
 }
 verifyQualityTrack(reviewBuilt,p.finished_pick.tracks.find(t=>t.track===name)?.audit,authority,D);verifyReasonablenessTrack(built,p.finished_pick.tracks.find(t=>t.track===name)?.audit,D);const rank={PASS:0,CONDITIONAL:1,PLAY:2};for(const [i,s] of built.entries())need(rank[s.play_status]<=rank[previous.sequences[i].play_status],'Classification promotion');}
if(migrated&&!quality){const seen=new Map(),rank={PASS:0,CONDITIONAL:1,PLAY:2};for(const [i,s] of built.entries()){need(rank[s.play_status]<=rank[previous.sequences[i].play_status],'Classification promotion');for(const l of s.tickets[0].legs){const p=seen.get(l.race_number);need(!p||JSON.stringify(p)===JSON.stringify(l.programs),'RR-PICK overlap continuity');seen.set(l.race_number,l.programs);}}}
// Preserve the verified core-pass/efficiency baseline and independently validate
// the privately completed whole-sequence revision before constructing customer bytes.
const whole=p.whole_sequence_refinement;
if(!canon&&Date.parse(p.notice.latest_notice_received_at)>=Date.parse('2026-12-09T17:45:04Z'))need(whole,'Mandatory whole-sequence scratch review missing');
if(whole){
 need(quality&&whole.version===WHOLE_SEQUENCE_REVISION_POLICY&&Array.isArray(whole.sequences)&&whole.sequences.length===built.length&&Array.isArray(whole.review)&&whole.review.length===built.length,'Whole-sequence review inventory');
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-10;
 for(const [i,next] of whole.sequences.entries()){
  const before=built[i],row=whole.review[i],checked=verifyWholeSequenceRevision(before,next);
  need(eq(row.menu,sequenceMenu(next))&&row.status===before.play_status&&row.old_N===checked.oldN&&row.candidate_N===checked.N&&close(row.old_H,checked.oldH)&&close(row.candidate_H,checked.H)&&close(row.objective_gain,checked.objective_gain)&&eq(row.core_floors,checked.floors)&&eq(row.old_path,before.tickets[0].legs.map(l=>l.programs))&&eq(row.candidate_path,next.tickets[0].legs.map(l=>l.programs)),'Whole-sequence review mismatch');
 }
 built=whole.sequences;
 console.error('WHOLE_SEQUENCE_SCRATCH_REVIEW_PASS',name,built.length);
}
for(const sequence of built)assertTicketFloor(sequence);
const pick=requireCustomerPickPwin(normalizePickTickets({schema_version:1,product_type:'pick_tickets',date:D,track:name,revision:previous.revision+1,status:'scratch_updated',formula_version:competitive?COMPETITIVE_SCRATCH_POLICY:quality?authority:migrated?RR_PICK_FINISHED_AUTHORITY:PICK_V34_ENGINE,source_input_sha256:proof.dashboard_sha256,publication_mode:'owner-approved-gpt',scratch_verified_at:proof.verified_at,scratches_by_race:Object.fromEntries(card.races.filter(r=>r.scratches.length).map(r=>[String(r.race_number),r.scratches.map(s=>s.program_number)])),post_times_by_race:Object.fromEntries(card.races.map(r=>[String(r.race_number),r.post_time_et])),sequences:built}));
verifyPickAgainstFinalField(pick,field);await requireFinalPickField(env,pick,{publishedAt:x.now});await assertCurrentProductParity({...env,STORE_DB:{}},D,'Pick Tickets',pick);
const pickRaw=JSON.stringify(pick);
save(pk,pickRaw,{customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(pick.revision),source_sha256:proof.dashboard_sha256,content_sha256:sha(pickRaw),published_at:x.now,engine_version:'1.4.1',...(competitive?{pick_competitive_scratch_policy:COMPETITIVE_SCRATCH_SCOPE,pick_competitive_scratch_review_sha256:competitiveResult.reviewSha256,pick_competitive_parent_sha256:competitiveResult.parentSha256}:canon?{pick_final_review_policy:FINAL_PICK_REVIEW_POLICY,pick_final_review_card_sha256:sha(pickRaw),pick_final_review_audit_sha256:sha(JSON.stringify(finalAudit)),...(familyResult?.family?{pick_family_review_policy:familyResult.family.policy}:{})}:{})});
const readPicks=await readPublishedPickTicketCards(env,D),mvr=readPicks.find(v=>v.track===name);need(mvr&&mvr.sequences.length===previous.sequences.length&&!mvr.last_published_reference,'Actual customer Pick reader');
const idx=indexCanonical([card],D);requireParity(idx,auditPick(idx,pick,retainedParity),'Scratch track Pick');
const mk='production/supplements/'+D+'/'+slug+'/pick-menu.json',menuRaw=JSON.stringify({status:'VERIFIED_FINAL_SOURCE_MENU',date:D,track:name,source_sha256:p.source_pdf_sha256,dashboard_sha256:proof.dashboard_sha256,sequence_count:pick.sequences.length,menu:pick.sequences.map(q=>[sequenceRaceNumbers(q).length,q.start_race,q.tickets[0].unit_cents,q.name,...(q.leg_races?[q.leg_races]:[])]),customer_sha256:sha(pickRaw)});
save(mk,menuRaw,{customer_publish_approved:'true',sha256:sha(menuRaw)});
if(x.mode==='core-pulse'){process.stdout.write(JSON.stringify({objects:out,pick_sequences:pick.sequences.length,pulse_qualified_races:pulseCount,research_edition_policy:'MORNING_ONLY_UNCHANGED'}));}
else if(x.mode==='base'){process.stdout.write(JSON.stringify({objects:out,tracks:1,races:proof.ssre.races,runners:proof.ssre.active_runners,sequences:pick.sequences.length}));}
else{throw Error('Unsupported scratch publication mode; morning research editions are not writable');}


}
