// Construction-only revision: owner-authorized CSF 1.1, with issued history retained.
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,"0")).join("");
const need=(x,m)=>{if(!x)throw Error("CSF revision: "+m)};
const slug=x=>x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const CSF_REVISION_AUTHORITY="CSF-1.1-owner-2026-12-02";
export const csfApprovalKey=c=>"pick-tickets/construction-revisions/"+c.date+"/"+slug(c.track)+"/csf11-r"+String(c.revision).padStart(5,"0")+".json";
export const csfParentKey=(c,h)=>"pick-tickets/customer-revisions/"+c.date+"/"+slug(c.track)+"/csf-parent-r"+String(c.revision-1).padStart(5,"0")+"-"+h+".json";
export function sequencePost(date,value){
 const m=String(value??"").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?(?:\s*ET)?$/i);
 if(!m)return NaN;
 let h=+m[1],min=+m[2];if(min>59||m[3]&&(h<1||h>12)||!m[3]&&h>23)return NaN;
 if(m[3])h=h%12+(m[3].toUpperCase()==="PM"?12:0);
 const guess=Date.parse(date+"T"+String(h).padStart(2,"0")+":"+m[2]+":00Z");
 // Derive the Eastern offset for the racing date, including daylight saving.
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
 const local=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
 return guess+(guess-local);
}
export function verifyCsfRevisionShape(parent,card,approval){
 need(parent.date===card.date&&parent.track===card.track&&parent.status===card.status&&card.revision===parent.revision+1&&parent.source_input_sha256===card.source_input_sha256&&parent.scratch_verified_at===card.scratch_verified_at&&eq(parent.scratches_by_race,card.scratches_by_race)&&eq(parent.post_times_by_race,card.post_times_by_race)&&parent.source_scope===card.source_scope,"source or identity changed");
 const when=Date.parse(approval.published_at);
 need(Number.isFinite(when)&&parent.sequences.length===card.sequences.length,"invalid time or menu");
 const selected=new Set(approval.updated_indices);
 need(Array.isArray(approval.updated_indices)&&selected.size===approval.updated_indices.length&&selected.size>0&&[...selected].every(i=>Number.isSafeInteger(i)&&i>=0&&i<card.sequences.length),"invalid sequence inventory");
 for(const [i,s] of card.sequences.entries()){
  const p=parent.sequences[i];
  need(p.name===s.name&&p.start_race===s.start_race&&p.end_race===s.end_race&&p.tickets[0].unit_cents===s.tickets[0].unit_cents&&eq(p.race_fields,s.race_fields)&&eq(p.review_probabilities,s.review_probabilities),"menu or field changed");
  if(selected.has(i)){need(sequencePost(card.date,card.post_times_by_race?.[String(s.start_race)])>when+120000,"started or imminent sequence revised");}
  else need(eq(p,s),"unselected sequence changed");
 }
 return true;
}
export async function verifyCsfPublishedRevision(env,card,raw,md,normalize,assertFloor){
 need(md.csf_revision_authority===CSF_REVISION_AUTHORITY&&md.customer_publish_approved==="true"&&md.publication_mode==="owner-approved-gpt"&&md.content_sha256===await sha(raw)&&md.source_sha256===card.source_input_sha256&&md.revision===String(card.revision),"customer metadata");
 const a=await env.CARDS_BUCKET.get(csfApprovalKey(card));need(a?.customMetadata?.customer_publish_approved==="true","approval missing");
 const ar=await a.text(),v=JSON.parse(ar);need(await sha(ar)===md.csf_approval_sha256&&a.customMetadata.sha256===md.csf_approval_sha256&&v.kind===CSF_REVISION_AUTHORITY&&v.date===card.date&&v.track===card.track&&v.revision===card.revision&&v.customer_sha256===md.content_sha256&&v.source_input_sha256===card.source_input_sha256&&v.published_at===md.published_at&&Date.parse(v.published_at)<=Date.now()+60000&&/^[a-f0-9]{64}$/.test(v.parent_sha256),"approval binding");
 const p=await env.CARDS_BUCKET.get(csfParentKey(card,v.parent_sha256));need(p?.customMetadata?.customer_publish_approved==="true","issued parent missing");
 const pr=await p.text();need(await sha(pr)===v.parent_sha256,"parent hash differs");
 const parent=normalize(JSON.parse(pr));verifyCsfRevisionShape(parent,card,v);
 for(const s of card.sequences)assertFloor(s);
 return v;
}
