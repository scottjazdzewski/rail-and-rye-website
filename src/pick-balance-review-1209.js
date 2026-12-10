// Date-scoped independent arithmetic for an owner-authorized historical
// review. This does not modify the prospective Pick canon or TRI/F4.
import {verifyFinishedSequence} from './finished-pick-delivery.js';
export const BALANCE_1209_AUTHORITY='RR-PICK-three-track-balance-owner-2026-12-09';
export const BALANCE_1209_POLICY='RR-PICK-BALANCE-REVIEW-2026-12-09-V2';
export const BALANCE_1209_PACKET='46125ac7746de4bde2b6c345a0226612e799772d2d2edde0d4d21e928165a175';
export const balance1209Tracks={'Delta Downs':10,'Mountaineer':5,'Turfway Park':12};
const EPS=1e-10,need=(x,m)=>{if(!x)throw Error('BALANCE_1209: '+m);},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<EPS;
const product=a=>a.reduce((x,y)=>x*y,1),sum=a=>a.reduce((x,y)=>x+y,0),scale={3:15,4:30,5:60,6:120},single={3:[.4,.12],4:[.45,.15],5:[.5,.20],6:[.5,.20]};
// Recompute the eligible depth rectangles and the actual pairwise tradeoff.
// Independent verification only; no public selection-generator endpoint.
export function verifyBalance1209(parent,next,row){
 verifyFinishedSequence(next,parent);
 const o=parent.tickets[0],t=next.tickets[0],n=o.legs.length,u=o.unit_cents;
 need(row&&row.status===parent.play_status&&next.play_status===parent.play_status&&o.role===t.role&&o.title===t.title&&eq(row.menu,[parent.name,parent.start_race,parent.end_race,u]),'sequence identity');
 const r=o.legs.map(l=>Object.entries(parent.review_probabilities[String(l.race_number)]).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:a[0]>b[0]?1:0)));
 const mass=r.map(a=>[0,...a.map((_,i)=>sum(a.slice(0,i+1).map(v=>v[1]))/100)]);
 const old=o.legs.map(l=>l.programs.length),N=product,H=d=>product(d.map((k,i)=>mass[i][k])),baseUnit=n===3?1:.5,eff=baseUnit*Math.pow(u/100/baseUnit,.25),objective=d=>Math.log(H(d))-N(d)*eff/scale[n],base=objective(old);
 const floors=r.map((a,j)=>{
  if(old[j]===1)return 1;
  const m=a.length,opts=[];
  for(let k=1;k<=m;k++){
   const h=mass[j][k];
   if(h<.4-EPS||k===1&&(h<single[n][0]-EPS||h-(a[1]?.[1]??0)/100<single[n][1]-EPS))continue;
   opts.push({k,v:k<m?(h-k/m)**2/(k*(m-k)):0});
  }
  const mx=Math.max(...opts.map(o=>o.v));
  return Math.max(2,opts.find(o=>o.v>=mx-1e-12).k);
 });
 need(eq(row.floors,floors)&&eq(row.prior_path,o.legs.map(l=>l.programs))&&row.prior_N===N(old)&&close(row.prior_H,H(old)),'prior review binding');
 for(const [j,k] of old.entries())need(eq(o.legs[j].programs,r[j].slice(0,k).map(v=>v[0]))&&mass[j][k]>=.4-EPS,'prior ranked field');
 let current=old,steps=[];
 const cmp=(a,b)=>{for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>1e-12)return a[i]-b[i];return 0;};
 while(true){
  let best=null;
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
   if(i===j)continue;
   const a=current[i],b=current[j],ca=mass[i][a],cb=mass[j][b];
   if(a<5||b<2||b===r[j].length||r[j][b][1]<=r[i][a-1][1]+EPS||ca<=cb)continue;
   for(let x=2;x<a;x++)for(let y=b+1;y<=r[j].length;y++){
    const d=[...current];d[i]=x;d[j]=y;
    const mi=mass[i][x],mj=mass[j][y];
    if(mi<.4-EPS||N(d)>N(old)||N(d)>N(current)||H(d)<.75*H(old)||objective(d)<base+Math.log(.95)-EPS||Math.min(mi,mj)<=cb+EPS||Math.abs(mi-mj)>=ca-cb-EPS)continue;
    const removed=sum(r[i].slice(x,a).map(v=>v[1]))/(a-x),admitted=sum(r[j].slice(b,y).map(v=>v[1]))/(y-b);
    if(removed>=admitted-EPS)continue;
    const rank=[Number(x>=floors[i]),Math.min(mi,mj)-cb,-Math.abs(mi-mj),objective(d),-N(d),...d.map(k=>-k),...d,i,j];
    if(!best||cmp(rank,best.rank)>0)best={rank,d,i,j};
   }
  }
  if(!best)break;
  const {d,i,j}=best;
  steps.push({donor:o.legs[i].race_number,recipient:o.legs[j].race_number,from:current,to:d,tail:r[i][current[i]-1][1],omitted:r[j][current[j]][1],core_exception:Math.max(0,floors[i]-d[i])});current=d;
  need(steps.length<=20,'nonterminating balance review');
 }
 const path=r.map((a,j)=>a.slice(0,current[j]).map(v=>v[0]));
 need(Array.isArray(row.steps)&&row.steps.length===steps.length,'missing pair review');
 for(const [i,q] of steps.entries()){
  const w=row.steps[i];
  need(w&&w.donor===q.donor&&w.recipient===q.recipient&&eq(w.from,q.from)&&eq(w.to,q.to)&&close(w.tail,q.tail)&&close(w.omitted,q.omitted)&&w.core_exception===q.core_exception,'pair witness');
 }
 need(eq(row.path,path)&&eq(t.legs.map(l=>l.programs),path)&&row.N===N(current)&&t.combinations===row.N&&close(row.H,H(current))&&close(row.objective_delta,objective(current)-base),'final balance outcome');
 need(current.every((k,j)=>old[j]===1?k===1:k>=2)&&current.every((k,j)=>mass[j][k]>=.4-EPS),'single mask and coverage');
 return {changed:steps.length>0,coreExceptions:steps.filter(s=>s.core_exception>0).length,oldN:N(old),N:N(current),oldH:H(old),H:H(current)};
}
