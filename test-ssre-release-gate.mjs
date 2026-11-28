import assert from "node:assert/strict";
import {requireSSRERelease,SSRE_PARENT,SSRE_RELEASE,SSRE_GUARD} from "./src/ssre-release-gate.js";
const h=c=>c.repeat(64),base={model_receipts:{tri_sha256:h("a"),f4_sha256:h("b")},races:[{entries:[{},{}]}]},ordered={f4_receipt_sha256:h("b")};
const s={version:"1.3.2",parent_sha256:SSRE_PARENT,release_sha256:SSRE_RELEASE,guard_code_sha256:SSRE_GUARD,status:"PASS",source_identity:"EXACT_VERIFIED_CURRENT_SOURCE",full_active_field_rerun:true,guard_status:"PASS",f4_status:"PASS",trainer_jockey_status:"PASS",tri_receipt_sha256:h("a"),f4_receipt_sha256:h("b"),pwin_sha256:h("c"),feature_sha256:h("d"),active_roster_sha256:h("e"),f4_positions_sha256:h("f"),f4_pwin_sha256:h("c"),f4_consumed_feature_sha256:h("d"),f4_pwin_receipt_sha256:h("a"),races:1,active_runners:2,exact_f4_roster:true,exact_official_roster:true,max_pwin_mass_error:1e-15,pace_recomputed_races:[],anchored_recomputed_feature_cells:2};
assert.equal(requireSSRERelease({ssre:s},base,ordered),true);
const failures=[{version:"1.3.0"},{version:"1.3.1"},{source_identity:"RECONSTRUCTED_SOURCE_NOT_BYTE_IDENTICAL"},{guard_status:"FAIL"},{full_active_field_rerun:false},{f4_pwin_sha256:h("0")},{tri_receipt_sha256:h("0")},{active_runners:1},{max_pwin_mass_error:.001},{exact_official_roster:false},{trainer_jockey_status:"FAIL"},{parent_sha256:h("0")},{guard_code_sha256:h("0")},{exact_f4_roster:false},{f4_consumed_feature_sha256:h("0")}];
for(const patch of failures)assert.throws(()=>requireSSRERelease({ssre:{...s,...patch}},base,ordered),/SSRE_RELEASE_HOLD/);
assert.throws(()=>requireSSRERelease({},base,ordered),/SSRE_RELEASE_HOLD/);
console.log("SSRE_RELEASE_GATE_PASS: 17 cases");
