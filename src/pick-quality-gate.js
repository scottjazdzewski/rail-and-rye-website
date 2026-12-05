// Independent finished-ticket QA. No TRI scoring or production selection generator.
import {verifyFinishedSequence} from './finished-pick-delivery.js';
export const PICK_QUALITY_POLICY='RR-PICK-1.1-QUALITY-2026-12-05';
export const QUALITY_START='2026-12-06';
export const requiresPickQuality=date=>typeof date==='string'&&date>=QUALITY_START;
const need=(ok,m)=>{if(!ok)throw Error('PICK_QUALITY: '+m)};
const EPS=1e-10,scale={3:15,4:30,5:60,6:120},single={3:[.50,.12],4:[.55,.15],5:[.60,.20],6:[.60,.20]};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const menu=s=>[s.name,s.start_race,s.end_race,s.tickets[0].unit_cents];
const ranked=p=>Object.entries(p).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:a[0]>b[0]?1:0));
function legOptions(p,n,min){
 const r=ranked(p),out=[];let mass=0;
 for(let k=1;k<=r.length;k++){
  mass+=r[k-1][1]/100;
  if(k<min||mass<.4-EPS||k===1&&(mass<single[n][0]-EPS||mass-(r[1]?.[1]??0)/100<single[n][1]-EPS))continue;
  out.push({k,h:mass});
 }return out;
}
// Independent numeric frontier: retain highest hit probability for each exact
// combination count and single mask. Does not generate or return horse selections.
function frontier(s,mins){
 const n=s.end_race-s.start_race+1,opts=mins.map((m,i)=>legOptions(s.review_probabilities[String(s.start_race+i)],n,m)),best=new Map();
 for(let mask=0;mask<2**n;mask++){
  let joint=1,ok=true;
  const chosen=opts.map((a,i)=>a.filter(o=>(o.k===1)===Boolean(mask&(1<<i))));
  for(let i=0;i<n;i++){if(!chosen[i].length){ok=false;break;}if(mask&(1<<i))joint*=chosen[i][0].h;}
  if(!ok||n>=5&&joint<.4-EPS)continue;
  let dp=new Map([[1,1]]);
  for(const a of chosen){const next=new Map();for(const [N,H] of dp)for(const o of a){const k=N*o.k,h=H*o.h;if(h>(next.get(k)??-1))next.set(k,h);}dp=next;}
  for(const [N,H] of dp)if(H>(best.get(N)??-1))best.set(N,H);
 }
 need(best.size>0,'no admissible frontier');return best;
}
export function verifyQualityTrack(sequences,audit){
 need(Array.isArray(sequences)&&sequences.length>0&&Array.isArray(audit)&&audit.length===sequences.length,'every sequence requires private QA record');
 const refs=new Map(),fields=new Map(),seen=new Set();
 for(const s of sequences){
  verifyFinishedSequence(s,s);const n=s.end_race-s.start_race+1,k=JSON.stringify(menu(s));need(!seen.has(k)&&[3,4,5,6].includes(n),'menu duplicate');seen.add(k);
  for(const l of s.tickets[0].legs){const p=s.review_probabilities[String(l.race_number)],r=ranked(p);need(same(l.programs,r.slice(0,l.programs.length).map(x=>x[0])),'ranked horse fidelity');
   const prior=fields.get(l.race_number);need(!prior||same(prior,r),'full race field drift');fields.set(l.race_number,r);
   if(n===3)refs.set(l.race_number,Math.max(refs.get(l.race_number)??0,l.programs.length));
  }
 }
 let omissions=0;
 for(const [i,s] of sequences.entries()){
  const a=audit[i],t=s.tickets[0],n=s.end_race-s.start_race+1;
  const N=t.combinations,H=t.legs.reduce((h,l)=>h*l.programs.reduce((v,p)=>v+s.review_probabilities[String(l.race_number)][p]/100,0),1);
  need(a&&same(a.menu,menu(s))&&a.combinations===N&&a.cost_cents===t.total_cents&&Math.abs(a.hit-H)<EPS&&same(a.depths,t.legs.map(l=>l.programs.length)),'audit math mismatch');
  const ref=t.legs.map(l=>n===3?0:refs.get(l.race_number)??0),mins=a.minimum_depths;
  // P3s may reference prior P3s in private construction. Recompute their
  // continuity against earlier P3s in chronological menu order separately.
  const earlier=sequences.filter(q=>q.end_race-q.start_race===2&&(q.start_race<s.start_race||q.start_race===s.start_race&&sequences.indexOf(q)<i));
  if(n===3)for(let j=0;j<n;j++)ref[j]=Math.max(0,...earlier.flatMap(q=>q.tickets[0].legs.filter(l=>l.race_number===s.start_race+j).map(l=>l.programs.length)));
  need(same(a.reference_depths,ref)&&Array.isArray(mins)&&mins.length===n&&mins.every((v,j)=>Number.isSafeInteger(v)&&v>=Math.max(1,Math.min(2,ref[j]))&&v<=Math.max(1,ref[j])),'core reference constraints');
  let joint=1;for(const [j,l] of t.legs.entries()){
   const opts=legOptions(s.review_probabilities[String(l.race_number)],n,mins[j]);const o=opts.find(o=>o.k===l.programs.length);need(o,'weak single or insufficient leg coverage');if(o.k===1)joint*=o.h;
  }need(n<5||joint>=.4-EPS,'compound single risk');
  const effective=(n===3?1:.5)*Math.pow(t.unit_cents/100/(n===3?1:.5),.25),objective=(k,h)=>Math.log(h)-k*effective/scale[n];
  const f=frontier(s,mins),best=Math.max(...[...f].map(([k,h])=>objective(k,h)));
  need(Math.abs((f.get(N)??-1)-H)<EPS&&objective(N,H)>=best-EPS,'not whole-sequence optimal');
  need(Array.isArray(a.omissions),'omission evidence missing');let count=0;
  for(let j=0;j<n;j++)if(t.legs[j].programs.length<ref[j]){
   const trial=[...mins];trial[j]=ref[j];const alternative=[...frontier(s,trial)].filter(([k])=>k<=N).sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0],x=a.omissions.find(v=>v.race===s.start_race+j);
   need(x&&alternative&&H>alternative[1]+EPS&&Math.abs(x.keep_hit-alternative[1])<EPS&&x.keep_combinations<=N&&x.chosen_combinations===N&&Math.abs(x.chosen_hit-H)<EPS,'unjustified shorter-sequence omission');count++;
  }need(a.omissions.length===count,'omission audit inventory');omissions+=count;
 }
 return {sequences:sequences.length,omissions};
}
