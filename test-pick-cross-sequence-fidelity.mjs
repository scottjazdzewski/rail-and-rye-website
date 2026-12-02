import assert from 'node:assert/strict';
import {reconcileCrossSequenceFidelity,usesCSF,usesCSFBudget} from './src/pick-cross-sequence-fidelity.js';
import {constructProductionCard} from './src/pick-tickets-v34.js';
import {assertTicketFloor} from './src/pick-ticket-hard-floor.js';
const data={3:[['2',.34],['3',.297],['1',.20],['4',.163]],4:[['3',.32],['4',.286],['5',.169],['1',.12],['2',.105]],5:[['5',.32],['1',.288],['2',.234],['3',.10],['4',.058]],6:[['4',.28],['3',.247],['7',.172],['1',.16],['2',.141]],7:[['3',.24],['6',.215],['2',.186],['4',.145],['5',.126],['1',.088]],8:[['4',.27],['1',.243],['2',.20],['3',.17],['5',.117]]};
const row=(start,picks,unit,scale)=>{
 const legs=picks.map((_,i)=>({race_number:start+i,entries:data[start+i].map(([program_number,pwin])=>({program_number,pwin}))}));
 const cov=picks.map((a,i)=>a.reduce((n,k)=>n+data[start+i].find(e=>e[0]===k)[1],0)),n=picks.reduce((n,a)=>n*a.length,1);
 return {legs,unit,baseline:{classification:'CONDITIONAL',ticket:{picks,leg_coverage:cov,combinations:n,total_cents:n*unit,hit_probability:cov.reduce((n,v)=>n*v,1),soft_cost_scale_dollars:scale}}};
};
const rows=[row(3,[['2','3'],['3','4','5'],['5','1','2']],50,15),row(4,[['3','4'],['5','1'],['4','3'],['3','6','2'],['4','1']],50,60),row(3,[['2','3'],['3','4'],['5','1','2'],['4','3','7'],['3','6','2','4','5'],['4','1']],20,120)];
const output=reconcileCrossSequenceFidelity(rows);
assert.ok(output[2].ticket.picks[1].includes('5'),'R4 connector must survive in feasible P6');
assert.ok(output[2].ticket.picks[4].length<5,'P6 must reduce excessive spread to fund connector');
for(const [i,x] of output.entries()){const b=rows[i].baseline.ticket;assert.ok(x.ticket.total_cents<=b.total_cents);assert.ok(x.ticket.hit_probability>=b.hit_probability*.85-1e-12);assert.ok(x.ticket.leg_coverage.every(v=>v>=.4));assert.ok(x.audit.largest_connector_omission_after<=x.audit.largest_connector_omission_before+1e-12);}
assert.equal(usesCSF('2026-12-01'),false);assert.equal(usesCSF('2026-12-02'),true);
const seq=rows.map(r=>({name:'Pick '+r.legs.length,start_race:r.legs[0].race_number,end_race:r.legs.at(-1).race_number,race_fields:r.legs.map(l=>({race_number:l.race_number,programs:l.entries.map(e=>e.program_number)})),review_probabilities:Object.fromEntries(r.legs.map(l=>[l.race_number,Object.fromEntries(l.entries.map(e=>[e.program_number,e.pwin*100]))])),tickets:[{unit_cents:r.unit,legs:[]}]}));
const a=constructProductionCard(seq,{date:'2026-12-02'}),b=constructProductionCard(seq,{date:'2026-12-02'});assert.deepEqual(a,b);for(const x of a)assertTicketFloor(x.sequence);
const bad=structuredClone(rows);bad[1].legs[0].entries[0].pwin+=.01;bad[1].legs[0].entries[1].pwin-=.01;assert.throws(()=>reconcileCrossSequenceFidelity(bad),/conflicting overlapping field/);
console.log('CSF_REGRESSION_PASS',JSON.stringify(output.map((x,i)=>({before:rows[i].baseline.ticket.total_cents,after:x.ticket.total_cents,omission:x.audit.core_omission_after,changed:x.audit.changed}))));

assert.equal(usesCSFBudget('2026-12-02'),false);assert.equal(usesCSFBudget('2026-12-03'),true);
const flex=constructProductionCard(seq,{date:'2026-12-03',csfVersion:'CSF-1.1'});for(const [i,x] of flex.entries()){const old=a[i],base=constructProductionCard(seq,{date:'2026-12-01'})[i].ticket;assertTicketFloor(x.sequence);assert.ok(x.ticket.combinations<=Math.floor(base.combinations*1.25));assert.ok(x.ticket.hit_probability>=base.hit_probability*.85-1e-12);assert.ok(Math.log(x.ticket.hit_probability/base.hit_probability)-(x.ticket.total_cents-base.total_cents)/100/base.soft_cost_scale_dollars>=Math.log(.9)-1e-12);if(x.audit.budget_flex_used){assert.ok(x.audit.largest_connector_omission_after<old.audit.largest_connector_omission_after-1e-12);assert.ok(x.ticket.hit_probability>=old.ticket.hit_probability-1e-12);}}
