import {PICK_QUALITY_POLICY,requiresPickQuality,verifyQualityTrack} from '../src/pick-quality-gate.js';
import fs from 'node:fs';
import {PICK_V34_ENGINE} from '../src/pick-tickets-v34.js';
import {acceptFinishedPickTrack,FINISHED_PICK_AUTHORITY} from '../src/finished-pick-delivery.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {validateStagedPickBatch} from '../src/pick-tickets-staging.js';
import {indexCanonical,auditPick,requireParity} from '../src/production-parity.js';
const {manifest:m,cards,proofs,control,finished}=JSON.parse(fs.readFileSync(0,'utf8'));
const D=m.race_date;const specs=control.pick_specs;
if(Object.keys(specs).length!==cards.length||cards.some(c=>!Array.isArray(specs[c.track_name])))throw Error('Missing independently verified complete wager menu');
const authority=requiresPickQuality(D)?PICK_QUALITY_POLICY:FINISHED_PICK_AUTHORITY;
if(!finished||finished.policy!==authority||finished.tracks?.length!==cards.length)throw Error('Private finished Pick output required');
const batch={finished_output_authority:authority,schema_version:1,product_type:'pick_tickets_scheduled_stage',date:D,release_at:m.release_at,prescratch:true,revision:1,source_archive_sha256:m.source_sha256,tracks:[]};
const idx=indexCanonical(cards,D);
for(const c of cards){
 const pr=proofs.find(p=>p.track.name===c.track_name),t=pr.track,r=pr.receipt,f=pr.f4;
 const fields=Object.fromEntries(c.races.map(r=>[r.race_number,r.entries]));
 if(c.races.some(r=>r.entries.some(e=>/^\d+[A-Z]$/i.test(e.program_number))))throw Error('Coupled/suffixed program requires independently verified betting-interest stage: '+c.track_name);
 const seq=[];const unique=new Set();
 for(const [n,starts,unit] of specs[c.track_name])for(const start of starts){
  const legs=Array.from({length:n},(_,i)=>{const k=start+i;return {race_number:k,programs:fields[k].map(e=>e.program_number)};});
  if(![3,4,5,6].includes(n)||!Number.isSafeInteger(start)||!Number.isSafeInteger(unit)||unit<=0||unique.has(start+'|'+n))throw Error('Invalid or duplicate official menu');unique.add(start+'|'+n);
  const end=start+n-1,source=c.races.find(r=>r.race_number===start).timeform_wagers;
  if(!source||!new RegExp('(?:Pick\\s*(?:'+n+'|'+({3:'Three',4:'Four',5:'Five',6:'Six'}[n])+')|Bet\\s*'+n+'|PK'+n+'|Rainbow\\s*'+n+'|Single\\s*'+n+(n===6?'|Ultimate\\s*6':'')+')','i').test(source))throw Error('Wager menu mismatch '+c.track_name+' '+start+' '+n);
  seq.push({name:'Pick '+n,start_race:start,end_race:end,play_status:'PASS',hit_rate_display:'',recommendation:'',race_fields:legs,review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(fields[l.race_number].map(e=>[e.program_number,e.win_probability_exact]))])),tickets:[{role:'BEST_POSSIBLE',title:'Rail & Rye Ticket',unit_cents:unit,combinations:1,total_cents:unit,legs:legs.map(l=>({race_number:l.race_number,programs:[l.programs[0]]})),hit_rate_display:'',notes:''}]});
 }
 seq.sort((a,b)=>a.start_race-b.start_race||a.end_race-b.end_race);
 const card={schema_version:1,product_type:'pick_tickets',date:D,track:c.track_name,revision:1,status:'initial_current',formula_version:authority===PICK_QUALITY_POLICY?PICK_QUALITY_POLICY:PICK_V34_ENGINE,source_input_sha256:t.dashboard_sha256,model_receipts:c.model_receipts,source_receipt:{reference:'CERTIFIED-TRI-F4-'+D+'-'+t.slug,sha256:c.model_receipts.f4_sha256},post_times_by_race:Object.fromEntries(c.races.map(r=>[String(r.race_number),r.post_time_et])),sequences:acceptFinishedPickTrack(finished,{date:D,mode:'morning',track:c.track_name,sourceHash:t.dashboard_sha256,sourceReceipts:c.model_receipts,expected:seq,authority})};
 const qualityAudit=finished.tracks.find(t=>t.track===c.track_name)?.audit;
 if(authority===PICK_QUALITY_POLICY)verifyQualityTrack(card.sequences,qualityAudit);
 for(const q of card.sequences)assertTicketFloor(q);
 requireParity(idx,auditPick(idx,card),'Pick '+c.track_name);
 batch.tracks.push({...(authority===PICK_QUALITY_POLICY?{quality_audit:qualityAudit}:{}),races:t.races,runners:t.runners,proof:r.permanent_tj_v4_role_proof,receipt:{tri_status:r.status,f4_status:f.status,unresolved_fields:r.rating_resolution_gate.unresolved_fields,scratch_state:f.scratch_state,f4_p1_equals_tri:true,tri_sha256:c.model_receipts.tri_sha256,f4_sha256:c.model_receipts.f4_sha256,pwin_sha256:r.scored_pwin_output_sha256,source_pdf_sha256:pr.scoring_pdf_sha256},canonical_source:{kind:'APPROVED_PROJECTION_SNAPSHOT_V1',key:'projections/dashboard/'+D+'/'+t.slug+'.json',sha256:t.dashboard_sha256,tri_sha256:c.model_receipts.tri_sha256,f4_sha256:c.model_receipts.f4_sha256,source_archive_sha256:m.source_sha256},runner_pwin:Object.fromEntries(c.races.map(r=>[String(r.race_number),r.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact/100,e.f4_probabilities.exact_p1])])),card});
}
validateStagedPickBatch(batch);
process.stdout.write(JSON.stringify(batch));