import fs from 'node:fs';
import {certifiedSameState,insightForRace} from '../src/race-day-pulse.js';
import {createHash,webcrypto} from 'node:crypto';
import {indexCanonical,auditPick,requireParity,assertCurrentProductParity} from '../src/production-parity.js';
import {verifyFinalFieldReceipt,verifyPickAgainstFinalField,requireFinalPickField} from '../src/pick-final-field-gate.js';
import {requireSSRERelease} from '../src/ssre-release-gate.js';
import {verifyCertifiedScratchFinalTrack} from '../src/f4-exotics.js';
import {readMemberProjectionCards} from '../src/projections.js';
import {requireProductionPurses,requireProductionStakesNames} from '../src/projection-race-information.js';
import {constructProductionCard,PICK_V34_ENGINE} from '../src/pick-tickets-v34.js';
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
requireProductionPurses(card);requireProductionStakesNames(card);
const paired=await certifiedSameState(env,card,obj(ck),D,Date.parse(x.now));
need(paired,'Actual Pulse same-state receipt gate');
const pulseCount=card.races.filter(r=>insightForRace(D,name,paired.original.races.find(v=>v.race_number===r.race_number),r,x.now,proof.dashboard_sha256,true)).length;

const member=(await readMemberProjectionCards(env,[{id:'mvr-qa',category:'Race Cards',race_date:D,track:name}])).filter(v=>v.product_id==='mvr-qa'&&v.card.track_name===name&&v.race_date===D);
need(member.length===1&&member[0].card.races.length===proof.ssre.races&&member[0].card.races.reduce((n,r)=>n+r.entries.length,0)===proof.ssre.active_runners,'Actual Race Card customer reader');
const previous=normalizePickTickets(JSON.parse(m.get(pk).raw)),stage=JSON.parse(m.get('pick-tickets/staging/'+D+'/revision-0001.json').raw),initial=stage.tracks.find(v=>v.card.track===name);
need(previous.track===name&&initial&&(!initial.coupled_interests||!Object.keys(initial.coupled_interests).length),'Verified original wagering menu and no unresolved coupled interests');
const menu=c=>c.sequences.map(q=>JSON.stringify([q.name,q.start_race,q.end_race,q.tickets[0].unit_cents])).sort();
need(JSON.stringify(menu(previous))===JSON.stringify(menu(initial.card)),'Wagering menu changed');
const seqs=previous.sequences.map(q=>{const legs=Array.from({length:q.end_race-q.start_race+1},(_,i)=>card.races.find(r=>r.race_number===q.start_race+i));return {...q,race_fields:legs.map(l=>({race_number:l.race_number,programs:l.entries.map(e=>e.program_number)})),review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(l.entries.map(e=>[e.program_number,e.win_probability_exact]))]))};});
const fieldFor=q=>Array.from({length:q.end_race-q.start_race+1},(_,i)=>{const r=card.races.find(v=>v.race_number===q.start_race+i);return {race_number:r.race_number,entries:r.entries.map(e=>({program_number:e.program_number,pwin:e.win_probability_exact/100}))};});
const built=constructProductionCard(seqs,{date:D,mode:'fresh',fieldFor,csfVersion:D>='2026-12-02'?'CSF-1.2':null}).map(({sequence},i)=>{sequence.review_probabilities=seqs[i].review_probabilities;sequence.race_fields=seqs[i].race_fields;assertTicketFloor(sequence);return sequence;});
const pick=requireCustomerPickPwin(normalizePickTickets({schema_version:1,product_type:'pick_tickets',date:D,track:name,revision:previous.revision+1,status:'scratch_updated',formula_version:PICK_V34_ENGINE,source_input_sha256:proof.dashboard_sha256,publication_mode:'owner-approved-gpt',scratch_verified_at:proof.verified_at,scratches_by_race:Object.fromEntries(card.races.filter(r=>r.scratches.length).map(r=>[String(r.race_number),r.scratches.map(s=>s.program_number)])),post_times_by_race:Object.fromEntries(card.races.map(r=>[String(r.race_number),r.post_time_et])),sequences:built}));
verifyPickAgainstFinalField(pick,field);await requireFinalPickField(env,pick,{publishedAt:x.now});await assertCurrentProductParity({...env,STORE_DB:{}},D,'Pick Tickets',pick);
const pickRaw=JSON.stringify(pick);
save(pk,pickRaw,{customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(pick.revision),source_sha256:proof.dashboard_sha256,content_sha256:sha(pickRaw),published_at:x.now,engine_version:'1.4.1'});
const readPicks=await readPublishedPickTicketCards(env,D),mvr=readPicks.find(v=>v.track===name);need(mvr&&mvr.sequences.length===previous.sequences.length&&!mvr.last_published_reference,'Actual customer Pick reader');
const idx=indexCanonical([card],D);requireParity(idx,auditPick(idx,pick),'Scratch track Pick');
const mk='production/supplements/'+D+'/'+slug+'/pick-menu.json',menuRaw=JSON.stringify({status:'VERIFIED_FINAL_SOURCE_MENU',date:D,track:name,source_sha256:p.source_pdf_sha256,dashboard_sha256:proof.dashboard_sha256,sequence_count:pick.sequences.length,menu:pick.sequences.map(q=>[q.end_race-q.start_race+1,q.start_race,q.tickets[0].unit_cents,q.name]),customer_sha256:sha(pickRaw)});
save(mk,menuRaw,{customer_publish_approved:'true',sha256:sha(menuRaw)});
if(x.mode==='core-pulse'){process.stdout.write(JSON.stringify({objects:out,pick_sequences:pick.sequences.length,pulse_qualified_races:pulseCount,research_edition_policy:'MORNING_ONLY_UNCHANGED'}));}
else if(x.mode==='base'){process.stdout.write(JSON.stringify({objects:out,tracks:1,races:proof.ssre.races,runners:proof.ssre.active_runners,sequences:pick.sequences.length}));}
else{throw Error('Unsupported scratch publication mode; morning research editions are not writable');}
