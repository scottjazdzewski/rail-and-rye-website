import assert from "node:assert/strict";
import {enforceTicketFloor,assertTicketFloor} from "./src/pick-ticket-hard-floor.js";
const make=(i,ps)=>({race_number:i,entries:ps.map((p,j)=>({program_number:String(j+1),pwin:p}))});
const legs=[make(6,[.421,.31,.269]),make(7,[.29,.22,.18,.17,.14]),make(8,[.22,.18,.15,.14,.12,.1,.09]),make(9,[.3,.26,.18,.16,.1]),make(10,[.561,.239,.2])];
const b={picks:[["1"],["1"],["1","2","3","4","5","6"],["1","2","3","4","5"],["1","2","3"]],leg_coverage:[.421,.29,.91,1,1],combinations:90,total_cents:4500,hit_probability:.111,soft_cost_scale_dollars:60};
const a=enforceTicketFloor(legs,50,b,"PASS");
assert.equal(a.classification,"PASS");assert(a.ticket.leg_coverage.every(p=>p>=.4));assert(a.ticket.picks[1].length>=2);assert(a.ticket.total_cents<=4500);
const weak=Array.from({length:5},(_,i)=>make(i+1,[.25,.25,.25,.25]));const w=enforceTicketFloor(weak,50,{picks:weak.map(()=>["1"]),leg_coverage:weak.map(()=>.25),combinations:1,total_cents:50,hit_probability:.25**5,soft_cost_scale_dollars:60},"CONDITIONAL");assert.equal(w.classification,"PASS");assert.equal(w.ticket.combinations,32);assert(w.ticket.leg_coverage.every(p=>p>=.4));
assert.throws(()=>assertTicketFloor({start_race:6,end_race:10,play_status:"PASS",review_probabilities:{"7":{"7":29}},tickets:[{legs:[{race_number:7,programs:["7"]}]}]}),/PICK_HARD_FLOOR/);
console.log("PICK_HARD_FLOOR_REGRESSION_PASS");

// User-reported 9 x 1 x 1 allocation: never leave sub-40% anchors.
const p3=[make(2,[.16,.14,.12,.11,.09,.08,.07,.06,.04,.04,.035,.035,.02]),make(3,[.367,.25,.18,.12,.083]),make(4,[.355,.26,.17,.13,.085])];
const b3={picks:[Array.from({length:9},(_,i)=>String(i+1)),["1"],["1"]],leg_coverage:[.87,.367,.355],combinations:9,total_cents:900,hit_probability:.87*.367*.355,soft_cost_scale_dollars:15};
const fixed=enforceTicketFloor(p3,100,b3,"CONDITIONAL");
assert(fixed.ticket.leg_coverage.every(x=>x>=.4));assert(fixed.ticket.picks[1].length>=2&&fixed.ticket.picks[2].length>=2);assert.equal(fixed.classification,"PASS");assert.equal(fixed.ticket.combinations,12);
console.log("PICK_3_FRAGILE_SINGLE_REGRESSION_PASS");

import {chooseProductionTicket} from "./src/pick-tickets-v34.js";
import {validateLockedSelection} from "./src/pick-tickets-output-validation.js";
for(let n=3;n<=6;n++){
 const legs=Array.from({length:n},(_,i)=>make(i+1,i%2?[.29,.26,.2,.15,.1]:[.46,.22,.15,.1,.07]));
 const result=chooseProductionTicket(legs,50),a=result.ticket;
 assert(a.leg_coverage.every(p=>p>=.4));
 const s={start_race:1,end_race:n,play_status:result.classification,review_probabilities:Object.fromEntries(legs.map(l=>[l.race_number,Object.fromEntries(l.entries.map(e=>[e.program_number,e.pwin*100]))])),hit_rate_display:(100*a.hit_probability).toFixed(1)+"%",tickets:[{unit_cents:50,combinations:a.combinations,total_cents:a.total_cents,hit_rate_display:(100*a.hit_probability).toFixed(1)+"%",legs:a.picks.map((programs,i)=>({race_number:i+1,programs}))}]};
 validateLockedSelection(legs,s,undefined,"2026-11-29");
}
console.log("PICK_FORWARD_INITIAL_CONSTRUCTOR_REGRESSION_PASS");

import {publicPick} from "./src/product-tab-content.js";
import {buildPassReference} from "./src/pick-ticket-hard-floor.js";
const mk=(start,probs,classification="CONDITIONAL")=>{
 const entries=probs.map((p,i)=>make(start+i,p)),n=entries.length,unit=50;
 return {name:"Pick "+n,start_race:start,end_race:start+n-1,play_status:classification,race_fields:entries.map(l=>({race_number:l.race_number,programs:l.entries.map(e=>e.program_number)})),review_probabilities:Object.fromEntries(entries.map(l=>[l.race_number,Object.fromEntries(l.entries.map(e=>[e.program_number,e.pwin*100]))])),tickets:[{title:"Rail & Rye Ticket",unit_cents:unit,combinations:1,total_cents:unit,legs:entries.map(l=>({race_number:l.race_number,programs:["1"]}))}]};
};
const weakRef=mk(1,[[.29,.25,.24,.22],[.40,.35,.25],[.45,.35,.20]]);
const validRef=mk(2,[[.40,.35,.25],[.55,.25,.20],[.60,.25,.15]],"PASS");
const delivered={date:"2026-11-28",track:"Synthetic",sequences:[weakRef,validRef]};
const safe=publicPick(delivered);
assert.equal(safe.sequences.length,2);assert.equal(safe.construction_hold_count,0);assert.equal(safe.reference_rebuilt_count,1);
assert.equal(safe.sequences[0].play_status,"PASS");assert.equal(safe.sequences[0].tickets[0].combinations,2);assert.equal(safe.sequences[0].tickets[0].total_cents,100);
assertTicketFloor(safe.sequences[0]);assertTicketFloor(safe.sequences[1]);
assert.deepEqual(safe.sequences[0].review_probabilities,weakRef.review_probabilities);
assert.equal(weakRef.play_status,"CONDITIONAL");assert.equal(weakRef.tickets[0].combinations,1);
const invalid=structuredClone(weakRef);delete invalid.review_probabilities["1"]["2"];
const mixed=publicPick({...delivered,sequences:[invalid,validRef]});assert.equal(mixed.sequences.length,1);assert.equal(mixed.construction_hold_count,1);
const dup=structuredClone(validRef);dup.tickets[0].legs[0].programs=["1","1"];assert.throws(()=>assertTicketFloor(dup),/PICK_HARD_FLOOR/);assertTicketFloor(buildPassReference(dup));
for(let n=3;n<=6;n++){
 const q=mk(1,Array.from({length:n},()=>[.25,.25,.25,.25]),"PASS");
 const out=publicPick({...delivered,sequences:[q]});
 assert.equal(out.sequences.length,1);assert.equal(out.sequences[0].play_status,"PASS");assert.equal(out.sequences[0].tickets[0].combinations,2**n);assertTicketFloor(out.sequences[0]);
}
console.log("PICK_EVERY_VERIFIED_SEQUENCE_REFERENCE_PASS");
