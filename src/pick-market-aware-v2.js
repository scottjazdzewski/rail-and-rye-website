// Market-aware construction research, not a certified payout forecast or release authority.
import {constructProductionCard,fieldSizeConstructionScale} from "./pick-tickets-v34.js";
import {sequenceQuality} from "./pick-tickets-sqr.js";
import {assertTicketFloor} from "./pick-ticket-hard-floor.js";
export const MARKET_CONSTRUCTION_VERSION="MAC-2.0-PROVISIONAL";
const eps=1e-12;
const scenarios=[0.8,1,1.2];
// Geometric dividend proxy is a risk-sensitive construction statistic, not a forecast.
const need=(v,m)=>{if(!v)throw Error("MAC: "+m)};
export function parseNetOdds(v){const a=String(v??"").trim().toUpperCase();if(["EVEN","EVENS","EV","E"].includes(a))return 1;const m=a.match(/^(\d+(?:\.\d+)?)\s*[-/:]\s*(\d+(?:\.\d+)?)$/);if(m&&+m[2]>0)return +m[1]/+m[2];const n=Number(a);if(a&&Number.isFinite(n)&&n>=0)return n;throw Error("MAC: missing or invalid public price");}
const sum=a=>a.reduce((s,x)=>s+x,0);
const rank=(a,b)=>b.p-a.p||(a.program<b.program?-1:a.program>b.program?1:0);
function marketLeg(f,s,race){
 need(race&&race.entries.length===f.programs.length,"field size mismatch");
 const a=f.programs.map(program=>{const e=race.entries.find(e=>String(e.program_number)===String(program));need(e,"missing market interest");const p=s.review_probabilities[String(f.race_number)][program]/100;need(Number.isFinite(p)&&Math.abs(p-e.win_probability_exact/100)<=1e-8,"source PWIN mismatch");return {program:String(program),p,raw:1/(1+parseNetOdds(e.expected_final_line??e.morning_line))}});
 need(new Set(a.map(e=>e.program)).size===a.length&&Math.abs(sum(a.map(e=>e.p))-1)<1e-6,"invalid field");
 const den=scenarios.map(z=>sum(a.map(e=>e.raw**z)));
 return a.map(e=>({...e,q:scenarios.map((z,i)=>e.raw**z/den[i])})).sort(rank);
}
function option(a,programs){const b=a.filter(e=>programs.includes(e.program)),h=sum(b.map(e=>e.p));need(b.length===programs.length&&h>0,"invalid selection");return {programs:[...programs],k:b.length,h,logDiv:scenarios.map((_,i)=>sum(b.map(e=>-e.p*Math.log(e.q[i])))/h),publicMass:scenarios.map((_,i)=>sum(b.map(e=>e.q[i])))}}
function metrics(os,unit,takeout,scale){const n=os.reduce((a,b)=>a*b.k,1),h=os.reduce((a,b)=>a*b.h,1),cost=n*unit/100;const logDiv=scenarios.map((_,i)=>Math.log(unit/100*(1-takeout))+sum(os.map(o=>o.logDiv[i]))),logWorst=Math.min(...logDiv),ratio=Math.exp(logWorst-Math.log(cost));const score=Math.log(h)+.5*Math.log(Math.log1p(ratio))-cost/scale;
 return {n,h,cost,score,conservativeGeometricDividend:Math.exp(logWorst),breakEvenDividend:cost/h,publicCoverage:scenarios.map((_,i)=>os.reduce((a,b)=>a*b.publicMass[i],1)),counts:os.map(o=>o.k)};
}
export function constructMarketAwareCardV2(sequences,{date,marketRaces,takeout=.20}={}){
 need(typeof date==="string"&&Array.isArray(marketRaces)&&takeout>=0&&takeout<1,"invalid market source");
 const base=constructProductionCard(sequences,{date,csfVersion:"CSF-1.4"}),core=new Map();
 for(const [i,r] of base.entries())for(const [j,ps] of r.ticket.picks.entries()){const n=sequences[i].start_race+j,len=r.ticket.picks.length,old=core.get(n);if(!old||len<old.len||len===old.len&&ps.length>old.ps.length)core.set(n,{len,ps});}
 return sequences.map((s,i)=>{
 const incumbent=base[i],t=incumbent.ticket,unit=s.tickets[0].unit_cents,legs=s.race_fields.map(f=>({race_number:f.race_number,entries:f.programs.map(program_number=>({program_number,pwin:s.review_probabilities[String(f.race_number)][program_number]/100}))})),legacyScale=t.soft_cost_scale_dollars;
 const markets=s.race_fields.map(f=>marketLeg(f,s,marketRaces.find(r=>r.race_number===f.race_number)));
 // Market effective field count = exp(entropy); combined complexity multiplies across legs.
 const effective=markets.map(a=>Math.exp(-sum(a.map(e=>e.q[1]*Math.log(e.q[1])))));
 const complexity=effective.reduce((a,b)=>a*b,1),reference=6**markets.length;
 const scale=Math.max(legacyScale,fieldSizeConstructionScale(legs).base*Math.sqrt(complexity/reference));
 const anchor=markets.map((a,j)=>option(a,t.picks[j])),original=metrics(anchor,unit,takeout,scale);
 let best=original,bestOpts=anchor,visited=0;
 const options=markets.map((a,j)=>{const must=t.picks[j].filter(p=>core.get(s.start_race+j).ps.includes(p));const os=[],seen=new Set();for(const power of [0,.35,.7]){const ranked=[...a].sort((x,y)=>y.p/(y.q[1]**power)-x.p/(x.q[1]**power)||rank(x,y));for(let k=1;k<=a.length;k++){const p=[...new Set([...must,...ranked.slice(0,k).map(e=>e.program)])].sort();const key=p.join("|");if(seen.has(key))continue;seen.add(key);const o=option(a,p);if(o.h>=.4-eps)os.push(o);}}if(!os.some(o=>o.programs.length===anchor[j].programs.length&&o.programs.every(p=>anchor[j].programs.includes(p))))os.push(anchor[j]);return os.filter((x,i)=>!os.some((y,k)=>k!==i&&x.k===y.k&&y.h>=x.h&&y.logDiv.every((v,l)=>v>=x.logDiv[l])&&(y.h>x.h||y.logDiv.some((v,l)=>v>x.logDiv[l])))).sort((a,b)=>a.k-b.k||b.h-a.h);});
 const minSuffix=[1],maxLogSuffix=[0],maxHitSuffix=[1];for(let j=options.length-1;j>=0;j--){minSuffix.unshift(minSuffix[0]*Math.min(...options[j].map(o=>o.k)));maxLogSuffix.unshift(maxLogSuffix[0]+Math.max(...options[j].flatMap(o=>o.logDiv)));maxHitSuffix.unshift(maxHitSuffix[0]*Math.max(...options[j].map(o=>o.h)));}
 function visit(j,n,h,logs,os){const minCost=n*minSuffix[j]*unit/100;const maxLog=Math.log(unit/100*(1-takeout))+Math.min(...logs)+maxLogSuffix[j];const bound=Math.log(h*maxHitSuffix[j])+.5*Math.log(Math.log1p(Math.exp(maxLog-Math.log(minCost))))-minCost/scale;if(bound<best.score-eps)return;
 if(j===options.length){visited++;const m=metrics(os,unit,takeout,scale);if(m.h<t.hit_probability*.85-eps||m.cost>=original.cost-eps&&m.h<t.hit_probability-eps)return;if(m.score>best.score+eps||(Math.abs(m.score-best.score)<=eps&&m.cost<best.cost-eps)){best=m;bestOpts=os;}return;}
 for(const o of options[j])visit(j+1,n*o.k,h*o.h,logs.map((v,k)=>v+o.logDiv[k]),[...os,o]);}
 visit(0,1,1,[0,0,0],[]);
 const picks=bestOpts.map(o=>o.programs),ticket={...t,picks,combinations:best.n,total_cents:Math.round(best.cost*100),hit_probability:best.h,leg_coverage:bestOpts.map(o=>o.h)};
 const classification=incumbent.classification==="PASS"?"PASS":sequenceQuality(legs,ticket).classification;
 const hit=(100*best.h).toFixed(1)+"%",sequence={...incumbent.sequence,play_status:classification,hit_rate_display:hit,tickets:[{...incumbent.sequence.tickets[0],combinations:best.n,total_cents:ticket.total_cents,hit_rate_display:hit,legs:picks.map((programs,j)=>({race_number:s.start_race+j,programs}))}]};assertTicketFloor(sequence);
 return {sequence,ticket,classification,marketAudit:{version:MARKET_CONSTRUCTION_VERSION,field:fieldSizeConstructionScale(legs),effectiveFields:effective,marketComplexity:complexity,referenceComplexity:reference,adaptiveScale:scale,legacyScale,assumedTakeout:takeout,priceScenarios:scenarios,priceSource:"EXPECTED_FINAL_LINE_IF_SUPPLIED_ELSE_MORNING_LINE",incumbent:original,selected:best,visited,changed:picks.some((ps,j)=>ps.length!==t.picks[j].length||ps.some(p=>!t.picks[j].includes(p))),publication_qualified:false}};
 });
}
