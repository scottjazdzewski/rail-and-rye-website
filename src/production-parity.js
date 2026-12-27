import {verifyFinalFieldReceipt} from "./pick-final-field-gate.js";
import {requireSSRERelease} from "./ssre-release-gate.js";
// Shared release parity rules. Compare real fields, never infer missing scores.
// All model probabilities in this module are percentage points (0..100).
export const PARITY_POLICY="RR_CANONICAL_FIELD_PARITY_V1";
export const PARITY_EFFECTIVE_DATE="2026-12-02";
export const HASH=/^[a-f0-9]{64}$/i;
export const trackKey=s=>String(s??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const name=s=>String(s??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");
const program=s=>String(s??"").trim().toUpperCase();
const close=(a,b,tol=1e-7)=>typeof a==="number"&&typeof b==="number"&&Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tol;
const prob=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=100;
const odds=v=>{const m=/^(\d+)\s*[-/]\s*(\d+)$/.exec(String(v??"").trim());return m&&+m[2]>0?+m[1]/+m[2]:null;};
const validOdds=(a,b)=>odds(a)!==null&&odds(b)!==null&&close(odds(a),odds(b));
const id=(t,r,p)=>trackKey(t)+"|"+r+"|"+program(p);
const issue=(list,scope,reason)=>list.push({scope,reason});
const display=x=>Math.round((x+Number.EPSILON)*10)/10;
export async function sha256(raw){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))),x=>x.toString(16).padStart(2,"0")).join("");}
// Approved, source-pinned editorial-only metadata; never rescore or change the canonical roster.
export function editorialLine(card,race,runner,source){
 const raw=runner.morning_line;
 if(source!=="a07a2e445e2b7acf9bc4fdaaff298e24f7c04fee4658b7221be5d6bcce856199"||card.race_date!=="2026-12-27"||card.projection_status!=="prescratch"||odds(raw)!==null)return {line:raw,nonWagering:false};
 if(card.track_name==="Belmont Park"&&race.race_number===9&&String(runner.program_number)==="6"&&runner.horse_name==="Great Mates (GB)")return {line:"15-1",nonWagering:false};
 if(card.track_name==="Sam Houston"&&race.race_number===4&&String(runner.program_number)==="4"&&runner.horse_name==="Tx Code")return {line:raw,nonWagering:true};
 return {line:raw,nonWagering:false};
}
export function indexCanonical(cards,date,editorialSource=null){
 const issues=[],tracks=new Map(),races=new Map(),runners=new Map();
 for(const c of cards){
  const t=trackKey(c?.track_name);
  if(!t||tracks.has(t)||c.race_date!==date||!["prescratch","scratch_final"].includes(c.projection_status)||!Array.isArray(c.races)||!c.races.length){issue(issues,t||"unknown","Invalid/duplicate canonical track or date");continue;}
  if(!HASH.test(c.model_receipts?.tri_sha256??"")||!HASH.test(c.model_receipts?.f4_sha256??""))issue(issues,t,"Missing TRI/F4 receipt identities");
  tracks.set(t,c);
  for(const r of c.races){
   const k=t+"|"+r.race_number;
   if(!Number.isInteger(r.race_number)||r.race_number<1||races.has(k)||!Array.isArray(r.entries)||!r.entries.length){issue(issues,k,"Invalid/duplicate race");continue;}
   races.set(k,r);let mass=0;
   for(const e of r.entries){
    const p=program(e.program_number),key=id(t,r.race_number,p);
    if(!p||!name(e.horse_name)||runners.has(key)){issue(issues,key,"Invalid/duplicate horse identity");continue;}
    const correction=editorialLine(c,r,e,editorialSource);
    runners.set(key,{...e,morning_line:correction.line});
    const v=e.win_probability_exact;
    if(!prob(v)||!close(e.f4_probabilities?.exact_p1*100,v)||!close(e.win_probability,display(v)))issue(issues,key,"Exact PWIN, F4 P1 or displayed PWIN differs");
    if((!correction.nonWagering&&!validOdds(correction.line,correction.line))||!validOdds(e.fair_odds,e.fair_odds))issue(issues,key,"Missing valid morning line or fair odds");
    mass+=typeof v==="number"?v:NaN;
   }
   if(!close(mass,100,1e-6))issue(issues,k,"Field PWIN mass is not 100%");
  }
 }
 if(!tracks.size)issue(issues,date,"No approved canonical fields");
 return {date,tracks,races,runners,issues};
}
function compareRunner(idx,issues,track,race,row,{exact,displayed,ml,fair}){
 const k=id(track,race,row?.program_number),c=idx.runners.get(k);
 if(!c||name(c.horse_name)!==name(row?.horse_name)){issue(issues,k,"Horse/program does not match active canonical field");return;}
 if(exact!==undefined&&!close(exact,c.win_probability_exact))issue(issues,k,"Exact PWIN differs");
 if(!close(displayed,c.win_probability,1e-9))issue(issues,k,"Displayed PWIN differs");
 if(!validOdds(ml,c.morning_line))issue(issues,k,"Morning line differs");
 if(!validOdds(fair,c.fair_odds))issue(issues,k,"Fair odds differs");
 for(const role of ["trainer","jockey"])if(row[role]&&name(row[role])!==name(c[role]))issue(issues,k,role+" differs");
}
// Morning editions are as-issued snapshots after an intraday field revision.
// Continue checking unmodified tracks and count deferred comparisons explicitly.
export function auditMorningResearch(idx,edition,kind){
 const list=kind==="Target List"?"targets":"candidates",audit=kind==="Target List"?auditTarget:auditRadar;
 if(!Array.isArray(edition?.[list]))return {...audit(idx,edition),deferred:0};
 const entries=edition[list],unchanged=entries.filter(r=>idx.tracks.get(trackKey(r.track))?.projection_status!=="scratch_final");
 return {...audit(idx,{...edition,[list]:unchanged}),deferred:entries.length-unchanged.length};
}
export function auditTarget(idx,edition){
 const issues=[];let checked=0;
 if(edition?.race_date!==idx.date||!Array.isArray(edition.targets))return {checked,issues:[{scope:"Target List",reason:"Missing or wrong-date edition"}]};
 for(const r of edition.targets)for(const h of [r.favorite,r.attack,r.also_live].filter(Boolean)){
  compareRunner(idx,issues,r.track,r.race_number,h,{exact:h.win_probability_exact,displayed:h.win_probability,ml:h.morning_line,fair:h.fair_odds});checked++;
 }
 return {checked,issues};
}
export function auditRadar(idx,edition){
 const issues=[];let checked=0;
 if(edition?.race_date!==idx.date||!Array.isArray(edition.candidates))return {checked,issues:[{scope:"Longshot Radar",reason:"Missing or wrong-date edition"}]};
 for(const r of edition.candidates){
  if(!prob(r.pwin_exact*100))issue(issues,id(r.track,r.race_number,r.program_number),"Exact Radar PWIN missing");
  compareRunner(idx,issues,r.track,r.race_number,r,{exact:r.pwin_exact*100,displayed:r.pwin_display,ml:r.original_morning_line,fair:r.fair_odds_display});checked++;
 }
 return {checked,issues};
}
export function auditPick(idx,card,coupled={}){
 const issues=[];let checked=0;const t=trackKey(card?.track);
 if(card?.date!==idx.date||!idx.tracks.has(t)||!Array.isArray(card.sequences)||!card.sequences.length)return {checked,issues:[{scope:t,reason:"Missing or wrong-date Pick edition"}]};
 const seen=new Set();
 for(const s of card.sequences){
  // Historical tickets must not be relabeled current. Report separately.
  if(s.historical_reference){issue(issues,t+"|"+s.start_race,"Historical reference; not current-field parity");continue;}
  if(!Array.isArray(s.race_fields)||!s.review_probabilities){issue(issues,t+"|"+s.start_race,"Missing exact Pick leg probabilities");continue;}
  for(const f of s.race_fields){
   const k=t+"|"+f.race_number,r=idx.races.get(k),v=s.review_probabilities[String(f.race_number)];
   if(!r||!v||typeof v!=="object"||!Array.isArray(f.programs)){issue(issues,k,"Missing canonical race or Pick probability vector");continue;}
   const expected=new Map(r.entries.map(e=>[program(e.program_number),e.win_probability_exact]));
   const used=new Set();
   for(const g of coupled[String(f.race_number)]??[]){
    const p=program(g.program),members=g.members??[];
    if(!p||members.length<2||!members.some(m=>program(m.program)===p)||!g.source_evidence||members.some(m=>!expected.has(program(m.program))||used.has(program(m.program))||!close(expected.get(program(m.program)),m.pwin*100))){issue(issues,k,"Invalid coupled betting-interest evidence");continue;}
    let sum=0;for(const m of members){const q=program(m.program);used.add(q);sum+=expected.get(q);expected.delete(q);}expected.set(p,sum);
   }
   const ps=f.programs.map(program);
   if(new Set(ps).size!==ps.length||ps.length!==expected.size||Object.keys(v).length!==expected.size||ps.some(p=>!expected.has(p)||!close(v[p],expected.get(p))))issue(issues,k,"Pick full betting-interest roster/PWIN differs");
   if(!seen.has(k)){checked+=expected.size;seen.add(k);}
  }
 }
 return {checked,issues};
}
export async function loadCanonical(env,date){
 const b=env.CARDS_BUCKET;if(!b)throw Error("Private R2 unavailable");
 const prefix="projections/dashboard/"+date+"/",page=await b.list({prefix,limit:100});
 if(page.truncated)throw Error("Canonical track inventory truncated");
 const cards=[],objects=new Map(),issues=[];
 for(const ref of page.objects??[]){
  if(!/^[-a-z0-9]+\.json$/.test(ref.key.slice(prefix.length)))continue;
  const obj=await b.get(ref.key);if(!obj){issue(issues,ref.key,"Canonical object disappeared");continue;}
  const raw=await obj.text();let c;try{c=JSON.parse(raw);}catch{issue(issues,ref.key,"Malformed canonical card");continue;}
  if(obj.customMetadata?.customer_publish_approved!=="true"){issue(issues,ref.key,"Canonical card not customer-approved");continue;}
  const digest=await sha256(raw),t=trackKey(c.track_name);cards.push(c);objects.set(t,{key:ref.key,sha256:digest,metadata:obj.customMetadata});
 }
 const idx=indexCanonical(cards,date);idx.issues.push(...issues);return {...idx,objects};
}
export function requireParity(idx,result,label){
 const issues=[...idx.issues,...result.issues];
 if(issues.length)throw Error(PARITY_POLICY+" "+label+" HELD: "+issues.slice(0,4).map(x=>x.scope+" "+x.reason).join("; "));
 return result;
}

// This is an additional release gate, never a replacement for the frozen scorer,
// wagering-menu, SSRE, editorial, or official-source gates already in place.
// Only load affected tracks. Other tracks and products can continue independently.
export async function assertCurrentProductParity(env,date,kind,edition,coupled={},options={}){
 if(date<PARITY_EFFECTIVE_DATE||!env?.STORE_DB)return null;
 if(!env.CARDS_BUCKET)throw Error("Canonical field storage unavailable");
 const b=env.CARDS_BUCKET;
 const tracks=kind==="Pick Tickets"?[edition.track]:kind==="Target List"?edition.targets.map(r=>r.track):edition.candidates.map(r=>r.track);
 const wanted=[...new Set(tracks.map(trackKey))];
 if(!wanted.length||wanted.some(t=>!t))throw Error("No verifiable product field");
 const cards=[],bound=[];
 let manifest=null,canonicalCoupled={...coupled};
 for(const t of wanted){
  const o=await b.get("projections/dashboard/"+date+"/"+t+".json");
  if(!o||o.customMetadata?.customer_publish_approved!=="true")throw Error(PARITY_POLICY+" unapproved or missing canonical track "+t);
  const raw=await o.text(),digest=await sha256(raw),c=JSON.parse(raw);
  if(options.expectedSourceHash!==undefined&&digest!==options.expectedSourceHash)throw Error("CSF construction source changed");
  bound.push(["projections/dashboard/"+date+"/"+t+".json",digest,o.version]);
  if(c.race_date!==date||trackKey(c.track_name)!==t)throw Error(PARITY_POLICY+" wrong canonical field "+t);
  if(c.projection_status==="prescratch"){
   if(!manifest){
    const m=await b.get("projections/qa/"+date+"/staged-release.json");
    if(!m||m.customMetadata?.customer_publish_approved!=="true")throw Error("Approved initial release manifest missing");
    const mr=await m.text();manifest={data:JSON.parse(mr),digest:await sha256(mr)};bound.push(["projections/qa/"+date+"/staged-release.json",manifest.digest,m.version]);
    if(manifest.data.race_date!==date||manifest.data.status!=="VERIFIED_STAGED"||!HASH.test(manifest.data.source_sha256??""))throw Error("Initial release manifest invalid");
   }
   let track=manifest.data.tracks?.find(v=>v.slug===t),source=manifest.data.source_sha256;
   if(!track){
    const supplement=await b.get("projections/qa/"+date+"/supplemental-release/"+t+".json");
    if(!supplement||supplement.customMetadata?.customer_publish_approved!=="true")throw Error("Approved supplemental field missing "+t);
    const sr=await supplement.text(),sm=JSON.parse(sr);bound.push(["projections/qa/"+date+"/supplemental-release/"+t+".json",await sha256(sr),supplement.version]);
    if(sm.race_date!==date||sm.status!=="VERIFIED_SUPPLEMENT"||sm.original_manifest_sha256!==manifest.digest||sm.track?.slug!==t)throw Error("Supplemental manifest differs "+t);
    track=sm.track;source=sm.source_sha256;
   }
   if(track.dashboard_sha256!==digest||track.races!==c.races?.length||track.runners!==c.races?.reduce((n,r)=>n+r.entries.length,0)||o.customMetadata?.source_sha256!==source)throw Error("Initial canonical field checksum/source mismatch "+t);
   const f=await b.get("projections/f4-ordered/"+date+"/"+t+".json");
   if(!f||f.customMetadata?.customer_publish_approved!=="true"||await sha256(await f.text())!==track.ordered_sha256)throw Error("Approved canonical F4 missing or differs "+t);
   bound.push(["projections/f4-ordered/"+date+"/"+t+".json",track.ordered_sha256,f.version]);
  }else if(c.projection_status==="scratch_final"){
   const q=await b.get("projections/qa/"+date+"/final-fields/"+t+".json");
   if(!q||q.customMetadata?.customer_publish_approved!=="true")throw Error("Approved scratch field receipt missing "+t);
   const qr=await q.text(),proof=JSON.parse(qr);
   bound.push(["projections/qa/"+date+"/final-fields/"+t+".json",await sha256(qr),q.version]);
   if(proof.status!=="VERIFIED_FINAL_FIELD"||proof.race_date!==date||proof.unresolved_fields!==0||proof.dashboard_sha256!==digest||proof.official_changes_sha256!==c.model_receipts?.official_changes_sha256)throw Error("Current scratch field receipt mismatch "+t);
   const fk="projections/f4-ordered/"+date+"/"+t+".json",f=await b.get(fk);
   if(!f)throw Error("Current scratch F4 missing "+t);
   const fr=await f.text();
   if(await sha256(fr)!==proof.ordered_sha256)throw Error("Current scratch F4 checksum mismatch "+t);
   const ordered=JSON.parse(fr),field=verifyFinalFieldReceipt(proof,c,ordered);
   requireSSRERelease(proof,c,ordered);
   bound.push([fk,proof.ordered_sha256,f.version]);
   if(kind==="Pick Tickets"){
    canonicalCoupled={};
    for(const r of proof.races??[]){
     const entries=c.races.find(x=>x.race_number===r.race_number)?.entries??[];
     canonicalCoupled[String(r.race_number)]=(r.coupled_interests??[]).map(g=>({program:g.program,source_evidence:g.official_url+" "+g.official_evidence_sha256,members:g.members.map(p=>({program:p,pwin:entries.find(e=>e.program_number===p).win_probability_exact/100}))}));
    }
   }
  }else throw Error("Unrecognized canonical revision "+t);
  cards.push(c);
 }
 const idx=indexCanonical(cards,date,kind==="Pick Tickets"?null:manifest?.data?.source_sha256);
 const result=kind==="Pick Tickets"?auditPick(idx,edition,canonicalCoupled):kind==="Target List"?auditTarget(idx,edition):auditRadar(idx,edition);
 requireParity(idx,result,kind);
 for(const [key,digest,version] of bound){
  // A version is unique to an R2 write, including metadata-only updates.
  // Recheck the exact verified version without fetching and hashing a second body.
  if(typeof version==="string"&&version&&typeof b.head==="function"){
   const obj=await b.head(key);
   if(!obj||obj.version!==version)throw Error(PARITY_POLICY+" canonical revision changed during release: "+key);
  }else{
   const obj=await b.get(key);
   if(!obj||await sha256(await obj.text())!==digest)throw Error(PARITY_POLICY+" canonical revision changed during release: "+key);
  }
 }
 return idx;
}
