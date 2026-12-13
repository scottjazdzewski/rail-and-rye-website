// Generic customer wire shape only. Does not authenticate or approve a production packet.
export function explicitPoolIdentity(s,races){
 if(!s||!["RECTANGLE","NO_REFERENCE"].includes(s.reference_state)||typeof s.pool_id!=="string"||!s.pool_id.trim()||!Number.isSafeInteger(s.unit_cents)||s.unit_cents<=0||!Array.isArray(races)||races.length<3||races.length>6||races.some((r,i)=>!Number.isSafeInteger(r)||r<1||i>0&&r<=races[i-1]))throw Error("Invalid explicit pool identity");
 return [s.pool_id,[...races],s.unit_cents];
}

export function verifyReferenceFreeShape(s,races,{preview=false}={}){
 explicitPoolIdentity(s,races);
 if(s.reference_state!=="NO_REFERENCE"||s.play_status!=="PASS"||!Array.isArray(s.tickets)||s.tickets.length!==0||s.hit_rate_display!=null||s.reference_rebuilt||s.historical_reference)throw Error("Invalid reference-free PASS");
 if(!Number.isSafeInteger(s.minimum_total_cents)||s.minimum_total_cents<s.unit_cents||s.minimum_total_cents%s.unit_cents!==0)throw Error("Invalid verified pool minimum");
 if(!Array.isArray(s.race_fields)||s.race_fields.length!==races.length||!s.review_probabilities||Object.keys(s.review_probabilities).length!==races.length)throw Error("Missing certified field inventory");
 for(const [i,race] of races.entries()){
  const f=s.race_fields[i],p=s.review_probabilities[String(race)];
  if(f?.race_number!==race||!Array.isArray(f.programs)||!f.programs.length||new Set(f.programs).size!==f.programs.length||!p||Object.keys(p).length!==f.programs.length||!f.programs.every(k=>typeof k==="string"&&k.length>0&&Object.hasOwn(p,k)&&typeof p[k]==="number"&&Number.isFinite(p[k])&&p[k]>=0&&p[k]<=100)||Math.abs(f.programs.reduce((v,k)=>v+p[k],0)-100)>1e-5)throw Error("Invalid certified field inventory");
 }
 if(s.builder?.enabled!==true||s.builder?.minimum_verified!==true||s.builder?.preview_only!==preview)throw Error("Builder authority missing");
 return s;
}

export function forbidOfflineQualification(packet){
 if(packet?.qualification_only===true||packet?.release_eligible===false||packet?.schema==="RR-PICK-Q2-WIRE")throw Error("Offline qualification is not production authority");
 return packet;
}
