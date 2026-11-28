import assert from "node:assert/strict";
import {constructProductionSequence,chooseProductionTicket} from "./src/pick-tickets-v34.js";
import {assertTicketFloor,buildPassReference} from "./src/pick-ticket-hard-floor.js";
import {publicPick} from "./src/product-tab-content.js";
import {validateLockedSelection} from "./src/pick-tickets-output-validation.js";
for(const n of [3,4,5,6]){
 const legs=Array.from({length:n},(_,i)=>({race_number:i+1,entries:(i%2?[.38,.27,.20,.15]:[.29,.27,.24,.20]).map((pwin,j)=>({program_number:String(j+1),pwin}))}));
 const old={name:"Pick "+n,start_race:1,end_race:n,play_status:"PASS",tickets:[{role:"BEST_POSSIBLE",title:"Rail & Rye Ticket",unit_cents:50,combinations:1,total_cents:50,legs:legs.map(l=>({race_number:l.race_number,programs:["1"]}))}]};
 const fresh=constructProductionSequence(old,legs),base=chooseProductionTicket(legs,50);
 assert.deepEqual(fresh.ticket.picks,base.ticket.picks);assertTicketFloor(fresh.sequence);
 validateLockedSelection(legs,fresh.sequence,undefined,"2026-11-29");
 const correction=constructProductionSequence(old,legs,{mode:"correction"});assert.equal(correction.classification,"PASS");assertTicketFloor(correction.sequence);
 assert.equal(correction.ticket.combinations,2**n);
 const weak={...old,race_fields:fresh.sequence.race_fields,review_probabilities:fresh.sequence.review_probabilities};
 const fallback=buildPassReference(weak);assert.equal(fallback.play_status,"PASS");assertTicketFloor(fallback);
 assert.deepEqual(fallback.tickets[0].legs,correction.sequence.tickets[0].legs);
 const view=publicPick({date:"2026-11-28",track:"Synthetic",sequences:[weak,fresh.sequence]});
 assert.equal(view.sequences.length,2);assert.equal(view.reference_rebuilt_count,1);assert.equal(view.construction_hold_count,0);
 assert.deepEqual(view.sequences[0].review_probabilities,weak.review_probabilities);
 assert.equal(old.tickets[0].combinations,1);
}
console.log("CANONICAL_PICK_PRODUCTION_REGRESSION_PASS");
