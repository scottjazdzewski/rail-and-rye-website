// Owner-authorized SSRE 1.4.1 release contract. No raw model features in R2.
// Existing published reads are not invalidated; new scratch publication must pass.
export const SSRE_VERSION="1.4.1";
export const SSRE_PARENT="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b";
export const SSRE_RELEASE="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a";
export const SSRE_GUARD="2452c8e45dd67538a12c95e49f5ecc612410cfad818e1f63fc3a1b1949b590d8";
const sha=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const need=(ok,m)=>{if(!ok)throw Error("SSRE_RELEASE_HOLD: "+m)};
// Authority comes only from the protected publisher's approved, byte-bound
// final-field object metadata, never from an input proof's own claims.
const checkedAuthority=new WeakMap();
export async function approvedSourceRosterAuthority(proof,raw,metadata){
 const value=metadata?.source_derived_roster_authority;
 if(value===undefined)return undefined;
 need(metadata.customer_publish_approved==='true'&&metadata.engine_version===SSRE_VERSION&&sha(metadata.content_sha256)&&typeof raw==='string','Approved source-derived receipt metadata');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),x=>x.toString(16).padStart(2,'0')).join('');
 need(hash===metadata.content_sha256&&JSON.stringify(JSON.parse(raw))===JSON.stringify(proof),'Exact source-derived receipt bytes');
 need(typeof value==='string'&&value.length<=1500,'Source-derived authority metadata');
 const a=JSON.parse(value),keys=['kind','date','track','source_pdf_sha256','notice_image_sha256','received_at','morning_sha256','conditional_sha256'];
 if(a?.reserve_supplement_sha256!==undefined)keys.push('reserve_supplement_sha256');
 need(a&&Object.keys(a).length===keys.length&&keys.every(k=>Object.hasOwn(a,k))&&a.kind==='OWNER_TIMEFORM_ORDERED_AE_MANIFEST_V1'&&['source_pdf_sha256','notice_image_sha256','morning_sha256','conditional_sha256',...(keys.includes('reserve_supplement_sha256')?['reserve_supplement_sha256']:[])].every(k=>sha(a[k])),'Independent roster authority schema');
 const stamp=Date.parse(a.received_at);
 need(typeof a.received_at==='string'&&/(Z|[+-][0-9]{2}:[0-9]{2})$/.test(a.received_at)&&Number.isFinite(stamp),'Roster notice clock');
 const day=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(stamp)).map(v=>[v.type,v.value]));
 need(a.date===day.year+'-'+day.month+'-'+day.day&&a.date===proof.race_date&&a.track===proof.track,'Roster authority date and track');
 Object.freeze(a);checkedAuthority.set(a,proof);return a;
}
export function requireSSRERelease(proof,base,ordered,authority){
 const s=proof?.ssre, m=base?.model_receipts;
 need(s?.version===SSRE_VERSION&&s.parent_sha256===SSRE_PARENT&&s.release_sha256===SSRE_RELEASE&&s.guard_code_sha256===SSRE_GUARD,"Pinned 1.4.1 authority required");
 need(s.status==="PASS"&&(s.source_identity==="EXACT_VERIFIED_CURRENT_SOURCE"||(base.race_date==="2026-11-28"&&s.source_identity==="VERIFIED_RECONSTRUCTED_CURRENT_SOURCE"&&s.independent_replay_pwin_sha256===s.pwin_sha256&&sha(s.independent_replay_f4_positions_sha256)&&s.independent_replay_f4_exact_match===true&&sha(s.prior_source_pdf_sha256)))&&s.full_active_field_rerun===true&&s.guard_status==="PASS"&&s.f4_status==="PASS"&&s.trainer_jockey_status==="PASS","Source, scoring, F4 or connection gate failed");
 need(s.final_utility_status==="PASS_SCRATCH_FINAL_UTILITY_REBUILD"&&s.no_pace_survivor_drops===0&&Number.isSafeInteger(s.no_pace_survivors_checked)&&s.no_pace_survivors_checked>=0,"Final utility and monotonicity receipt required");
 need(sha(s.tri_receipt_sha256)&&sha(s.f4_receipt_sha256)&&sha(s.pwin_sha256)&&sha(s.feature_sha256)&&sha(s.active_roster_sha256)&&sha(s.f4_positions_sha256),"Missing output receipt hashes");
 need(s.tri_receipt_sha256===m?.tri_sha256&&s.f4_receipt_sha256===m?.f4_sha256&&s.f4_receipt_sha256===ordered?.f4_receipt_sha256,"Canonical TRI/F4 receipt binding");
 need(s.f4_pwin_sha256===s.pwin_sha256&&s.f4_consumed_feature_sha256===s.feature_sha256&&s.f4_pwin_receipt_sha256===s.tri_receipt_sha256,"F4 must consume fresh SSRE PWIN and features");
 const d=proof?.roster_derivation;
 // Historical, already-issued proofs without metadata retain their original exact pins. New releases use approved authority, never a date-specific addition.
 const historicalScope=base.race_date==="2026-12-17"&&base.track_name==="Belmont Park"?["d43d457099f4a751676fd9b6dbb50eaf326348a5624a89ff159baefea9d0c408","2c89d2783f7336f319f14c2d63ed7a68b8c5270a5a9de714ee3e1e4f7ad2661b","2026-12-17T15:54:24.861Z"]:base.race_date==="2026-12-16"&&base.track_name==="Charles Town"?["6faa9a5ef788efce254f408bb95cd44f5f297704ed8cf6ce9f6168e657cc4ee4","740fc196cea887a53ef744e25d5e57fb8de7d558997f226f64562a3080586a6b","2026-12-16T11:20:12-05:00"]:base.race_date==="2026-12-16"&&base.track_name==="Tampa Bay Downs"?["9ef192c68e27beac198e8c0f6bdbebdf017f344e288a385c07a48129b1ad5f24","295c863c5f0695138b8045fd94a6711d70bd0497135f476b6af2674a9b6f1b30","2026-12-16T11:20:32-05:00"]:base.race_date==="2026-12-16"&&base.track_name==="Turfway Park"?["e01f642ed5a7ac3c6ae32a8534e313525417bda84a51b89db1fc3db1a7636d21","cfcaa9ec86a5a00aafdb62ff89c9ae537e0206f39dfa5a7d627ab78a8f8bcd3a","2026-12-16T15:21:00-05:00"]:null;
 const generic=authority!==undefined&&checkedAuthority.get(authority)===proof&&authority.date===base.race_date&&authority.track===base.track_name;
 if(authority!==undefined)need(generic,'Unverified source-derived authority');
 const scope=generic?[authority.source_pdf_sha256,authority.notice_image_sha256,authority.received_at]:historicalScope;
 const sourceDerived=scope!==null&&s.exact_official_roster===false&&s.exact_source_derived_roster===true&&proof.evidence_policy==="OWNER_SUPPLIED_NOTICE_AS_OF"&&d?.kind==="OWNER_TIMEFORM_ORDERED_AE_V1"&&d.basis==="SOURCE_ORDER_CAPACITY_AND_OWNER_OFFICIAL_WITHDRAWALS"&&d.independent_entry_table_verified===false&&d.source_pdf_sha256===scope[0]&&d.notice_image_sha256===scope[1]&&d.received_at===scope[2]&&proof.latest_notice_sha256===scope[1]&&proof.latest_notice_received_at===scope[2]&&proof.official_snapshot_at===scope[2]&&Array.isArray(proof.races)&&proof.races.every(r=>r.source_sha256===scope[0]&&r.official_evidence_sha256===scope[1]&&r.official_retrieved_at===scope[2]&&r.official_evidence_origin==="OWNER_SUPPLIED_OFFICIAL_SCREENSHOT");
 need(s.races===base.races?.length&&s.active_runners===base.races.reduce((n,r)=>n+r.entries.length,0)&&s.exact_f4_roster===true&&(s.exact_official_roster===true||sourceDerived)&&typeof s.max_pwin_mass_error==="number"&&Number.isFinite(s.max_pwin_mass_error)&&s.max_pwin_mass_error>=0&&s.max_pwin_mass_error<=1e-8,"Exact field, roster and mass required");
 need(Array.isArray(s.pace_recomputed_races)&&s.pace_recomputed_races.length<=s.races&&Number.isSafeInteger(s.anchored_recomputed_feature_cells)&&s.anchored_recomputed_feature_cells>=0,"Missing scratch guard summary");
 return true;
}
