import {isCanceledRace} from './official-track-cancellations.js';
import {readFantasyScratchOverlay,applyScratchOverlay} from "./fantasy-scratch-overlay.js";
import {readListedJsonObject} from "./r2-versioned-json-cache.js";
import {chartPurseProfile,PURSE_PROFILE_VERSION} from "./fantasy-purse-profiles.js";
import {requestContestDate,activeContestDate,validStage,FIRST_BETA_DATE,easternPostTime} from "./fantasy-calendar.js";
// Single source for Fantasy preview and server-side beta entry validation. No premium runner probabilities.
export async function fantasyPreviewResponse(env,url,selectedDate=null){
        // Fixed, source-neutral design snapshot. Never reads private model outputs.
        const date=selectedDate||requestContestDate(url);
        const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"}});
        if(!date)return response({date:null,races:[],complete:false,serverTime:Date.now()},400);
        const asset=new URL("/fantasy/slate-"+date+".json",url);
        const stored=await env.ASSETS.fetch(new Request(asset.toString()));
        if(!stored.ok)return response({date,races:[],complete:false,status:"awaiting_stage",activeDate:activeContestDate(),serverTime:Date.now()},200);
        const data=await stored.json();
        if(!validStage(data,date))return response({date,races:[],complete:false,status:"stage_held",activeDate:activeContestDate(),serverTime:Date.now()},200);
        let pricing;try{pricing=frozenBetaSlate(data);}catch{return response({date,races:[],complete:false,status:"pricing_held",activeDate:activeContestDate(),serverTime:Date.now()},200);}
        // Apply verified withdrawals independently of TRI; keep frozen salaries intact.
        let overlay;
        try{overlay=await readFantasyScratchOverlay(env,data);data.manualRaceChanges=applyScratchOverlay(data,overlay);}catch(e){return response({date,races:[],complete:false,status:"scratch_overlay_held",activeDate:activeContestDate(),serverTime:Date.now()},503);}
        // Read only the same published Race Cards metadata; never return runner metrics or probabilities.
        const canonicalTrack=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
        const aliases={"belmontpark":["belmontpark","belmontataqueduct","belmont","aqueduct"],"churchilldowns":["churchilldowns"],"delmar":["delmar"],"gulfstreampark":["gulfstreampark","gulfstream"],"laurelpark":["laurelpark","laurel"],"mountaineer":["mountaineer","mountaineercasinoresort","mountaineerpark"],"mahoningvalley":["mahoningvalley","mahoningvalleyracecourse","hollywoodgamingatmahoningvalley"],"woodbine":["woodbine"],"tampabay":["tampabay","tampabaydowns"],"tampabaydowns":["tampabay","tampabaydowns"]};
        const foldName=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
        const program=s=>String(s||"").trim().toUpperCase();
        const key=(p,n)=>program(p)+"|"+foldName(n);
        const meta={};const prefix="projections/dashboard/"+date+"/";
        const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
        const noticeTime=u=>{if(u?.officialObservedAt)return Date.parse(u.officialObservedAt);const m=String(u?.asOf||"").match(/^(\d{1,2}):(\d{2})\s*(AM|PM) ET$/i);return m?Date.parse(date+"T"+String(Number(m[1])%12+(m[3].toUpperCase()==="PM"?12:0)).padStart(2,"0")+":"+m[2]+":00-05:00"):NaN;};
        try{
          const listed=await env.CARDS_BUCKET.list({prefix,limit:100});
          const published=(await Promise.all((listed.objects||[]).filter(o=>o.key.endsWith(".json")).map(async o=>{try{
            const obj=await readListedJsonObject(env.CARDS_BUCKET,o);if(!obj)return null;
            const raw=await obj.text(),card=JSON.parse(raw),slug=o.key.slice(prefix.length,-5);
            if(card.race_date!==date||!Array.isArray(card.races))return null;
            const receipt=await env.CARDS_BUCKET.get("projections/qa/"+date+"/final-fields/"+slug+".json");
            const proof=receipt?JSON.parse(await receipt.text()):null;
            const approved=obj.customMetadata?.customer_publish_approved==="true";
            const verified=approved&&card.projection_status==="scratch_final"&&proof?.status==="VERIFIED_FINAL_FIELD"&&proof.unresolved_fields===0&&receipt.customMetadata?.customer_publish_approved==="true"&&proof.race_date===date&&proof.track===card.track_name&&proof.dashboard_sha256===await hash(raw)&&proof.official_changes_sha256===card.model_receipts?.official_changes_sha256;
            return {card,proof,approved,verified};
          }catch{return null;}}))).filter(Boolean);
          for(const r of data.races){
            const id=r.track+"-"+r.num,allowed=aliases[canonicalTrack(r.track)]||[canonicalTrack(r.track)];
            const matches=published.filter(c=>allowed.includes(canonicalTrack(c.card.track_name)));
            if(matches.length!==1)continue;
            const {card,proof,approved,verified}=matches[0],race=card.races.find(x=>Number(x.race_number)===r.num);
            if(!race||!Array.isArray(race.entries))continue;
            const active=new Map(race.entries.map(h=>[key(h.program_number,h.horse_name),h]));
            const baseline=new Set(r.horses.map(h=>key(h.program,h.name)));
            const scratchList=Array.isArray(race.scratches)?race.scratches:[];
            const certified=verified&&race.scratch_count===scratchList.length&&new Set(scratchList.map(h=>program(h.program_number))).size===scratchList.length&&scratchList.every(h=>!race.entries.some(e=>program(e.program_number)===program(h.program_number)));
            const scratches=certified?scratchList.map(h=>({program:program(h.program_number),name:String(h.horse_name||"")})):[];
            const scratchKeys=new Set(scratches.map(h=>key(h.program,h.name)));
            const notDrawn=certified?(proof.races?.find(x=>x.race_number===r.num)?.official||[]).filter(h=>h.status==="NOT_DRAWN").map(h=>({program:program(h.program),name:String(h.horse||"")})):[];
            const excludedKeys=new Set([...scratchKeys,...notDrawn.map(h=>key(h.program,h.name))]);
            const u=data.manualRaceChanges?.[id];
            const latest=Date.parse(proof?.latest_notice_received_at||"");
            const manualCovered=!u||(Number.isFinite(latest)&&Number.isFinite(noticeTime(u))&&latest>=noticeTime(u)&& (u.scratches||[]).every(h=>excludedKeys.has(key(h.program,h.name))));
            const initialCurrent=approved&&card.projection_status==="prescratch"&&!proof&&!u;
            const current=certified&&manualCovered||initialCurrent;
            const unrecognized=r.horses.filter(h=>!active.has(key(h.program,h.name))&&!excludedKeys.has(key(h.program,h.name))).map(h=>h.program);
            const added=certified?race.entries.filter(h=>!baseline.has(key(h.program_number,h.horse_name))).map(h=>({program:program(h.program_number),name:String(h.horse_name||"")})):[];
            const connections=r.horses.flatMap(h=>{const e=active.get(key(h.program,h.name));return e?[{program:h.program,name:h.name,jockey:String(e.jockey||""),trainer:String(e.trainer||"")}]:[];});
            const pace=String(race.pace||"").trim(),paceMatch=pace.match(/\b(weak|moderate|strong)\b/i);
            const paceValue=paceMatch?paceMatch[1][0].toUpperCase()+paceMatch[1].slice(1).toLowerCase():null;
            meta[id]={pace:current?paceValue:null,surface:String(race.surface||''),distance:String(race.distance||''),scratchCertified:certified,current,notDrawn,scratches,activeCount:current?race.entries.length:null,unrecognized:certified?unrecognized:[],added,connections};
          }
        }catch(e){console.warn("Fantasy metadata unavailable",String(e).slice(0,100));}
        // Public response has an explicit runner allowlist; source-only metadata cannot leak TRI inputs.
        const publicRaces=data.races.map(r=>({track:r.track,num:r.num,time:easternPostTime(r.post),post:r.post,purse:r.purse,condition:r.condition,grade:r.grade,surface:r.surface,distance:r.distance,currency:r.currency,horses:r.horses.map(h=>({program:h.program,name:h.name,ml:h.ml,jockey:h.jockey||"",trainer:h.trainer||""}))}));
        return response({date:data.date,complete:data.complete,races:publicRaces,manualRaceChanges:data.manualRaceChanges||{},sourceManifest:data.sourceManifest?{expectedRaces:data.sourceManifest.expectedRaces,expectedHorses:data.sourceManifest.expectedHorses,pricingVersion:data.sourceManifest.pricingVersion,sourceSha256:data.sourceManifest.sourceSha256,tracks:data.sourceManifest.tracks.map(t=>({track:t.track,races:t.races})),fxUsdPerCad:data.sourceManifest.fxUsdPerCad,fxSource:data.sourceManifest.fxSource,fxAsOf:data.sourceManifest.fxAsOf}:undefined,raceMetadata:meta,scratchRevision:overlay?.revision||0,scratchUpdatedAt:overlay?.updated_at||null,activeDate:activeContestDate(),pricing:{ratio:pricing.ratio,salaries:Object.fromEntries([...pricing.horses].map(([id,h])=>[id,h.salary]))},serverTime:Date.now()});
      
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
 const calibrated=r.pricingVersion===PURSE_PROFILE_VERSION?chartPurseProfile(r.track):null;const rule=calibrated||purseRulesV03[r.track];const payout=(rule?.top||preset).slice(0,Math.min(5,n)),remaining=Math.max(0,1-payout.reduce((a,b)=>a+b,0));const tail=n<=5?0:rule?(rule.tailFixed!=null?rule.tailFixed/r.purse:rule.tailShare):remaining/(n-5);
 if(n<=5&&!rule){const z=payout.reduce((a,b)=>a+b,0);for(let i=0;i<payout.length;i++)payout[i]/=z;}
 const out=Array(n).fill(0);let states=new Map([[0,1]]);
 for(let pos=0;pos<payout.length;pos++){const next=new Map();for(const [mask,p] of states){let denom=0;for(let i=0;i<n;i++)if(!(mask&(1<<i)))denom+=w[i];for(let i=0;i<n;i++){if(mask&(1<<i))continue;const z=p*w[i]/denom;out[i]+=z*payout[pos];const key=mask|(1<<i);next.set(key,(next.get(key)||0)+z);}}states=next;}
 if(n>5)for(const [mask,p] of states)for(let i=0;i<n;i++)if(!(mask&(1<<i)))out[i]+=p*tail;
 const target=payout.reduce((a,b)=>a+b,0)+tail*Math.max(0,n-5);if(out.some(x=>!Number.isFinite(x)||x<0)||Math.abs(out.reduce((a,b)=>a+b,0)-target)>1e-9)return false;
 const purseUSD=r.purse*(r.currency==='CAD'?(r.fxUsdPerCad??.72):1);r.purseUSD=purseUSD;r.horses.forEach((h,i)=>{h.expected=out[i]*purseUSD;});return true;
}

export function frozenBetaSlate(data,slots=15){
 if(![5,10,15].includes(slots))throw Error('Invalid competition size');
 if(!validStage(data,data.date))throw Error("Incomplete beta slate");
 const races=data.races.map(r=>({...r,pricingVersion:data.sourceManifest?.pricingVersion,fxUsdPerCad:data.date===FIRST_BETA_DATE?.72:data.sourceManifest?.fxUsdPerCad,horses:r.horses.map(h=>({...h}))}));
 if(!races.map(estimate).every(Boolean))throw Error("Unpriced slate");
 // Date-scoped late source addition: keep the original Dec 2 price basis for every horse.
 const dec2Addition=data.date==="2026-12-02"&&data.sourceManifest?.sourceSha256==="d494e529106eaa01f87b0adca0ffed542b30e15e4e6c04a407f8d4d3db056893";
 const basis=dec2Addition?races.filter(r=>r.track!=="Mahoning Valley"):races;
 if(dec2Addition&&(races.length!==73||basis.length!==65||basis.reduce((n,r)=>n+r.horses.length,0)!==570||basis.reduce((n,r)=>n+r.purseUSD,0)!==1766000||races.reduce((n,r)=>n+r.horses.length,0)!==633))throw Error("Unexpected Dec 2 addition scope");
 const ratio=basis.reduce((s,r)=>s+r.purseUSD,0)/basis.reduce((n,r)=>n+r.horses.length,0)*slots*1.8/100000;
 const identity=(p,n)=>String(p).trim().toUpperCase()+"|"+String(n).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const horses=new Map();
 for(const r of races){const key=r.track+"-"+r.num,m=data.raceMetadata?.[key],u=data.manualRaceChanges?.[key];const scratched=new Set([...(m?.scratchCertified?m.scratches||[]:[]),...(u?.scratches||[])].map(h=>identity(h.program,h.name)));
 for(const h of r.horses){const id=key+"-"+h.program;horses.set(id,{id,track:r.track,race:r.num,program:h.program,name:h.name,post:r.post,ml:h.ml,jockey:h.jockey||null,trainer:h.trainer||null,time:easternPostTime(r.post),purse:r.purseUSD,salary:Math.max(100,Math.round(h.expected/ratio/100)*100),scratched:isCanceledRace(data.date,r.track,r.num)||u?.canceled===true||scratched.has(identity(h.program,h.name)),held:Boolean(m?.scratchCertified&&((m.unrecognized||[]).includes(h.program)||(m.notDrawn||[]).some(x=>identity(x.program,x.name)===identity(h.program,h.name))))});}}
 return {horses,ratio};
}
export function betaEntryProblem(ids,prior,horses,at,slots=15){
 if(![5,10,15].includes(slots))return 'Invalid competition size.';
 if(!Array.isArray(ids)||(!ids.length&&!prior.length)||ids.length>slots||new Set(ids).size!==ids.length)return "Select 1–"+slots+" distinct horses.";
 if(ids.some(id=>typeof id!=="string"||!horses.has(id)))return "Unknown horse.";
 const prev=new Set(prior);
 for(const id of ids){const h=horses.get(id);if((h.scratched||h.held)&&!prev.has(id))return "Cannot add scratched or held horses.";if(!Number.isFinite(h.post)||h.post<=at&&!prev.has(id))return "Cannot add a horse after scheduled post.";}
 for(const id of prior){const h=horses.get(id);if(!h||!Number.isFinite(h.post))return "Prior roster needs reconciliation.";if(!h.scratched&&h.post<=at&&!ids.includes(id))return "Cannot remove a locked starter.";}
 if(ids.reduce((s,id)=>s+horses.get(id).salary,0)>100000)return "Over salary cap.";
 return "";
}

// Single owner-authorized Dec 1 source omission correction. No general repricing of active slates.
const DEC1_CORRECTION_DATE="2026-12-01";
const DEC1_CORRECTION_SHA="86fd0614012e85e3d9684338dddc7c1f83131f35b7c3dae024911c6b863a0b29";
const DEC1_ORIGINAL_SHA="e17fd42726e7b159a18edcc49376e316e0d3a7ba5d2dfdae6acdecef1a70dbf4";
export function dec1PricingCorrection(data){
 if(data?.date!==DEC1_CORRECTION_DATE||data.sourceManifest?.sourceSha256!==DEC1_CORRECTION_SHA)return null;
 const races=data.races.filter(r=>r.track!=="Mahoning Valley");
 const original={...data,races,sourceManifest:{...data.sourceManifest,sourceSha256:DEC1_ORIGINAL_SHA,expectedRaces:33,expectedHorses:249,tracks:data.sourceManifest.tracks.filter(t=>t.track!=="Mahoning Valley")}};
 const before=frozenBetaSlate(original),after=frozenBetaSlate(data);
 if(before.horses.size!==249||after.horses.size!==303||data.races.length!==41)throw Error("Unexpected Dec 1 correction scope");
 for(const [id,h] of before.horses){const n=after.horses.get(id);if(!n||n.name!==h.name||n.post!==h.post||Math.abs(n.salary-h.salary)>100)throw Error("Unexpected Dec 1 correction delta");}
 return {before,after};
}
export function dec2SlateAddition(data){
 if(data?.date!=="2026-12-02"||data.sourceManifest?.sourceSha256!=="d494e529106eaa01f87b0adca0ffed542b30e15e4e6c04a407f8d4d3db056893")return null;
 const races=data.races.filter(r=>r.track!=="Mahoning Valley");
 const original={...data,races,sourceManifest:{...data.sourceManifest,sourceSha256:"6f93f8031c066ab612d2e08d902f4c202937b283b529fe319999d6fb33f51887",expectedRaces:65,expectedHorses:570,tracks:data.sourceManifest.tracks.filter(t=>t.track!=="Mahoning Valley")}};
 const before=frozenBetaSlate(original),after=frozenBetaSlate(data);
 if(before.horses.size!==570||after.horses.size!==633)throw Error("Unexpected Dec 2 supplement size");
 for(const [id,h] of before.horses){const n=after.horses.get(id);if(!n||n.name!==h.name||n.post!==h.post||n.salary!==h.salary)throw Error("Dec 2 existing ledger changed");}
 return {before,after};
}
const correctionLedger=priced=>JSON.stringify([...priced.horses.values()].map(h=>[h.id,h.name,h.post,h.salary]));
const correctionDigest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
export function matchesCorrectionRoster(roster,priced){
 return Array.isArray(roster)&&roster.every(h=>{const p=priced.horses.get(h.id);return p&&p.name===h.name&&p.post===h.post&&p.salary===h.salary;});
}
export async function reconcileDec1MasterPricing(env,url,date){
 if(![DEC1_CORRECTION_DATE,"2026-12-02"].includes(date)||!env.STORE_DB)return null;
 const response=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+date+".json",url)));
 if(!response.ok)return null;
 const data=await response.json(),addition=date==="2026-12-02";
 const correction=addition?dec2SlateAddition(data):dec1PricingCorrection(data);if(!correction)return null;
 const {before,after}=correction,oldSha=await correctionDigest(correctionLedger(before)),newSha=await correctionDigest(correctionLedger(after)),db=env.STORE_DB;
 const state={oldSha,newSha,before,after};
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='fantasy_price_locks'").first();
 if(!table)return state;
 const lock=await db.prepare("SELECT price_sha FROM fantasy_price_locks WHERE race_date=?").bind(date).first();
 if(!lock)return state;
 if(lock.price_sha!==oldSha&&lock.price_sha!==newSha)throw Error("Unrecognized dated price lock");
 const rows=(await db.prepare("SELECT account_id,roster_json,revision,history_json FROM fantasy_beta_entries WHERE race_date=? AND price_sha=?").bind(date,oldSha).all()).results||[];
 const ops=[];
 for(const row of rows){
  const prior=JSON.parse(row.roster_json);
  if(!matchesCorrectionRoster(prior,before))throw Error("Saved entry does not match original pricing");
  if(addition){ops.push(db.prepare("UPDATE fantasy_beta_entries SET price_sha=? WHERE race_date=? AND account_id=? AND price_sha=? AND revision=?").bind(newSha,date,row.account_id,oldSha,row.revision));continue;}
  const roster=prior.map(h=>({...h,salary:after.horses.get(h.id).salary}));
  // Preserve any previously committed roster that would exceed the corrected cap; it can be edited under the new cap.
  if(roster.reduce((n,h)=>n+h.salary,0)>100000)continue;
  const history=JSON.parse(row.history_json||"[]");
  history.push({at:Date.now(),revision:row.revision+1,roster,priceCorrection:"DEC1_MVR_SOURCE_ADDITION",priorSalaryLedger:prior.map(h=>({id:h.id,salary:h.salary})),lateException:[]});
  ops.push(db.prepare("UPDATE fantasy_beta_entries SET roster_json=?,price_sha=?,history_json=?,revision=revision+1 WHERE race_date=? AND account_id=? AND price_sha=? AND revision=?").bind(JSON.stringify(roster),newSha,JSON.stringify(history),date,row.account_id,oldSha,row.revision));
 }
 if(lock.price_sha===oldSha)ops.unshift(db.prepare("UPDATE fantasy_price_locks SET price_sha=? WHERE race_date=? AND price_sha=?").bind(newSha,date,oldSha));
 for(let i=0;i<ops.length;i+=50)await db.batch(ops.slice(i,i+50));
 return state;
}
