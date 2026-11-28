// Read-only November 28 owner exception; never import into scoring or release publishers.
// Owner-authorized SSRE 1.4.0 release contract. No raw model features in R2.
// Existing published reads are not invalidated; new scratch publication must pass.
export const SSRE_VERSION="1.4.0";
export const SSRE_PARENT="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b";
export const SSRE_RELEASE="67e53d91c917c004be14f0261b0438f832bb20a86cec647c8d29e707563d73dc";
export const SSRE_GUARD="0bd0cf72e5b7aaae4efff3d324aaf74e47e4cf1aa7aeac41b7e522b7156e44c5";
const sha=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const need=(ok,m)=>{if(!ok)throw Error("SSRE_RELEASE_HOLD: "+m)};
export function requireSSRERelease(proof,base,ordered){
 const s=proof?.ssre, m=base?.model_receipts;
 need(s?.version===SSRE_VERSION&&s.parent_sha256===SSRE_PARENT&&s.release_sha256===SSRE_RELEASE&&s.guard_code_sha256===SSRE_GUARD,"Pinned 1.4.0 authority required");
 need(s.status==="PASS"&&(s.source_identity==="EXACT_VERIFIED_CURRENT_SOURCE"||(base.race_date==="2026-11-28"&&s.source_identity==="VERIFIED_RECONSTRUCTED_CURRENT_SOURCE"&&s.independent_replay_pwin_sha256===s.pwin_sha256&&sha(s.independent_replay_f4_positions_sha256)&&s.independent_replay_f4_exact_match===true&&sha(s.prior_source_pdf_sha256)))&&s.full_active_field_rerun===true&&s.guard_status==="PASS"&&s.f4_status==="PASS"&&s.trainer_jockey_status==="PASS","Source, scoring, F4 or connection gate failed");
 need(s.final_utility_status==="PASS_SCRATCH_FINAL_UTILITY_REBUILD"&&s.no_pace_survivor_drops===0&&Number.isSafeInteger(s.no_pace_survivors_checked)&&s.no_pace_survivors_checked>=0,"Final utility and monotonicity receipt required");
 need(sha(s.tri_receipt_sha256)&&sha(s.f4_receipt_sha256)&&sha(s.pwin_sha256)&&sha(s.feature_sha256)&&sha(s.active_roster_sha256)&&sha(s.f4_positions_sha256),"Missing output receipt hashes");
 need(s.tri_receipt_sha256===m?.tri_sha256&&s.f4_receipt_sha256===m?.f4_sha256&&s.f4_receipt_sha256===ordered?.f4_receipt_sha256,"Canonical TRI/F4 receipt binding");
 need(s.f4_pwin_sha256===s.pwin_sha256&&s.f4_consumed_feature_sha256===s.feature_sha256&&s.f4_pwin_receipt_sha256===s.tri_receipt_sha256,"F4 must consume fresh SSRE PWIN and features");
 need(s.races===base.races?.length&&s.active_runners===base.races.reduce((n,r)=>n+r.entries.length,0)&&s.exact_f4_roster===true&&s.exact_official_roster===true&&typeof s.max_pwin_mass_error==="number"&&Number.isFinite(s.max_pwin_mass_error)&&s.max_pwin_mass_error>=0&&s.max_pwin_mass_error<=1e-8,"Exact field, roster and mass required");
 need(Array.isArray(s.pace_recomputed_races)&&s.pace_recomputed_races.length<=s.races&&Number.isSafeInteger(s.anchored_recomputed_feature_cells)&&s.anchored_recomputed_feature_cells>=0,"Missing scratch guard summary");
 return true;
}
