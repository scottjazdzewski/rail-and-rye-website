// CLI for every direct R2 Pick Tickets publisher. Inputs remain private.
import fs from "node:fs";
import {assertTicketFloor} from "../src/pick-ticket-hard-floor.js";
import {requireSSRERelease} from "../src/ssre-release-gate.js";
import {normalizePickTickets,requireCustomerPickPwin} from "../src/pick-tickets.js";
import {verifyFinalFieldReceipt,requireFinalPickField,finalFieldReceiptKey,independentPickFieldKey,digest} from "../src/pick-final-field-gate.js";
let raw="";for await(const c of process.stdin)raw+=c;
const x=JSON.parse(raw),p=x.proof,b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);
if(await digest(x.dashboard)!==p.dashboard_sha256||await digest(x.ordered)!==p.ordered_sha256)throw Error("Canonical receipt hash mismatch");
const field=verifyFinalFieldReceipt(p,b,f);
requireSSRERelease(p,b,f);
const fieldRelease=x.field_release_at?Date.parse(x.field_release_at):Date.now();
if(!Number.isFinite(fieldRelease)||fieldRelease<field.verifiedAt||fieldRelease-field.oldestOfficialAt>30*60*1000||fieldRelease>Date.now()+60000)throw Error("Official source must be rechecked before release");
if(x.field_release_at&&!x.card)throw Error("Existing field display correction requires complete candidate");
if(x.card){
 const card=requireCustomerPickPwin(normalizePickTickets(x.card));
 for(const seq of card.sequences)assertTicketFloor(seq);
 const key=finalFieldReceiptKey(card.date,card.track);
 const obj=text=>({text:async()=>text,customMetadata:{customer_publish_approved:"true"}});
 const iraw=JSON.stringify({schema_version:1,scope:"PICK_TICKETS_ONLY",proof:p,dashboard:x.dashboard,ordered:x.ordered}),ih=await digest(iraw);
 const env={CARDS_BUCKET:{get:async k=>k===independentPickFieldKey(card.date,card.track)?{text:async()=>iraw,customMetadata:{customer_publish_approved:"true",content_sha256:ih}}:k===key?obj(JSON.stringify(p)):k.includes("/dashboard/")?obj(x.dashboard):obj(x.ordered)}};
 await requireFinalPickField(env,card,{publishedAt:x.field_release_at||null});
}
console.log(x.card?"PICK_DIRECT_RELEASE_PREFLIGHT_PASS":"FINAL_FIELD_RECEIPT_PREFLIGHT_PASS");
