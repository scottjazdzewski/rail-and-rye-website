// Preserve ordinary 03:00 ET release and half-hour late-stage retries.
export function catalogCyclePolicy(hour,minute){
 const rollover=hour===3&&minute<=20;
 return {catalogDue:minute===0||minute===30||rollover,rollover,
  repairDue:(hour===3&&minute===20)||(hour===9&&minute===0),
  bundleFallback:minute===0||rollover};
}
export async function runCatalogCycle(policy,actions){
 if(!policy.catalogDue)return {changed:0,failures:[],bundles:false};
 let changed=0;const failures=[];
 const run=async name=>{try{const r=await actions[name]();changed+=Number(r?.registered||0)+Number(r?.prepared||0)+Number(r?.synced_count||0)+(r?.applied?1:0);return true;}catch(e){failures.push(name+': '+String(e?.message||e).slice(0,100));return false;}};
 for(const name of ['price','cards','pick','radar','target','extraPick','extraCards1','extraCards2','earlyCards','repairBundle'])await run(name);
 if(policy.repairDue)await run('recoverCatalog');
 const bundles=changed>0||policy.bundleFallback;
 if(bundles)await run('bundles');
 return {changed,failures,bundles};
}
