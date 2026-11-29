// Single source for Fantasy preview and server-side beta entry validation. No premium runner probabilities.
export async function fantasyPreviewResponse(env,url){
        // Fixed, source-neutral design snapshot. Never reads private model outputs.
        const date="2026-11-29";
        const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"}});
        const asset=new URL("/fantasy/slate-"+date+".json",url);
        const stored=await env.ASSETS.fetch(new Request(asset.toString()));
        if(!stored.ok)return response({date,races:[],complete:false,serverTime:Date.now()},503);
        const data=await stored.json();
        if(data.date!==date||data.races?.length!==76||data.races.reduce((a,r)=>a+r.horses.length,0)!==697)return response({date,races:[],complete:false,serverTime:Date.now()},503);
        // Read only the same published Race Cards metadata; never return runner metrics or probabilities.
        const canonicalTrack=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
        const aliases={"belmontpark":["belmontpark","belmontataqueduct","belmont","aqueduct"],"churchilldowns":["churchilldowns"],"delmar":["delmar"],"gulfstreampark":["gulfstreampark","gulfstream"],"laurelpark":["laurelpark","laurel"],"mountaineer":["mountaineer","mountaineercasinoresort","mountaineerpark"],"mahoningvalley":["mahoningvalley","mahoningvalleyracecourse","hollywoodgamingatmahoningvalley"],"woodbine":["woodbine"]};
        const foldName=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
        const program=s=>String(s||"").trim().toUpperCase();
        const key=(p,n)=>program(p)+"|"+foldName(n);
        const meta={};const prefix="projections/dashboard/"+date+"/";
        try{
          const listed=await env.CARDS_BUCKET.list({prefix,limit:100});
          const published=(await Promise.all((listed.objects||[]).filter(o=>o.key.endsWith(".json")).map(async o=>{try{const obj=await env.CARDS_BUCKET.get(o.key);return obj?await obj.json():null;}catch{return null;}}))).filter(x=>x?.race_date===date&&Array.isArray(x.races));
          for(const r of data.races){
            const id=r.track+"-"+r.num,allowed=aliases[canonicalTrack(r.track)]||[canonicalTrack(r.track)];
            const matches=published.filter(c=>allowed.includes(canonicalTrack(c.track_name)));
            if(matches.length!==1)continue;
            const card=matches[0],race=card.races.find(x=>Number(x.race_number)===r.num);
            if(!race||!Array.isArray(race.entries))continue;
            const active=new Map(race.entries.map(h=>[key(h.program_number,h.horse_name),h]));
            const baseline=new Set(r.horses.map(h=>key(h.program,h.name)));
            const scratchList=Array.isArray(race.scratches)?race.scratches:[];
            const certified=card.projection_status==="scratch_final"&&["tri_sha256","f4_sha256","prescratch_parent_sha256","official_changes_sha256"].every(k=>/^[a-f0-9]{64}$/i.test(String(card.model_receipts?.[k]||"")))&&race.scratch_count===scratchList.length&&new Set(scratchList.map(h=>program(h.program_number))).size===scratchList.length&&scratchList.every(h=>!race.entries.some(e=>program(e.program_number)===program(h.program_number)));
            const scratches=certified?scratchList.map(h=>({program:program(h.program_number),name:String(h.horse_name||"")})):[];
            const scratchKeys=new Set(scratches.map(h=>key(h.program,h.name)));
            const unrecognized=r.horses.filter(h=>!active.has(key(h.program,h.name))&&!scratchKeys.has(key(h.program,h.name))).map(h=>h.program);
            const added=certified?race.entries.filter(h=>!baseline.has(key(h.program_number,h.horse_name))).map(h=>({program:program(h.program_number),name:String(h.horse_name||"")})):[];
            const connections=r.horses.flatMap(h=>{const e=active.get(key(h.program,h.name));return e?[{program:h.program,name:h.name,jockey:String(e.jockey||""),trainer:String(e.trainer||"")}]:[];});
            const pace=String(race.pace||"").trim();
            const paceValue=/^(weak|moderate|strong)$/i.test(pace)?pace[0].toUpperCase()+pace.slice(1).toLowerCase():null;
            meta[id]={pace:paceValue,surface:String(race.surface||''),distance:String(race.distance||''),scratchCertified:certified, scratches,activeCount:certified?race.entries.length:null,unrecognized:certified?unrecognized:[],added,connections};
          }
        }catch(e){console.warn("Fantasy metadata unavailable",String(e).slice(0,100));}
        return response({...data,raceMetadata:meta,serverTime:Date.now()});
      
}
const mlWeight=ml=>{const s=String(ml).trim();if(/^even$/i.test(s))return .5;const m=s.match(/^(\d+(?:\.\d+)?)(?:[-/](\d+(?:\.\d+)?))?$/);if(!m)return null;const a=Number(m[1]),b=Number(m[2]||1);return a>=0&&b>0?b/(a+b):null;};
// V0.3 preview: only use the exact rules that improved on the held-out latest race day.
// Lower position payments are in native currency. No TRI inputs.
const purseRulesV03={
 "Gulfstream Park":{top:[.5273552631578947,.21,.09304163955757964,.0451754385964912,.01],tailShare:.0075471698113207},
 "Laurel Park":{top:[.5813614615050022,.1925660607679075,.0973321734087284,.04547280492919885,.0291996520226185],tailFixed:1000},
 "Woodbine":{top:[.5073170731707317,.1691056910569105,.0776923076923076,.0423776223776223,.02535371150302705],tailFixed:500}
};
function estimate(r){
 const n=r.horses.length,w=r.horses.map(h=>mlWeight(h.ml));if(n<1||n>30||w.some(x=>!(x>0))||!(r.purse>0))return false;
 // Split a coupled entry's public morning-line weight between its constituent runners.
 const groups=new Map();for(let i=0;i<n;i++){const k=r.horses[i].program.match(/^\d+/)?.[0]||r.horses[i].program;const a=groups.get(k)||[];a.push(i);groups.set(k,a);}
 for(const a of groups.values())if(a.length>1){const weight=w[a[0]];for(const i of a)w[i]=weight/a.length;}
 const preset=r.track==='Los Alamitos'?[.60,.20,.12,.06,.02]:/Belmont|Aqueduct/i.test(r.track)?[.55,.20,.12,.06,.04]:/Churchill|Mountaineer|Mahoning|Laurel/i.test(r.track)?[.60,.20,.10,.05,.03]:[.60,.20,.11,.05,.02];
 const rule=purseRulesV03[r.track];const payout=(rule?.top||preset).slice(0,Math.min(5,n)),remaining=Math.max(0,1-payout.reduce((a,b)=>a+b,0));const tail=n<=5?0:rule?(rule.tailFixed!=null?rule.tailFixed/r.purse:rule.tailShare):remaining/(n-5);
 if(n<=5&&!rule){const z=payout.reduce((a,b)=>a+b,0);for(let i=0;i<payout.length;i++)payout[i]/=z;}
 const out=Array(n).fill(0);let states=new Map([[0,1]]);
 for(let pos=0;pos<payout.length;pos++){const next=new Map();for(const [mask,p] of states){let denom=0;for(let i=0;i<n;i++)if(!(mask&(1<<i)))denom+=w[i];for(let i=0;i<n;i++){if(mask&(1<<i))continue;const z=p*w[i]/denom;out[i]+=z*payout[pos];const key=mask|(1<<i);next.set(key,(next.get(key)||0)+z);}}states=next;}
 if(n>5)for(const [mask,p] of states)for(let i=0;i<n;i++)if(!(mask&(1<<i)))out[i]+=p*tail;
 const target=payout.reduce((a,b)=>a+b,0)+tail*Math.max(0,n-5);if(out.some(x=>!Number.isFinite(x)||x<0)||Math.abs(out.reduce((a,b)=>a+b,0)-target)>1e-9)return false;
 const purseUSD=r.purse*(r.currency==='CAD'?.72:1);r.purseUSD=purseUSD;r.horses.forEach((h,i)=>{h.expected=out[i]*purseUSD;});return true;
}

export function frozenBetaSlate(data){
 if(data.date!=="2026-11-29"||!data.complete||data.races.length!==76||data.races.reduce((a,r)=>a+r.horses.length,0)!==697)throw Error("Incomplete beta slate");
 const races=data.races.map(r=>({...r,horses:r.horses.map(h=>({...h}))}));
 if(!races.map(estimate).every(Boolean))throw Error("Unpriced slate");
 const ratio=races.reduce((s,r)=>s+r.purseUSD,0)/697*15*1.8/100000;
 const identity=(p,n)=>String(p).trim().toUpperCase()+"|"+String(n).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const horses=new Map();
 for(const r of races){const key=r.track+"-"+r.num,m=data.raceMetadata?.[key],u=data.manualRaceChanges?.[key];const scratched=new Set([...(m?.scratchCertified?m.scratches||[]:[]),...(u?.scratches||[])].map(h=>identity(h.program,h.name)));
 for(const h of r.horses){const id=key+"-"+h.program;horses.set(id,{id,track:r.track,race:r.num,program:h.program,name:h.name,post:r.post,salary:Math.max(100,Math.round(h.expected/ratio/100)*100),scratched:scratched.has(identity(h.program,h.name)),held:Boolean(m?.scratchCertified&&(m.unrecognized||[]).includes(h.program))});}}
 return {horses,ratio};
}
export function betaEntryProblem(ids,prior,horses,at){
 if(!Array.isArray(ids)||ids.length<1||ids.length>15||new Set(ids).size!==ids.length)return "Select 1–15 distinct horses.";
 if(ids.some(id=>typeof id!=="string"||!horses.has(id)))return "Unknown horse.";
 const prev=new Set(prior);
 for(const id of ids){const h=horses.get(id);if(h.scratched||h.held)return "Replace scratched or held horses.";if(!Number.isFinite(h.post)||h.post<=at&&!prev.has(id))return "Cannot add a horse after scheduled post.";}
 for(const id of prior){const h=horses.get(id);if(!h||!Number.isFinite(h.post))return "Prior roster needs reconciliation.";if(!h.scratched&&h.post<=at&&!ids.includes(id))return "Cannot remove a locked starter.";}
 if(ids.reduce((s,id)=>s+horses.get(id).salary,0)>100000)return "Over salary cap.";
 return "";
}
