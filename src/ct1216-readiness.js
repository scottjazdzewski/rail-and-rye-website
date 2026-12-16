// Fixed, read-only, date-scoped production readiness probe. No private selections,
// source hashes, credentials, customer information, or purchase data are returned.
import {readPublishedPickTicketCards} from "./pick-tickets.js";
import {publicPick} from "./product-tab-content.js";
import {racePdfExpired} from "./publication-schedule.js";
const D="2026-12-16",T="Charles Town";
const classify=e=>{const m=String(e?.message||e);for(const k of ["SSRE_RELEASE_HOLD: Exact field, roster and mass required","PICK_SCRATCH_HOLD:","RR_CANONICAL_FIELD_PARITY_V1","CSF construction source changed","Too many subrequests","CPU time limit","Subrequest","COMPETITIVE","FAMILY","CANON","canonical revision changed","Current scratch field","Source"])if(m.includes(k))return k;return "OTHER_READER_HOLD";};
export async function ct1216Readiness(env){
 const result={revision:"CT1216_SOURCE_READINESS_V1",registered:false,eligible:false,singleReader:false,fullReader:false,holds:[]};
 if(new Date().toLocaleDateString("en-CA",{timeZone:"America/New_York"})!==D)return {...result,expired:true};
 if(!env.CARDS_BUCKET||!env.STORE_DB)return result;
 const rows=await env.STORE_DB.prepare("SELECT p.status,p.pdf_expires_at,CASE WHEN s.release_at>CURRENT_TIMESTAMP THEN 1 ELSE 0 END AS pending,CASE WHEN a.product_id IS NULL THEN 0 ELSE 1 END AS bundle_only FROM products p LEFT JOIN product_release_schedule s ON p.id=s.product_id LEFT JOIN bundle_only_assets a ON p.id=a.product_id WHERE p.category='Pick Tickets' AND p.race_date=? AND p.track=? AND (p.pdf_key IS NULL OR p.pdf_key<>'__rr_bundle__')").bind(D,T).all();
 result.registered=rows.results.length>0;
 result.eligible=rows.results.some(r=>r.status==="published"&&!r.pending&&!r.bundle_only&&!racePdfExpired(r.pdf_expires_at));
 const hold=(track,e)=>{if(track==="charles-town")result.holds.push(classify(e));};
 try{const a=await readPublishedPickTicketCards(env,D,{onlyTrack:T,onHold:hold});result.singleReader=a.some(c=>c.track===T&&c.revision===2&&!!publicPick(c));}catch(e){result.holds.push(classify(e));}
 try{const a=await readPublishedPickTicketCards(env,D,{onHold:hold});result.fullReader=a.some(c=>c.track===T&&c.revision===2&&!!publicPick(c));}catch(e){result.holds.push(classify(e));}
 return result;
}
