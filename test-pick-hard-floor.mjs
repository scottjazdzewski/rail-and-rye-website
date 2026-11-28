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
