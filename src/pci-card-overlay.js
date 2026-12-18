import {approvedLowField,OWNER_LOW_CONFIDENCE_FALLBACK} from './pci-owner-low-fallback.js';
// Materialize the verified display revision from the same R2 object read.
const HEX=/^[a-f0-9]{64}$/;
async function sha(s){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");}
export async function applyPredictionConfidence(raw,metadata){
 const c=JSON.parse(raw),m=metadata||{};
 // Never trust arbitrary unapproved badges in the canonical source.
 for(const r of c.races||[])for(const e of r.entries||[])delete e.prediction_confidence;
 if(m.customer_publish_approved!=="true"||m.pci_policy!=="RR_PCI_V08_MORNING_FROZEN")return c;
 if(!HEX.test(m.pci_parent_sha256||"")||!HEX.test(m.pci_rated_sha256||"")||!HEX.test(m.pci_morning_sha256||"")||typeof m.pci_levels!=="string"||await sha(raw)!==m.pci_parent_sha256||await sha(m.pci_levels)!==m.pci_levels_sha256)return c;
 const map=new Map();
 for(const token of m.pci_levels.split(",").filter(Boolean)){
  const v=/^([1-9]\d*)\/([0-9]+[A-Za-z]*)=([HML])$/.exec(token);
  if(!v)return c;
  const k=v[1]+"/"+v[2];if(map.has(k))return c;map.set(k,v[3]);
 }
 const known=new Set((c.races||[]).flatMap(r=>r.entries.map(e=>r.race_number+"/"+e.program_number)));
 if([...map.keys()].some(k=>!known.has(k)))return c;
 const low=approvedLowField(c,m.pci_parent_sha256,m.pci_rated_sha256);
 for(const r of c.races||[]){
  const keys=r.entries.map(e=>r.race_number+"/"+e.program_number);
  if(keys.length&&new Set(keys).size===keys.length&&keys.every(k=>map.has(k)))r.entries.forEach((e,i)=>{e.prediction_confidence=map.get(keys[i]);});
  else if(r===low&&keys.every(k=>!map.has(k)))for(const e of r.entries){e.prediction_confidence='L';e.prediction_confidence_source=OWNER_LOW_CONFIDENCE_FALLBACK;}
 }
 return c;
}

