// Owner-authorized reference-only minimum. Separate from the official Pick receiver.
export const NATIVE_REFERENCE_POLICY="OWNER_DEFAULT_MINIMUM_50_CENTS_V1";
const need=(v,m)=>{if(!v)throw Error(m)};
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,"0")).join("");
const key=(d)=>"pick-tickets/native-reference-stage/"+d+".json";
const label="Assumed minimum; track minimum unverified";
const money=c=>"$"+(c/100).toFixed(2);
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-9;
const basis=new Set(["PRINTED_EXPLICIT","PINNED_EXISTING_TRACK_POOL_REGISTRY","PINNED_EXISTING_DECIMAL_CENT_NOTATION"]);
export const NATIVE_COMPETITIVE_EDITION="OWNER_TIMEFORM_COMPETITIVE_PICK_V2";
export function customerReference(tr,card,date,competitive=false){
 need(card.track_name===tr.track&&card.race_date===date,"Reference canonical identity");
 const fields=new Map();
 for(const r of card.races){
  const f=new Map(r.entries.map(e=>[e.program_number,e.win_probability_exact/100]));
  need(f.size===r.entries.length&&close([...f.values()].reduce((a,b)=>a+b,0),1),"Canonical field");
  fields.set(r.race_number,f);
 }
 const seen=new Set(),sequences=[];
 for(const row of tr.rows){
  const rs=row.races,u=row.unit_cents,t=row.ticket,min=Math.max(u,Math.ceil(50/u)*u);
  need(typeof row.name==="string"&&row.name.length>0&&row.name.length<=100&&Number.isSafeInteger(u)&&u>0&&(basis.has(row.unit_basis)||(competitive&&row.unit_basis==="OWNER_DEFAULT_BASE_50_CENTS"&&u===50))&&row.minimum_total_cents===min&&row.minimum_verified===false,"Reference policy");
  need([3,4,5,6].includes(rs.length)&&rs.every((r,i)=>Number.isSafeInteger(r)&&r===rs[0]+i)&&t.legs.length===rs.length,"Reference pool");
  const id=JSON.stringify([row.name,rs,u]);need(!seen.has(id),"Duplicate reference");seen.add(id);
  let combos=1,hit=1;
  const legs=t.legs.map((leg,i)=>{
   const r=rs[i],f=fields.get(r),p=leg.programs;
   need(leg.race===r&&f&&[...f.keys()].every(k=>/^\d+$/.test(k))&&p.length&&new Set(p).size===p.length&&p.every(k=>f.has(k)),"Reference field");
   const cov=p.reduce((a,k)=>a+f.get(k),0);need(close(cov,Number(leg.coverage)),"Reference coverage");combos*=p.length;hit*=cov;
   return {race_number:r,programs:p};
  });
  need(Number.isSafeInteger(combos)&&combos===t.combinations&&combos*u===t.cost_cents&&t.cost_cents>=min&&close(hit,Number(t.projected_hit_rate)),"Reference arithmetic");
  const rate=(100*hit).toFixed(1)+"%",notice=label+" ("+money(min)+"). Confirm requirements before wagering.";
  if(competitive){
   need(["PLAY","CONDITIONAL","PASS"].includes(row.play_status),"Competitive classification");
   const race_fields=rs.map(r=>({race_number:r,programs:[...fields.get(r).keys()]}));
   const review_probabilities=Object.fromEntries(rs.map(r=>[String(r),Object.fromEntries([...fields.get(r)].map(([k,p])=>[k,p*100]))]));
   const assumed=row.unit_basis==="OWNER_DEFAULT_BASE_50_CENTS";
   const note=(assumed?"Base wager assumed $0.50. ":"")+"Minimum assumed "+money(min)+". Confirm track requirements.";
   sequences.push({name:row.name,start_race:rs[0],end_race:rs.at(-1),leg_races:rs,play_status:row.play_status,hit_rate_display:rate,recommendation:(row.play_status==="PASS"?"Pass. ":"")+note,minimum_total_cents:min,minimum_verified:false,minimum_basis:NATIVE_REFERENCE_POLICY,base_wager_assumed:assumed,reference_only:true,race_fields,review_probabilities,builder:{enabled:true,minimum_verified:false},tickets:[{role:"LEAN",title:"Rail & Rye Ticket",unit_cents:u,combinations:combos,total_cents:t.cost_cents,hit_rate_display:rate,notes:note,legs}]});
   continue;
  }
  sequences.push({name:row.name+" — reference",start_race:rs[0],end_race:rs.at(-1),leg_races:rs,play_status:"CONDITIONAL",hit_rate_display:rate,recommendation:notice,minimum_total_cents:min,minimum_verified:false,minimum_basis:NATIVE_REFERENCE_POLICY,reference_only:true,builder:{enabled:false,minimum_verified:false},tickets:[{role:"LEAN",title:"Reference — minimum unverified",unit_cents:u,combinations:combos,total_cents:t.cost_cents,hit_rate_display:rate,notes:notice,legs}]});
 }
 need(sequences.length>0,"Empty reference track");
 return {date,track:tr.track,reference_only:true,minimum_policy:NATIVE_REFERENCE_POLICY,post_times_by_race:Object.fromEntries(card.races.map(r=>[String(r.race_number),r.post_time_et])),sequences};
}
export async function readNativeMinimumPickCards(env,date,{now=Date.now(),beforeRelease=false}={}){
 if(!env?.CARDS_BUCKET||!/^\d{4}-\d{2}-\d{2}$/.test(date))return [];
 const b=env.CARDS_BUCKET, f=await b.get(key(date));if(!f)return [];
 const md=f.customMetadata||{},raw=await f.text(),packet=JSON.parse(raw);
 need(md.stage_only==="true"&&md.customer_publish_approved==="false"&&md.reference_policy===NATIVE_REFERENCE_POLICY&&await sha(raw)===md.sha256&&packet.policy===NATIVE_REFERENCE_POLICY&&packet.date===date&&packet.release_at===md.release_at&&packet.source_sha256===md.source_sha256,"Reference stage seal");
 if(!beforeRelease&&Date.parse(packet.release_at)>now)return [];
 const mf=await b.get("projections/qa/"+date+"/staged-release.json");need(mf&&mf.customMetadata?.customer_publish_approved==="true"&&mf.customMetadata?.release_at===packet.release_at,"Reference manifest");
 const m=JSON.parse(await mf.text());need(m.scope==="OWNER_TIMEFORM_NATIVE_CORE_V1"&&m.status==="VERIFIED_STAGED"&&m.race_date===date&&m.release_at===packet.release_at&&m.source_sha256===packet.source_sha256,"Reference manifest binding");
 const out=[];
 for(const tr of packet.tracks){
  try{
   need(/^[a-z0-9-]+$/.test(tr.slug),"Reference slug");
   // Never replace or restore over an issued official edition.
   if(await b.head("racing-intelligence/product-tabs/pick-tickets/"+date+"/"+tr.slug+".json"))continue;
   const mt=m.tracks.find(x=>x.slug===tr.slug);need(mt?.name===tr.track&&mt.dashboard_sha256===tr.source_card_sha256,"Reference track pin");
   const o=await b.get("projections/dashboard/"+date+"/"+tr.slug+".json");need(o&&o.customMetadata?.customer_publish_approved==="true"&&o.customMetadata?.release_at===packet.release_at,"Reference source approval");
   const c=await o.text();need(await sha(c)===tr.source_card_sha256,"Reference source changed");
   const competitive=packet.edition===NATIVE_COMPETITIVE_EDITION;
   need(competitive?md.edition===NATIVE_COMPETITIVE_EDITION:!packet.edition&&!md.edition,"Competitive edition seal");
   out.push(customerReference(tr,JSON.parse(c),date,competitive));
  }catch(e){console.warn("Native Pick reference held",tr.slug,String(e).slice(0,100));}
 }
 return out;
}
