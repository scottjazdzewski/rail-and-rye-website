import {sequenceRaceNumbers} from './pick-sequence-legs.js';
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
 if(!Number.isInteger(s.start_race)||!Number.isInteger(s.end_race)||![3,4,5,6].includes(sequenceRaceNumbers(s).length)||!Array.isArray(s.tickets)||!s.tickets.length)throw Error("PICK_HARD_FLOOR: missing sequence");
 for(const t of s.tickets){
  if(!Array.isArray(t.legs)||t.legs.length!==sequenceRaceNumbers(s).length)throw Error("PICK_HARD_FLOOR: incomplete legs");
  for(const [i,leg] of t.legs.entries()){
   const p=s.review_probabilities?.[String(leg.race_number)],field=s.race_fields?.find(f=>f.race_number===leg.race_number)?.programs;
   if(leg.race_number!==sequenceRaceNumbers(s)[i]||!p||!Array.isArray(leg.programs)||!leg.programs.length||new Set(leg.programs).size!==leg.programs.length||leg.programs.some(k=>!Number.isFinite(p[k])||p[k]<0||p[k]>100||(field&&!field.includes(k)))||leg.programs.reduce((a,k)=>a+p[k],0)<floor-1e-9)throw Error("PICK_HARD_FLOOR: R"+leg.race_number+" below "+floor+"% or invalid");
  }
 }
}

// Customer reference fallback: the upstream reader has already authenticated
// the published edition. Never fabricate a field or edit its source probabilities.
export const PICK_REFERENCE_POLICY="EVERY_VERIFIED_SEQUENCE_V1";
export function buildPassReference(sequence){
 const rr=sequenceRaceNumbers(sequence),n=rr.length;
 if(![3,4,5,6].includes(n)||!Array.isArray(sequence.race_fields)||sequence.race_fields.length!==n)throw Error("PICK_REFERENCE_HOLD: full field required");
 const legs=sequence.race_fields.map((f,i)=>{
  const p=sequence.review_probabilities?.[String(f.race_number)],ps=f.programs;
  if(f.race_number!==rr[i]||!p||!Array.isArray(ps)||!ps.length||new Set(ps).size!==ps.length||Object.keys(p).length!==ps.length||ps.some(k=>!Object.prototype.hasOwnProperty.call(p,k)||!Number.isFinite(p[k])||p[k]<0||p[k]>100)||Math.abs(ps.reduce((a,k)=>a+p[k],0)-100)>1e-6)throw Error("PICK_REFERENCE_HOLD: incomplete or invalid PWIN field");
  return {race_number:f.race_number,entries:ps.map(program_number=>({program_number,pwin:p[program_number]/100}))};
 });
 const old=sequence.tickets?.[0],unit=old?.unit_cents;
 if(!Number.isSafeInteger(unit)||unit<=0)throw Error("PICK_REFERENCE_HOLD: verified denomination required");
 // A minimum-cost compliant rectangle always exists with a complete field.
 const minimal=legs.map(l=>{
  const sorted=[...l.entries].sort((a,b)=>b.pwin-a.pwin||a.program_number.localeCompare(b.program_number));let mass=0;const picks=[];
  for(const e of sorted){mass+=e.pwin;picks.push(e.program_number);if(mass>=.4)break;}
  if(mass<.4)throw Error("PICK_REFERENCE_HOLD: invalid field coverage");
  return {picks,mass};
 });
 const minPicks=minimal.map(x=>x.picks),minCoverage=minimal.map(x=>x.mass),minCombos=minPicks.reduce((a,x)=>a*x.length,1);
 const scale={3:15,4:30,5:60,6:120}[n];
 let selected={picks:minPicks,leg_coverage:minCoverage,combinations:minCombos,total_cents:minCombos*unit,hit_probability:minCoverage.reduce((a,v)=>a*v,1),soft_cost_scale_dollars:scale};
 // Rebalance within the original verified budget when the prior selections
 // are structurally sound; otherwise retain the cheapest safe reference.
 const picks=old?.legs?.map(l=>l.programs);
 if(Array.isArray(picks)&&picks.length===n&&old.legs.every((l,i)=>l.race_number===legs[i].race_number&&Array.isArray(l.programs)&&l.programs.length&&new Set(l.programs).size===l.programs.length&&l.programs.every(k=>legs[i].entries.some(e=>e.program_number===k)))){
  const coverage=legs.map((l,i)=>picks[i].reduce((a,k)=>a+l.entries.find(e=>e.program_number===k).pwin,0)),combos=picks.reduce((a,x)=>a*x.length,1);
  if(Number.isSafeInteger(combos)&&Number.isSafeInteger(combos*unit)&&combos===old.combinations&&combos*unit===old.total_cents){
   const baseline={picks,leg_coverage:coverage,combinations:combos,total_cents:combos*unit,hit_probability:coverage.reduce((a,v)=>a*v,1),soft_cost_scale_dollars:scale};
   selected=enforceTicketFloor(legs,unit,baseline,"PASS").ticket;
  }
 }
 const hit=(100*selected.hit_probability).toFixed(1)+"%";
 const reference={...sequence,play_status:"PASS",hit_rate_display:hit,recommendation:"PASS — not recommended. Compliant reference rebuilt from the verified published field.",reference_rebuilt:true,tickets:[{...old,title:"Rail & Rye Ticket",notes:"Reference only — not recommended.",combinations:selected.combinations,total_cents:selected.total_cents,hit_rate_display:hit,legs:selected.picks.map((programs,i)=>({race_number:legs[i].race_number,programs}))}]};
 assertTicketFloor(reference);
 return reference;
}

// Final release only: no new long-sequence multi-horse ticket below 50%.
// Historical/diagnostic baseline checks retain the existing 40% rule.
export const LONG_SEQUENCE_RELEASE_FLOOR_DATE='2026-12-12';
export function assertLongSequenceReleaseFloor(sequences,date){
 if(typeof date!=='string'||date<LONG_SEQUENCE_RELEASE_FLOOR_DATE)return;
 if(!Array.isArray(sequences)||!sequences.length)throw Error('PICK_LONG_RELEASE_FLOOR: missing menu');
 for(const s of sequences){
  assertTicketFloor(s);
  if(sequenceRaceNumbers(s).length<5)continue;
  for(const t of s.tickets)for(const l of t.legs){
   if(l.programs.length===1)continue; // existing independent single rules remain mandatory
   const p=s.review_probabilities[String(l.race_number)];
   const coverage=l.programs.reduce((v,k)=>v+p[k],0);
   if(coverage<50-1e-9)throw Error('PICK_LONG_RELEASE_FLOOR: R'+l.race_number+' multi-horse coverage below 50% ('+s.play_status+')');
  }
 }
}
