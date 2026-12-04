const slug=x=>String(x).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const hash=async x=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x)))].map(v=>v.toString(16).padStart(2,"0")).join("");
export const mainPickStageKey=date=>"pick-tickets/staging/"+date+"/revision-0001.json";
export const supplementalPickStagePrefix=date=>"pick-tickets/staging/"+date+"/supplements/";
export const supplementalPickStageKey=(date,track)=>supplementalPickStagePrefix(date)+slug(track)+".json";
export async function approvedPickStage(bucket,key,date,{supplement=false}={}){
 const file=await bucket.get(key);if(!file)return null;
 if(file.customMetadata?.stage_only!=="true")throw Error("Pick stage approval missing");
 const raw=await file.text(),sha=await hash(raw),batch=JSON.parse(raw);
 if(sha!==file.customMetadata.sha256||batch.date!==date||batch.revision!==1||batch.prescratch!==true||!Array.isArray(batch.tracks)||!Number.isFinite(Date.parse(batch.release_at)))throw Error("Pick stage identity mismatch");
 if(supplement&&(file.customMetadata?.source_kind!=="OWNER_APPROVED_LATE_TRACK_V1"||batch.tracks.length!==1||supplementalPickStageKey(date,batch.tracks[0].card?.track)!==key))throw Error("Late track stage identity mismatch");
 return {file,raw,sha,batch};
}
export async function approvedPickStageForTrack(bucket,date,track){
 const main=await approvedPickStage(bucket,mainPickStageKey(date),date);if(!main)return null;
 if(main.batch.tracks.some(r=>r.card?.track===track))return main;
 const extra=await approvedPickStage(bucket,supplementalPickStageKey(date,track),date,{supplement:true});
 return extra?.batch.tracks[0]?.card?.track===track&&extra.batch.release_at===main.batch.release_at?extra:null;
}

// Request-local snapshot of immutable, checksum-verified stage data.
// No cross-request promises, entitlement caching, or mutable final-field caching.
export function createPickStageReader(bucket){
 const reads=new Map();
 const read=async(key,date,opts={})=>{
  const id=JSON.stringify([key,date,Boolean(opts.supplement)]);
  if(reads.has(id))return reads.get(id);
  // Share in-flight verification only within this request; failed reads may retry.
  const pending=approvedPickStage(bucket,key,date,opts);
  reads.set(id,pending);
  try{return await pending;}catch(error){if(reads.get(id)===pending)reads.delete(id);throw error;}
 };
 const forTrack=async(date,track)=>{
  const main=await read(mainPickStageKey(date),date);
  if(!main)return null;
  if(main.batch.tracks.some(r=>r.card?.track===track))return main;
  const extra=await read(supplementalPickStageKey(date,track),date,{supplement:true});
  return extra?.batch.tracks[0]?.card?.track===track&&extra.batch.release_at===main.batch.release_at?extra:null;
 };
 return {read,forTrack};
}
