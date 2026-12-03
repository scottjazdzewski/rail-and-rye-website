import fs from 'node:fs';
import {constructProductionCard,PICK_V34_ENGINE} from '../src/pick-tickets-v34.js';
import {validateStagedPickBatch} from '../src/pick-tickets-staging.js';
import {indexCanonical,auditPick,requireParity} from '../src/production-parity.js';
const {manifest:m,cards,proofs}=JSON.parse(fs.readFileSync(0,'utf8'));
const D=m.race_date;const specs={
'Gulfstream Park':[[3,[1,2,3,4,5,6],100],[3,[7],300],[4,[2,6],50],[5,[1,5],50],[6,[4],20]],
'Mahoning Valley':[[3,[1,2,3,4,5,6],50],[4,[5],50],[5,[1,4],50],[6,[3],20]],
'Remington Park':[[3,[3,4,5,6],50],[4,[2,5],50],[5,[1,4],50]],
'Woodbine':[[3,[1,2,3,4,5,6],20],[4,[4],20],[5,[2],20],[6,[3],20]],
'Penn National':[[3,[1,2,3,4,5],50],[4,[4],50],[5,[3],200]],
'Charles Town':[[3,[1,2,3,4,5],50],[3,[6],300],[4,[2,5],50],[5,[1,4],50],[6,[3],20]],
'Delta Downs':[[3,[1,2,3,4,5,6],50],[4,[2,5],50],[5,[1,4],50]],
'Fair Grounds':[[3,[1,2,3,4,5,6,7],50],[4,[2,6],50],[5,[1,5],50],[6,[4],20]],
'Belmont Park':[[3,[1,2,3,4,5,6],100],[4,[2,5],50],[5,[1,4],50],[6,[3],100]],
'Turfway Park':[[3,[1,2,3,4,5,6,7],50],[4,[2,6],50],[5,[1,5],50],[6,[4],20]]
};
const batch={schema_version:1,product_type:'pick_tickets_scheduled_stage',date:D,release_at:m.release_at,prescratch:true,revision:1,source_archive_sha256:m.source_sha256,tracks:[]};
const idx=indexCanonical(cards,D);
for(const c of cards){
 const pr=proofs.find(p=>p.track.name===c.track_name),t=pr.track,r=pr.receipt,f=pr.f4;
 const fields=Object.fromEntries(c.races.map(r=>[r.race_number,r.entries]));
 const seq=[];
 for(const [n,starts,unit] of specs[c.track_name])for(const start of starts){
  const legs=Array.from({length:n},(_,i)=>{const k=start+i;return {race_number:k,programs:fields[k].map(e=>e.program_number)};});
  const end=start+n-1,source=c.races.find(r=>r.race_number===start).timeform_wagers;
  if(!source||!new RegExp('(?:Pick\\s*'+n+'|Bet\\s*'+n+'|PK'+n+'|Rainbow\\s*'+n+'|Single\\s*'+n+')','i').test(source))throw Error('Wager menu mismatch '+c.track_name+' '+start+' '+n);
  seq.push({name:'Pick '+n,start_race:start,end_race:end,play_status:'PASS',hit_rate_display:'',recommendation:'',race_fields:legs,review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(fields[l.race_number].map(e=>[e.program_number,e.win_probability_exact]))])),tickets:[{role:'BEST_POSSIBLE',title:'Rail & Rye Ticket',unit_cents:unit,combinations:1,total_cents:unit,legs:legs.map(l=>({race_number:l.race_number,programs:[l.programs[0]]})),hit_rate_display:'',notes:''}]});
 }
 seq.sort((a,b)=>a.start_race-b.start_race||a.end_race-b.end_race);
 const card={schema_version:1,product_type:'pick_tickets',date:D,track:c.track_name,revision:1,status:'initial_current',formula_version:PICK_V34_ENGINE,source_input_sha256:t.dashboard_sha256,model_receipts:c.model_receipts,source_receipt:{reference:'CERTIFIED-TRI-F4-'+D+'-'+t.slug,sha256:c.model_receipts.f4_sha256},post_times_by_race:Object.fromEntries(c.races.map(r=>[String(r.race_number),r.post_time_et])),sequences:constructProductionCard(seq,{date:D}).map(x=>x.sequence)};
 requireParity(idx,auditPick(idx,card),'Pick '+c.track_name);
 batch.tracks.push({races:t.races,runners:t.runners,proof:r.permanent_tj_v4_role_proof,receipt:{tri_status:r.status,f4_status:f.status,unresolved_fields:r.rating_resolution_gate.unresolved_fields,scratch_state:f.scratch_state,f4_p1_equals_tri:true,tri_sha256:c.model_receipts.tri_sha256,f4_sha256:c.model_receipts.f4_sha256,pwin_sha256:r.scored_pwin_output_sha256,source_pdf_sha256:pr.scoring_pdf_sha256},canonical_source:{kind:'APPROVED_PROJECTION_SNAPSHOT_V1',key:'projections/dashboard/'+D+'/'+t.slug+'.json',sha256:t.dashboard_sha256,tri_sha256:c.model_receipts.tri_sha256,f4_sha256:c.model_receipts.f4_sha256,source_archive_sha256:m.source_sha256},runner_pwin:Object.fromEntries(c.races.map(r=>[String(r.race_number),r.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact/100,e.f4_probabilities.exact_p1])])),card});
}
validateStagedPickBatch(batch);
process.stdout.write(JSON.stringify(batch));