// A retrospective opportunity benchmark, not an ability prediction or payout.
export const PERFORMANCE_VERSION="DPR1";
export function bestLegalEarnings(horses,results,cap=100000,slots=15){
 if(!Number.isSafeInteger(cap)||cap<100||cap%100||!Number.isSafeInteger(slots)||slots<1||slots>15||horses.size!==results.size)return null;
 const units=cap/100,items=[];
 for(const [id,h] of horses){
  const r=results.get(id);
  if(!r||!Number.isSafeInteger(r.usdCents)||r.usdCents<0||!Number.isSafeInteger(h.salary)||h.salary<=0||h.salary%100)return null;
  if(r.status!=="scratched"&&r.usdCents>0&&h.salary<=cap)items.push([h.salary/100,r.usdCents]);
 }
 // Exact 0/1 cardinality-constrained knapsack. Each horse used at most once.
 const dp=Array.from({length:slots+1},()=>new Float64Array(units+1).fill(-1));
 dp[0][0]=0;let best=0,seen=0;
 for(const [cost,earnings] of items){
  seen++;
  for(let k=Math.min(slots,seen);k>=1;k--){
   const prev=dp[k-1],row=dp[k];
   for(let c=units;c>=cost;c--){const v=prev[c-cost];if(v<0)continue;const next=v+earnings;if(next>row[c])row[c]=next;if(next>best)best=next;}
  }
 }
 return Number.isSafeInteger(best)?best:null;
}
export function performanceRating(earnedCents,benchmarkCents){
 if(!Number.isSafeInteger(earnedCents)||earnedCents<0||!Number.isSafeInteger(benchmarkCents)||benchmarkCents<=0||earnedCents>benchmarkCents)return null;
 return 100*earnedCents/benchmarkCents;
}
