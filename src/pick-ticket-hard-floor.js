// Mandatory coverage floor for ALL displayed Rail & Rye constructed tickets.
// Unconstrained V3.4 is retained for research. PASS is not an exemption.
import {normalizeV32Legs} from "./pick-tickets-v32.js";
import {sequenceQuality} from "./pick-tickets-sqr.js";
export const minimumCoverage=n=>.40;
export function enforceTicketFloor(input,unit,baseline,classification){
 const legs=normalizeV32Legs(input),floor=minimumCoverage(legs.length);
 // Avoid concentrating budget in one very wide leg while leaving a fragile anchor.
 const imbalanced=Math.min(...baseline.leg_coverage)<.50&&Math.max(...baseline.leg_coverage)-Math.min(...baseline.leg_coverage)>.35;
 if(!imbalanced&&baseline.leg_coverage.every(v=>v>=floor))return {ticket:baseline,classification};
 let dp=new Map([[1,{hit:1,picks:[],coverage:[]}]]),minimum=1;
 const options=legs.map(l=>{
  const e=[...l.entries].sort((a,b)=>b.pwin-a.pwin||a.program.localeCompare(b.program)),opts=[];let mass=0;
  for(let i=0;i<e.length;i++){mass+=e[i].pwin;if(mass>=floor)opts.push({k:i+1,mass,picks:e.slice(0,i+1).map(x=>x.program)});}
  if(!opts.length)throw Error("No compliant field");minimum*=opts[0].k;return opts;
 });
 // Preserve budget if possible. Otherwise only show cheapest compliant reference, never upgrade PASS.
 const cap=Math.max(baseline.combinations,minimum);
 for(const opts of options){
  const next=new Map();
  for(const [k,x] of dp)for(const o of opts){const z=k*o.k;if(z>cap)continue;const v={hit:x.hit*o.mass,picks:[...x.picks,o.picks],coverage:[...x.coverage,o.mass]};if(!next.has(z)||v.hit>next.get(z).hit)next.set(z,v);}
  dp=next;
 }
 let best=null,score=-Infinity;
 for(const [k,x] of dp){const v=Math.log(x.hit)-k*unit/100/baseline.soft_cost_scale_dollars;if(v>score){score=v;best={...baseline,picks:x.picks,leg_coverage:x.coverage,combinations:k,total_cents:k*unit,hit_probability:x.hit};}}
 if(baseline.leg_coverage.every(v=>v>=floor)&&best&&best.hit_probability<baseline.hit_probability*.95)return {ticket:baseline,classification};
 if(!best||!best.leg_coverage.every(v=>v>=floor))throw Error("Hard coverage floor failed");
 return {ticket:best,classification:classification==="PASS"||minimum>baseline.combinations?"PASS":sequenceQuality(input,best).classification};
}
export function assertTicketFloor(s){
 const n=s.end_race-s.start_race+1,floor=100*minimumCoverage(n);
 for(const t of s.tickets||[])for(const leg of t.legs||[]){
  const p=s.review_probabilities?.[String(leg.race_number)];
  if(!p||!leg.programs?.length||leg.programs.some(k=>typeof p[k]!=="number")||leg.programs.reduce((a,k)=>a+p[k],0)<floor-1e-9)throw Error("PICK_HARD_FLOOR: R"+leg.race_number+" below "+floor+"%");
 }
}
