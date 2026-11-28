// Permanent production rule. Frozen PWIN and V3.4 research are not changed.
import {normalizeV32Legs} from "./pick-tickets-v32.js";
import {sequenceQuality} from "./pick-tickets-sqr.js";
export const PICK_CONSTRUCTION_LOCK="BALANCED_40_ALL_LABELS_V1";
export const minimumCoverage=()=>.40;
const spread=x=>Math.max(...x)-Math.min(...x);
export function enforceTicketFloor(input,unit,baseline,classification){
 const legs=normalizeV32Legs(input),floor=.4;
 const valid=baseline.leg_coverage.every(v=>v>=floor);
 const imbalanced=Math.min(...baseline.leg_coverage)<.50&&spread(baseline.leg_coverage)>.35;
 if(valid&&!imbalanced)return {ticket:baseline,classification};
 let minimum=1;
 const options=legs.map(l=>{
  const e=[...l.entries].sort((a,b)=>b.pwin-a.pwin||a.program.localeCompare(b.program)),opts=[];let mass=0;
  for(let i=0;i<e.length;i++){mass+=e[i].pwin;if(mass>=floor)opts.push({k:i+1,mass,picks:e.slice(0,i+1).map(x=>x.program)});}
  if(!opts.length)throw Error("No compliant field");minimum*=opts[0].k;return opts;
 });
 const cap=Math.max(baseline.combinations,minimum);
 // Keep Pareto alternatives for weakest-leg coverage: same total combos alone
 // cannot distinguish a balanced ticket from a heavily concentrated one.
 let dp=new Map([["1|1|0",{n:1,hit:1,picks:[],coverage:[],min:1,max:0}]]);
 for(const opts of options){
  const next=new Map();
  for(const x of dp.values())for(const o of opts){
   const n=x.n*o.k;if(n>cap)continue;
   const v={n,hit:x.hit*o.mass,picks:[...x.picks,o.picks],coverage:[...x.coverage,o.mass],min:Math.min(x.min,o.mass),max:Math.max(x.max,o.mass)};
   const key=n+"|"+v.min+"|"+v.max;if(!next.has(key)||v.hit>next.get(key).hit)next.set(key,v);
  }
  dp=next;
 }
 const xs=[...dp.values()];if(!xs.length)throw Error("Hard coverage floor failed");
 const objective=x=>Math.log(x.hit)-x.n*unit/100/baseline.soft_cost_scale_dollars;
 const bestObj=Math.max(...xs.map(objective));
 // Within 5% of best cost-adjusted modeled objective, prefer stronger weakest leg,
 // then narrower spread, then objective. Do not spend extra if same budget works.
 const near=xs.filter(x=>objective(x)>=bestObj+Math.log(.95));
 near.sort((a,b)=>b.min-a.min||(a.max-a.min)-(b.max-b.min)||objective(b)-objective(a)||a.n-b.n);
 const x=near[0],best={...baseline,picks:x.picks,leg_coverage:x.coverage,combinations:x.n,total_cents:x.n*unit,hit_probability:x.hit};
 if(valid&&(best.hit_probability<baseline.hit_probability*.95||spread(best.leg_coverage)>=spread(baseline.leg_coverage)))return {ticket:baseline,classification};
 return {ticket:best,classification:classification==="PASS"||minimum>baseline.combinations?"PASS":sequenceQuality(input,best).classification};
}
export function assertTicketFloor(s){
 const floor=40;
 if(!Number.isInteger(s.start_race)||!Number.isInteger(s.end_race)||![3,4,5,6].includes(s.end_race-s.start_race+1)||!Array.isArray(s.tickets)||!s.tickets.length)throw Error("PICK_HARD_FLOOR: missing sequence");
 for(const t of s.tickets){
  if(!Array.isArray(t.legs)||t.legs.length!==s.end_race-s.start_race+1)throw Error("PICK_HARD_FLOOR: incomplete legs");
  for(const [i,leg] of t.legs.entries()){
   const p=s.review_probabilities?.[String(leg.race_number)],field=s.race_fields?.find(f=>f.race_number===leg.race_number)?.programs;
   if(leg.race_number!==s.start_race+i||!p||!Array.isArray(leg.programs)||!leg.programs.length||new Set(leg.programs).size!==leg.programs.length||leg.programs.some(k=>!Number.isFinite(p[k])||p[k]<0||p[k]>100||(field&&!field.includes(k)))||leg.programs.reduce((a,k)=>a+p[k],0)<floor-1e-9)throw Error("PICK_HARD_FLOOR: R"+leg.race_number+" below "+floor+"% or invalid");
  }
 }
}
