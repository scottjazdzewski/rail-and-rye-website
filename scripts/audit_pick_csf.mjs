import fs from 'node:fs';import assert from 'node:assert/strict';
import {constructProductionCard} from '../src/pick-tickets-v34.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
const batches=JSON.parse(fs.readFileSync(0,'utf8'));let totals={tracks:0,sequences:0,changed:0,omissionBefore:0,omissionAfter:0,costBefore:0,costAfter:0,exceptions:0,largestBefore:0,largestAfter:0};
for(const batch of batches)for(const row of batch.tracks){
 const seq=row.card.sequences,base=constructProductionCard(seq,{date:'2026-12-01'}),out=constructProductionCard(seq,{date:'2026-12-02'});
 assert.equal(out.length,base.length);totals.tracks++;
 for(const [i,x] of out.entries()){
  const b=base[i].ticket,t=x.ticket;assertTicketFloor(x.sequence);assert.deepEqual(x.sequence.review_probabilities,base[i].sequence.review_probabilities);assert.deepEqual(x.sequence.race_fields,base[i].sequence.race_fields);
  assert.ok(t.total_cents<=b.total_cents&&t.hit_probability>=b.hit_probability*.85-1e-12);
  assert.ok(Math.log(t.hit_probability/b.hit_probability)-(t.total_cents-b.total_cents)/100/b.soft_cost_scale_dollars>=Math.log(.90)-1e-12);
  totals.sequences++;totals.changed+=+x.audit.changed;totals.omissionBefore+=x.audit.core_omission_before;totals.omissionAfter+=x.audit.core_omission_after;totals.costBefore+=b.total_cents;totals.costAfter+=t.total_cents;totals.exceptions+=+!!x.audit.exception;totals.largestBefore+=x.audit.largest_connector_omission_before;totals.largestAfter+=x.audit.largest_connector_omission_after;assert.ok(x.audit.largest_connector_omission_after<=x.audit.largest_connector_omission_before+1e-12);
 }
 if(row.card.track==='Turf Paradise'&&batch.date==='2026-12-01'){
 const p6=out.find((x,i)=>seq[i].start_race===3&&seq[i].end_race===8);
 assert.ok(p6.ticket.picks[1].includes('5'),'Actual Turf Paradise P6 must protect Race 4 #5');
 assert.ok(p6.ticket.picks[4].length<5,'Actual Turf Paradise P6 must reduce Race 7 spread');
 }
 if(row.card.track==='Turf Paradise'&&batch.date==='2026-12-01')console.log('CSF_TURF_REPLAY',JSON.stringify(out.map((x,i)=>({name:seq[i].name,start:seq[i].start_race,before:base[i].ticket.picks,after:x.ticket.picks,oldCost:base[i].ticket.total_cents,newCost:x.ticket.total_cents,oldHit:base[i].ticket.hit_probability,newHit:x.ticket.hit_probability,exception:x.audit.exception}))));
}
assert.ok(totals.sequences>0&&totals.largestAfter<=totals.largestBefore+1e-9&&totals.costAfter<=totals.costBefore);
console.log('CSF_HISTORICAL_REPLAY_PASS',JSON.stringify(totals));
