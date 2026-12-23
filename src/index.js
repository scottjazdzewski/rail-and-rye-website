import {withVerifiedRaceMetadata} from './verified-race-metadata.js';
import {COMPETITIVE_MORNING_SCOPE} from "./pick-competitive-morning.js";
import {handleProductionStatus} from "./production-control.js";
import {formatCatalog,formatDefinition,multiFormatEnabled,formatPrice,settleFormat,settleRecentFormats} from "./fantasy-formats.js";
import {moderateStableIdentity} from "./fantasy-stable-identity.js";
import {refreshHorseInbox} from "./fantasy-following.js";
import {settleContest,settleRecentContests,BETA_DATE} from "./fantasy-settlement.js";
import {fantasyPreviewResponse} from "./fantasy-beta-slate.js";
import {handleFantasyAccount,recoverOwnerBetaLineup} from "./fantasy-accounts.js";
import {prepareScheduledPickStages,prepareSupplementalPickStages} from "./pick-tickets-staging.js";
import {handleAdminProjectionUpload,handleAdminProjectionBatchUpload,readAdminProjectionCards} from './projections.js';
import {readCertifiedF4Exotics} from './f4-exotics.js';
import {handlePulseApi,handlePulsePage,handlePulseImage,capturePublishedPulseBaselines} from './race-day-pulse.js';
import {runCatalogCycle,catalogCyclePolicy} from './production-cost-policy.js';
import {handleAdminLongshotRadar,handleAdminLongshotEditorialPreview,publishLongshotRadarTab} from './longshot-radar.js';
import {handleAdminPickTickets} from './pick-tickets.js';
import {handleAdminTargetList,readAdminTargetListReview} from './target-list.js';
import { handleCommerce, sendQueuedEmails, checkoutReadiness, publicProductForShare } from './commerce.js';
import {handleAdminBundles,BUNDLE_KEY} from './bundles.js';
import {syncDailyBundles,ensureUpcomingProductReleaseSchedules} from './daily-bundles.js';
import {repairNovember30Universal} from './nov30-universal-repair.js';
import {syncNativeSupplementCatalog} from "./native-supplement-catalog.js";
import {syncStagedRaceCardCatalog,releaseNovember30CardsEarly,syncDecember1MvrSupplement,syncDecember2MvrSupplement,syncDecember11OaklawnSupplement} from './staged-race-card-catalog.js';
import {prepareScheduledRadarStages} from './longshot-radar-staging.js';
import {prepareScheduledTargetStages,registerVerifiedNovember30Target,registerVerifiedDecember4Target,registerVerifiedDecember10Target} from './target-list-staging.js';
import {handleAdminGPTProductCatalog,applySingleTrackPriceChange} from './gpt-product-catalog.js';
import {syncExistingGPTProductCatalog} from './gpt-product-catalog-sync.js';
import {handleAdminBundleAssets} from './bundle-assets.js';
import {handleAdminJournal,handlePublicJournal,publicJournalCover,publishScheduledJournalArticles} from './journal.js';
import {handleSitemap,serveJournalDocument,serveProductDocument} from './seo.js';
import {ensureReleaseSchedule,validReleaseAt,pdfExpiryFromRaceDate,releaseAt3amEastern} from './publication-schedule.js';
import {purgeExpiredRacePdfs} from './race-pdf-expiry.js';
import {purgeStaleRacingStaging} from './staging-cleanup.js';
import {ownerMobileScratch,desktopMobileScratch} from './mobile-scratch.js';
import {handleMembershipApi,handleAdminMembershipPlans,handleAdminMembershipRecovery,reconcileMemberships,ownerSessionCookie,openVerifiedOwnerHub} from './memberships.js';
import {handleProductTabs} from './product-tabs.js';
import {serveCustomerReader,customerReaderPath} from './customer-readers.js';
import {readyProductTabProductIds} from './product-tab-content.js';
import {ct1216Readiness} from "./ct1216-readiness.js";
import {handleRaceCardAlerts,syncRaceCardAnnouncement,sendRaceCardAlerts} from './race-card-alerts.js';
/* Rail & Rye admin MVP. Dependencies: Cloudflare Workers, R2, D1, Cloudflare Access.
   Admin routes FAIL CLOSED until ACCESS_TEAM_DOMAIN, ACCESS_AUD and ADMIN_EMAIL
   are configured in Cloudflare Worker runtime variables, and a matching Access
   self-hosted application protects /admin* and /api/admin*.
   Do not publish credentials or allow public R2 access. */

const MAX_PDF = 75 * 1024 * 1024;
const MAX_COVER = 6 * 1024 * 1024;
const CATEGORIES = new Set(["Race Cards", "Pick Tickets", "Longshot Radar", "Stable Notes", "Target List"]);
const jsonHeaders = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const textHeaders = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:jsonHeaders});
const fail = (message,status=400) => json({error:message},status);

const enc = new TextEncoder();
let cachedKeys = {url:"", keys:[], expires:0};
function base64url(str) {
  const s = str.replace(/-/g,"+").replace(/_/g,"/");
  const raw = atob(s.padEnd(Math.ceil(s.length / 4)*4,"="));
  return Uint8Array.from(raw, c=>c.charCodeAt(0));
}
function decodePart(s) { return JSON.parse(new TextDecoder().decode(base64url(s))); }
function accessConfig(env) {
  const aud=String(env.ACCESS_AUD||"").trim();
  const email=String(env.ADMIN_EMAIL||"").trim().toLowerCase();
  const raw=String(env.ACCESS_TEAM_DOMAIN||"").trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!aud || !email || !/^[a-z0-9.-]+\.cloudflareaccess\.com$/.test(raw)) return null;
  return {aud,email,issuer:`https://${raw}`,jwks:`https://${raw}/cdn-cgi/access/certs`};
}
async function verifyAdmin(request,env) {
  const config=accessConfig(env);
  if (!config) return {ok:false,response:fail("Admin authentication not configured. See setup guide.",503)};
  // Header is inserted by Cloudflare Access after authentication, but is NOT
  // trusted without verifying its signature, issuer, audience and expiry.
  const token=request.headers.get("cf-access-jwt-assertion");
  if (!token) return {ok:false,response:fail("Access sign-in required",401)};
  const parts=token.split(".");
  if(parts.length!==3) return {ok:false,response:fail("Invalid access token",403)};
  try {
    const header=decodePart(parts[0]);
    const claims=decodePart(parts[1]);
    if(header.alg!=="RS256"||typeof header.kid!=="string") throw Error("Invalid token algorithm");
    const now=Math.floor(Date.now()/1000);
    const audOk=Array.isArray(claims.aud)?claims.aud.includes(config.aud):claims.aud===config.aud;
    if(claims.iss!==config.issuer||!audOk||!Number.isFinite(claims.exp)||claims.exp<=now||
       (claims.nbf!==undefined&&claims.nbf>now+60)||String(claims.email||"").toLowerCase()!==config.email) throw Error("Unauthorized claims");
    if(cachedKeys.url!==config.jwks||cachedKeys.expires<Date.now()) {
      const response=await fetch(config.jwks,{headers:{Accept:"application/json"}});
      if(!response.ok) throw Error("Access keys unavailable");
      const body=await response.json();
      if(!Array.isArray(body.keys)) throw Error("Invalid Access keys");
      cachedKeys={url:config.jwks,keys:body.keys,expires:Date.now()+5*60*1000};
    }
    let jwk=cachedKeys.keys.find(k=>k.kid===header.kid&&k.kty==="RSA");
    if(!jwk) { // Key rotation: refresh immediately once.
      const res=await fetch(config.jwks); if(!res.ok) throw Error("Access key fetch failed");
      const b=await res.json(); cachedKeys={url:config.jwks,keys:b.keys||[],expires:Date.now()+5*60*1000};
      jwk=cachedKeys.keys.find(k=>k.kid===header.kid&&k.kty==="RSA");
    }
    if(!jwk) throw Error("Unknown signing key");
    const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
    const valid=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,base64url(parts[2]),enc.encode(parts[0]+"."+parts[1]));
    if(!valid) throw Error("Invalid signature");
    return {ok:true,email:config.email};
  } catch(e) {
    console.warn("Rail & Rye: rejected admin token",String(e));
    return {ok:false,response:fail("Administrator access denied",403)};
  }
}
function validDate(x) { return !x || (typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(`${x}T00:00:00Z`))&&new Date(`${x}T00:00:00Z`).toISOString().slice(0,10)===x); }
function readProduct(data) {
  if(!data||typeof data!=="object"||Array.isArray(data)) throw Error("Invalid product payload");
  const title=String(data.title||"").trim();
  const category=String(data.category||"");
  const race_date=data.race_date?String(data.race_date):null;
  const track=String(data.track||"").trim();
  const description=String(data.description||"").trim();
  const price_cents=Number(data.price_cents);
  const status=String(data.status||"draft");
  const requestedReleaseAt=data.release_at===undefined||data.release_at===''?null:data.release_at;
  if(!validReleaseAt(requestedReleaseAt))throw Error('Release time must be a valid UTC date and time');
  if(requestedReleaseAt&&status!=='published')throw Error('Only published editions may have a scheduled release');
  if(title.length<3||title.length>140) throw Error("Title must be 3–140 characters");
  if(category&&!CATEGORIES.has(category)) throw Error("Invalid category");
  if(status==="published"&&!CATEGORIES.has(category)) throw Error("Choose a collection before publishing");
  if(!validDate(race_date)) throw Error("Invalid date");
  if(status==='published'&&!race_date)throw Error('Enter a racing date before publishing this tab');
  const release_at=status==='published'?(requestedReleaseAt||releaseAt3amEastern(race_date)):null;
  const pdf_expires_at=race_date?pdfExpiryFromRaceDate(race_date):null;
  if(status==='published'&&(!pdf_expires_at||Date.parse(pdf_expires_at.replace(' ','T')+'Z')<=Date.now()))throw Error('The racing date must be within its access period');
  if(track.length>100||description.length>4000) throw Error("Track or description too long");
  if(!Number.isSafeInteger(price_cents)||price_cents<0||price_cents>500000) throw Error("Invalid price");
  if(!["draft","published","archived"].includes(status)) throw Error("Invalid status");
  return {title,category,race_date,track,description,price_cents,status,release_at,pdf_expires_at};
}
async function parseJSON(request) {
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw Error("Expected JSON");
  const size=Number(request.headers.get("content-length")||0);
  if(size>16000) throw Error("Request too large");
  const body=await request.text(); if(body.length>16000) throw Error("Request too large");
  return JSON.parse(body);
}
function trustedOrigin(request) {
  const origin=request.headers.get("origin");
  return !!origin&&origin===new URL(request.url).origin&&request.headers.get("sec-fetch-site")!=="cross-site";
}
function slugFor(title,id) {return (title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,70)||"product")+"-"+id.slice(0,8);}
async function fetchProduct(env,id) {return env.STORE_DB.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();}
async function handleAdminBundlesWithRaceAlerts(request,env,pathname,ctx) {
  const match=pathname.match(/^\/api\/admin\/bundles(?:\/([0-9a-f-]{36}))?$/i);
  const idFromPath=match?.[1]||null;
  let before=null;
  if(request.method==='PATCH'&&idFromPath&&env.STORE_DB){
    await ensureReleaseSchedule(env);
    before=await env.STORE_DB.prepare("SELECT p.status,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id=? AND p.pdf_key=?").bind(idFromPath,BUNDLE_KEY).first();
  }
  const response=await handleAdminBundles(request,env,pathname);
  if(!response.ok)return response;
  let productId=idFromPath;
  if(request.method==='POST'){
    const result=await response.clone().json().catch(()=>null);
    if(result?.created!==true)return response;
    productId=typeof result.id==='string'?result.id:null;
  }
  if(!productId||!env.STORE_DB)return response;
  const product=await fetchProduct(env,productId);
  if(!product||product.status!=='published'||product.category!=='Race Cards')return response;
  const release=await env.STORE_DB.prepare('SELECT release_at FROM product_release_schedule WHERE product_id=?').bind(productId).first();
  const releaseAt=release?.release_at||null;
  const createIfMissing=!before||before.status!=='published';
  const scheduleChanged=(before?.release_at||null)!==releaseAt;
  if(createIfMissing||scheduleChanged){
    const alertTask=syncRaceCardAnnouncement(env,productId,releaseAt,createIfMissing).catch(e=>console.warn('Race Card bundle alert queue deferred',String(e).slice(0,120)));
    if(ctx?.waitUntil)ctx.waitUntil(alertTask);else await alertTask;
  }
  return response;
}
async function handleAdminAPI(request,env,pathname,ctx) {
  if(!env.STORE_DB||!env.CARDS_BUCKET) return fail("Database or storage binding missing",503);
  if(!["GET","POST","PATCH","PUT"].includes(request.method)) return fail("Method not allowed",405);
  if(request.method!=="GET"&&!trustedOrigin(request)) return fail("Same-origin request required",403);
  // Projection uploads and previews use R2 directly. Keep them independent of
  // product schedule maintenance so JSON dashboards remain usable when D1 is busy.
  if(pathname==="/api/admin/target-list-review"&&request.method==="GET")return readAdminTargetListReview(env,new URL(request.url));
  if(pathname==="/api/admin/target-list") return handleAdminTargetList(request,env,new URL(request.url));
  if(pathname==="/api/admin/longshot-radar") return handleAdminLongshotRadar(request,env);
  if(pathname==="/api/admin/longshot-radar-editorial")return handleAdminLongshotEditorialPreview(request,env);
  if(pathname==="/api/admin/projections-preview"&&request.method==="GET") return readAdminProjectionCards(env);
  if(pathname==="/api/admin/projections-f4"&&request.method==="GET")return readCertifiedF4Exotics(env,new URL(request.url));
  if(pathname==="/api/admin/projections/batch") return handleAdminProjectionBatchUpload(request,env);
  if(pathname==="/api/admin/projections") return handleAdminProjectionUpload(request,env);
  await ensureReleaseSchedule(env);
  if(pathname==="/api/admin/status"&&request.method==="GET") return json({ready:true,categories:[...CATEGORIES],max_pdf_bytes:MAX_PDF,...checkoutReadiness(env)});
  if(pathname==="/api/admin/products") {
    if(request.method==="GET") {
      const result=await env.STORE_DB.prepare("SELECT p.*,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE (p.pdf_key IS NULL OR p.pdf_key != '__rr_bundle__') AND NOT EXISTS (SELECT 1 FROM bundle_only_assets a WHERE a.product_id=p.id) ORDER BY p.created_at DESC, p.id DESC LIMIT 250").all();
      const rows=result.results||[];
      const readyRows=rows.filter(p=>{
        const expiry=Date.parse(String(p.pdf_expires_at||'').replace(' ','T')+'Z');
        return p.status!=='archived'&&Number.isFinite(expiry)&&expiry>Date.now();
      });
      const readyIds=await readyProductTabProductIds(env,readyRows);
      const products=rows.map(p=>{
        const expiry=Date.parse(String(p.pdf_expires_at||'').replace(' ','T')+'Z');
        const active=p.status!=='archived'&&Number.isFinite(expiry)&&expiry>Date.now();
        return {...p,tab_content_ready:active?readyIds.has(p.id):null};
      });
      return json({products});
    }
    if(request.method==="POST") {
      let data; try{data=readProduct(await parseJSON(request));}catch(e){return fail(e.message);}
      if(data.status==='published'&&data.category==='Longshot Radar'){
        try{await publishLongshotRadarTab(env,data.race_date);}
        catch(error){return fail('Longshot Radar is not ready to publish: '+String(error.message||error).slice(0,180),409);}
      }
      const id=crypto.randomUUID(),slug=slugFor(data.title,id);
      const ops=[env.STORE_DB.prepare(`INSERT INTO products (id,title,slug,category,race_date,track,description,price_cents,pdf_key,image_url,status,pdf_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id,data.title,slug,data.category,data.race_date,data.track,data.description,data.price_cents,null,null,data.status,data.pdf_expires_at)];
      if(data.release_at)ops.push(env.STORE_DB.prepare('INSERT INTO product_release_schedule (product_id,release_at) VALUES (?,?)').bind(id,data.release_at));
      await env.STORE_DB.batch(ops);
      return json({product:{...await fetchProduct(env,id),release_at:data.release_at}},201);
    }
  }
  const match=pathname.match(/^\/api\/admin\/products\/([0-9a-f-]{36})(?:\/(pdf|cover))?$/i);
  if(!match) return fail("Not found",404);
  const id=match[1], action=match[2];
  const item=await fetchProduct(env,id);if(!item)return fail("Product not found",404);
  if(item.pdf_key===BUNDLE_KEY)return fail('Edit bundles using the bundle editor',409);
  if(!action&&request.method==="PATCH") {
    const protectedAsset=await env.STORE_DB.prepare('SELECT product_id FROM bundle_only_assets WHERE product_id=?').bind(id).first();
    if(protectedAsset)return fail('Edit private PDFs using the PDF Repository',409);
    let data;try{data=readProduct(await parseJSON(request));}catch(e){return fail(e.message);}
    // Atomic: a future-dated published product can never be visible between
    // writing the product and recording its release gate.
    const existing=await env.STORE_DB.prepare('SELECT release_at FROM product_release_schedule WHERE product_id=?').bind(id).first();
    if(data.release_at&&(!existing||existing.release_at!==data.release_at)){
      const when=Date.parse(data.release_at.replace(' ','T')+'Z');
      if(when<=Date.now()+30*1000||when>Date.now()+366*86400*1000)return fail('Choose a release at least 1 minute ahead, within the next year');
    }
    if(data.status==='published'&&data.category==='Longshot Radar'){
      try{await publishLongshotRadarTab(env,data.race_date);}
      catch(error){return fail('Longshot Radar is not ready to publish: '+String(error.message||error).slice(0,180),409);}
    }
    const alertAnnouncement=data.status==='published'&&data.category==='Race Cards'&&(item.status!=='published'||(existing?.release_at||null)!==(data.release_at||null));
    const ops=[env.STORE_DB.prepare(`UPDATE products SET title=?,category=?,race_date=?,track=?,description=?,price_cents=?,status=?,pdf_expires_at=? WHERE id=?`)
      .bind(data.title,data.category,data.race_date,data.track,data.description,data.price_cents,data.status,data.pdf_expires_at,id)];
    if(data.release_at){
      ops.push(env.STORE_DB.prepare('INSERT INTO product_release_schedule (product_id,release_at) VALUES (?,?) ON CONFLICT(product_id) DO UPDATE SET release_at=excluded.release_at').bind(id,data.release_at));
    }else{
      ops.push(env.STORE_DB.prepare('DELETE FROM product_release_schedule WHERE product_id=?').bind(id));
    }
    await env.STORE_DB.batch(ops);
    if(alertAnnouncement){
      const alertTask=syncRaceCardAnnouncement(env,id,data.release_at,item.status!=='published').catch(e=>console.warn('Race Card alert queue deferred',String(e).slice(0,120)));
      if(ctx?.waitUntil)ctx.waitUntil(alertTask);else await alertTask;
    }
    const product=await fetchProduct(env,id);
    return json({product:{...product,release_at:data.release_at}});
  }
  if(action==="pdf"&&request.method==="PUT") {
    // Tab publications no longer accept PDF replacements. A first private
    // reference-file upload remains separate from the customer product.
    if(item.pdf_key)return fail("PDF replacements have been retired. Update the on-site racing tab instead.",410);
    const repositoryAsset=item.status==="draft"
      ? await env.STORE_DB.prepare("SELECT product_id FROM bundle_only_assets WHERE product_id=? AND purged_at IS NULL").bind(id).first()
      : null;
    if(!repositoryAsset)return fail("Customer publications use on-site racing tabs, not PDF uploads.",410);
    const type=request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const size=Number(request.headers.get("content-length")||request.headers.get("x-file-size"));
    if(type!=="application/pdf"||!Number.isSafeInteger(size)||size<5||size>MAX_PDF) return fail("Upload a PDF smaller than 75 MB",413);
    if(!request.body) return fail("Empty upload");
    // Validate the first PDF bytes while preserving a streaming R2 upload.
    const reader=request.body.getReader();
    let head=[],got=0;while(got<5){const chunk=await reader.read();if(chunk.done)break;head.push(chunk.value);got+=chunk.value.byteLength;if(got>MAX_PDF)break;}
    const prefix=new Uint8Array(Math.min(got,5));let p=0;
    for(const ch of head){const n=Math.min(ch.byteLength,5-p);prefix.set(ch.slice(0,n),p);p+=n;if(p===5)break;}
    if(new TextDecoder().decode(prefix)!=="%PDF-"){await reader.cancel();return fail("File does not appear to be a PDF");}
    const {writable,readable}=new FixedLengthStream(size);
    const key=`cards/${id}/${crypto.randomUUID()}.pdf`;
    const pump=(async()=>{
      const writer=writable.getWriter();let count=0;
      try{
        for(const chunk of head){count+=chunk.byteLength;if(count>size)throw Error("Upload length mismatch");await writer.write(chunk);}
        for(;;){const r=await reader.read();if(r.done)break;count+=r.value.byteLength;if(count>size)throw Error("Upload length mismatch");await writer.write(r.value);}
        if(count!==size)throw Error("Upload length mismatch");
        await writer.close();
      }catch(e){await writer.abort(e);throw e;}
    })();
    try{
      await Promise.all([pump,env.CARDS_BUCKET.put(key,readable,{httpMetadata:{contentType:"application/pdf"}})]);
      // Compare-and-set: a concurrent first upload must not become a replacement.
      const attached=await env.STORE_DB.prepare("UPDATE products SET pdf_key=?,pdf_uploaded_at=CURRENT_TIMESTAMP WHERE id=? AND status='draft' AND pdf_key IS NULL AND EXISTS(SELECT 1 FROM bundle_only_assets WHERE product_id=? AND purged_at IS NULL)").bind(key,id,id).run();
      if(!attached.meta?.changes){await env.CARDS_BUCKET.delete(key);return fail("Private source already attached or unavailable.",409);}
      await env.STORE_DB.prepare('UPDATE bundle_only_assets SET created_at=CURRENT_TIMESTAMP WHERE product_id=?').bind(id).run().catch(e=>console.warn('Source metadata timestamp deferred',String(e).slice(0,100)));
      // Preserve older PDF versions: existing paid orders may still reference them.
      // Cleanup requires checking unexpired D1 entitlements first.
    }catch(e){await env.CARDS_BUCKET.delete(key).catch(()=>{});console.error("PDF upload failed",e);return fail("PDF upload failed; check size and retry",500);}
    return json({product:await fetchProduct(env,id)});
  }
  if(action==="cover"&&request.method==="PUT") {
    const type=request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if(!["image/jpeg","image/png","image/webp"].includes(type))return fail("Use JPG, PNG or WebP images");
    const size=Number(request.headers.get("content-length")||request.headers.get("x-file-size"));
    if(!Number.isSafeInteger(size)||size<8||size>MAX_COVER)return fail("Image must be smaller than 6 MB",413);
    const body=await request.arrayBuffer();if(body.byteLength!==size)return fail("Invalid image size");
    const bytes=new Uint8Array(body);
    const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13;
    const webp=String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
    if(!(type==="image/jpeg"&&jpg||type==="image/png"&&png||type==="image/webp"&&webp))return fail("Image format does not match file contents");
    const key=`covers/${id}`;
    await env.CARDS_BUCKET.put(key,body,{httpMetadata:{contentType:type}});
    await env.STORE_DB.prepare("UPDATE products SET image_url=? WHERE id=?").bind(`/media/cover/${id}`,id).run();
    return json({product:await fetchProduct(env,id)});
  }
  return fail("Not found",404);
}
async function publicCover(env,id) {
  if(!env.STORE_DB||!env.CARDS_BUCKET)return fail("Not available",503);
  await ensureReleaseSchedule(env);
  const record=await env.STORE_DB.prepare("SELECT id,status,image_url FROM products WHERE id=? AND status='published' AND NOT EXISTS(SELECT 1 FROM product_release_schedule s WHERE s.product_id=products.id AND s.release_at>CURRENT_TIMESTAMP)").bind(id).first();
  if(!record?.image_url)return fail("Not found",404);
  const object=await env.CARDS_BUCKET.get(`covers/${id}`);if(!object)return fail("Not found",404);
  return new Response(object.body,{headers:{"Content-Type":object.httpMetadata?.contentType||"application/octet-stream","Cache-Control":"public, max-age=300","X-Content-Type-Options":"nosniff"}});
}
export default {
  async fetch(request,env,ctx) {
    const url=new URL(request.url),path=url.pathname;
    try{
      if(path.startsWith("/api/fantasy/account/"))return handleFantasyAccount(request,env,url);
      if(path==="/api/fantasy-preview"&&request.method==="GET"){await releaseNovember30CardsEarly(env).catch(e=>console.warn("Early Race Cards release deferred",String(e).slice(0,140)));const preview=await fantasyPreviewResponse(env,url);if(!preview.ok)return preview;const data=await preview.json();const id=url.searchParams.get("format")||"master",f=formatDefinition(id);if(!f||id!=="master"&&!multiFormatEnabled(env))return new Response(JSON.stringify({error:"Competition format not open."}),{status:404,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});data.formats=formatCatalog(env);data.format=f;if(id!=="master"&&data.complete){try{const priced=formatPrice(data,f);data.pricing={ratio:priced.ratio,salaries:Object.fromEntries([...priced.horses].map(([id,h])=>[id,h.salary]))};data.formatFeasible=priced.feasible;}catch{data.complete=false;data.pricing=null;data.status="pricing_held";}}return new Response(JSON.stringify(data),{status:preview.status,headers:preview.headers});}
      if(path==="/api/health"&&request.method==="GET"&&url.searchParams.get("qa")==="ct1216-source-readiness")return json(await ct1216Readiness(env));
      if(path==="/api/health"&&request.method==="GET") return json({website:"Rail & Rye",status:"online",pick_construction_revision:"RR-PICK-whole-sequence-full-slate-owner-2026-12-09",pick_balance_review_1209:"RR-PICK-three-track-balance-owner-2026-12-09",pick_ct_core_review_1209:"RR-PICK-charles-town-core-owner-2026-12-09",pick_explicit_legs:"RR-PICK-EXPLICIT-LEGS-V1",pick_final_review:"RR-PICK-CANON-FINAL-2026-12-10",pick_family_review:"RR-PICK-FAMILY-REVIEW-V1",pick_competitive_review:"RR-PICK-COMPETITIVE-OWNER-REVIEW-V1",native_scratch_reader:"OWNER_TIMEFORM_NATIVE_SCRATCH_V1",pick_competitive_scratch:"OWNER_AUTHORIZED_FULL_DAY_SCRATCH",pick_competitive_morning:COMPETITIVE_MORNING_SCOPE,pick_single_exception:"RR-PICK-BORDERLINE-SINGLE-V1",pick_long_balance:"RR-PICK-LONG-BALANCE-V1",pick_construction_challenge:"RR-PICK-CONSTRUCTION-CHALLENGE-V1",pick_open_construction_challenge:"RR-PICK-CONSTRUCTION-CHALLENGE-V2-OPEN",pick_display_construction_challenge:"RR-PICK-CONSTRUCTION-CHALLENGE-V3-DISPLAY",pick_display_delivery:"RR-PICK-DISPLAY-DELIVERY-V1",pick_parity_reader:"VERSION_BOUND_V1",storage:env.CARDS_BUCKET?"connected":"not connected",database:env.STORE_DB?"bound":"not bound"});
      if(path==="/sitemap.xml")return handleSitemap(env,request.method);
      if(path==="/api/mobile-scratch/inbox"||path.startsWith("/api/mobile-scratch/inbox/"))return desktopMobileScratch(request,env.CARDS_BUCKET);
      if(path.startsWith("/api/admin/")||path==="/admin"||path.startsWith("/admin/")) {
        const auth=await verifyAdmin(request,env); if(!auth.ok)return auth.response;
        if(path==="/api/admin/mobile-scratch/pair"||path==="/api/admin/mobile-scratch/upload"){if(!trustedOrigin(request))return fail("Same-origin request required",403);return ownerMobileScratch(request,env.CARDS_BUCKET);}
        if(path==="/api/admin/production-status")return handleProductionStatus(request,env);
        // Owner-only recovery: run only the existing immutable-stage publishers.
        // Each step is independent, so a held product does not block others.
        if(path==="/api/admin/production-resume"){
          if(request.method!=="POST")return fail("Method not allowed",405);
          if(!trustedOrigin(request))return fail("Same-origin request required",403);
          const stage=url.searchParams.get("stage");
          const actions=new Map([
            ["race-cards",()=>syncStagedRaceCardCatalog(env)],
            ["pick-tickets",()=>prepareScheduledPickStages(env)],
            ["radar",()=>prepareScheduledRadarStages(env)],
            ["target-list",()=>prepareScheduledTargetStages(env)],
            ["bundles",()=>syncDailyBundles(env)]
          ]);
          if(!actions.has(stage))return fail("Unsupported verified publication step",400);
          try{return json({ok:true,stage,result:await actions.get(stage)(),note:"Stage reconciliation only; verify customer availability separately"});}
          catch(e){return json({ok:false,stage,error:String(e?.message??e).slice(0,240)},409);}
        }
        if(path==="/api/admin/fantasy-stable-identity"){if(request.method!=="GET"&&!trustedOrigin(request))return fail("Same-origin request required",403);if(!env.STORE_DB)return fail("Database unavailable",503);return moderateStableIdentity(request,env.STORE_DB);}
        if(path==="/admin/fantasy-stables"||path==="/admin/fantasy-stables/")return env.ASSETS.fetch(new Request(new URL("/admin/fantasy-stables.html",url),request));
        if(path==="/api/admin/fantasy-settlement"&&request.method==="POST"){if(!trustedOrigin(request))return fail("Same-origin request required",403);const id=url.searchParams.get("format")||"master",f=formatDefinition(id);if(!f)return fail("Invalid format",400);if(id!=="master"){if(!multiFormatEnabled(env))return fail("Format not open",409);return json(await settleFormat(env,url,url.searchParams.get("date")||BETA_DATE,f,Date.now(),true));}const day=url.searchParams.get("date")||BETA_DATE,at=Date.now(),master=await settleContest(env,url,day,at,true);if(!multiFormatEnabled(env))return json(master);const formats={};for(const key of ["sprint","classic"]){try{formats[key]=await settleFormat(env,url,day,formatDefinition(key),at,true);}catch(e){formats[key]={status:"held",reason:String(e.message||e).slice(0,100)};}}return json({...master,formats});}
        if(path==="/admin/owner-access"||path==="/admin/owner-access/")return openVerifiedOwnerHub(request,env,auth.email);
        if(path==="/api/admin/gpt-product-catalog"){
          const result=await handleAdminGPTProductCatalog(request,env,(bundleRequest,bundlePath)=>handleAdminBundles(bundleRequest,env,bundlePath),syncExistingGPTProductCatalog);
          if(request.method!=="GET"&&result.ok)ctx.waitUntil(syncDailyBundles(env).catch(e=>console.warn("Daily bundles sync deferred",String(e).slice(0,140))));
          return result;
        }
        if(path==="/api/admin/pick-tickets"){
          if(request.method==="POST"&&!trustedOrigin(request))return fail("Same-origin request required",403);
          const result=await handleAdminPickTickets(request,env);
          if(request.method!=="GET"&&result.ok)ctx.waitUntil(syncDailyBundles(env).catch(e=>console.warn("Daily bundles sync deferred",String(e).slice(0,140))));
          return result;
        }
        if(path==='/api/admin/membership-recovery')return handleAdminMembershipRecovery(request,env);
        if(path==='/api/admin/membership-plans')return handleAdminMembershipPlans(request,env);
        if(path.startsWith('/api/admin/bundles'))return handleAdminBundlesWithRaceAlerts(request,env,path,ctx);
        if(path.startsWith('/api/admin/bundle-assets')){
          const upload=path.match(/^\/api\/admin\/bundle-assets\/([0-9a-f-]{36})\/pdf$/i);
          if(upload&&request.method==='PUT'){
            if(!env.STORE_DB||!env.CARDS_BUCKET)return fail('Database or storage binding missing',503);
            const asset=await env.STORE_DB.prepare('SELECT p.status FROM products p JOIN bundle_only_assets a ON a.product_id=p.id WHERE p.id=?').bind(upload[1]).first();
            if(!asset)return fail('Private PDF not found',404);
            if(asset.status!=='draft')return fail('Archived PDF cannot be edited',409);
            return handleAdminAPI(request,env,'/api/admin/products/'+upload[1]+'/pdf',ctx);
          }
          return handleAdminBundleAssets(request,env,path);
        }
        if(path.startsWith("/api/admin/articles"))return handleAdminJournal(request,env,path);
        if(path==="/api/admin/racing-wire-editorial")return fail("Racing Wire is disabled",410);
        if(path.startsWith("/api/admin/")){
          const result=await handleAdminAPI(request,env,path,ctx);
          if(request.method!=="GET"&&result.ok)ctx.waitUntil(syncDailyBundles(env).catch(e=>console.warn("Daily bundles sync deferred",String(e).slice(0,140))));
          return result;
        }
        if(request.method!=="GET"&&request.method!=="HEAD")return fail("Method not allowed",405);
        const adminPages=new Map([
          ["/admin/mobile-scratch","/admin/mobile-scratch.html"],
          ["/admin/production-control","/admin/production-control.html"],
          ["/admin/projections","/admin/projections-preview.html"],
          ["/admin/projections-preview","/admin/projections-preview.html"],
          ["/admin/membership-plans","/admin/membership-plans.html"],
          ["/admin/pick-tickets-preview","/admin/pick-tickets-preview.html"],
          ["/admin/target-list-preview","/admin/target-list-preview.html"],
          ["/admin/longshot-radar","/admin/longshot-radar.html"],
          ["/admin/racing-intelligence-review","/admin/racing-intelligence-review.html"],
          ["/admin/gpt-product-catalog","/admin/gpt-product-catalog.html"]
        ]);
        const normalizedAdminPath=path.endsWith("/index.html")?path.slice(0,-11):path.endsWith(".html")?path.slice(0,-5):path.endsWith("/")?path.slice(0,-1):path;
        const asset=new URL(url);
        asset.pathname=adminPages.get(normalizedAdminPath)||"/admin/index.html";
        const result=await env.ASSETS.fetch(new Request(asset.toString(),{method:request.method}));
        const headers=new Headers(result.headers);
        headers.set("Cache-Control","no-store");headers.set("X-Frame-Options","DENY");headers.set("X-Content-Type-Options","nosniff");
        headers.set("Referrer-Policy","no-referrer");
        headers.set("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
        // The verified owner also receives the normal customer session on
        // authenticated admin page visits; an existing valid session is reused.
        if(request.method==="GET"&&result.ok){
          try{const cookie=await ownerSessionCookie(request,env,auth.email);if(cookie)headers.append("Set-Cookie",cookie);}
          catch(e){console.warn("Owner customer session unavailable",String(e).slice(0,100));}
        }
        return new Response(result.body,{status:result.status,headers});
      }
      if(path.startsWith("/intelligence/"))return serveCustomerReader(request,env,url);
      const productTabsPage=path==="/my-products"||path==="/my-products/"||path==="/my-products/index.html";
      if(productTabsPage){
        if(request.method!=="GET"&&request.method!=="HEAD")return fail("Method not allowed",405);
        const direct=customerReaderPath(url.searchParams.get("category"),url.searchParams.get("date"));
        return Response.redirect(new URL(direct||"/store/",url),302);
      }

      const memberDashboardPage=path==="/membership/dashboard"||path==="/membership/dashboard/"||path==="/membership/dashboard/index.html";
      if(memberDashboardPage){
        if(env.PROJECTIONS_MEMBER_LAUNCH!=="on")return new Response("Not found.",{status:404,headers:{...textHeaders,"X-Robots-Tag":"noindex, nofollow, noarchive"}});
        if(request.method!=="GET"&&request.method!=="HEAD")return fail("Method not allowed",405);
        const result=await env.ASSETS.fetch(request);
        const headers=new Headers(result.headers);headers.set("Cache-Control","private, no-store");headers.set("X-Robots-Tag","noindex, nofollow, noarchive");
        return new Response(request.method==="HEAD"?null:result.body,{status:result.status,headers});
      }
      const journalImage=path.match(/^\/media\/journal\/([0-9a-f-]{36})$/i);
      if(journalImage&&request.method==="GET")return publicJournalCover(env,journalImage[1]);
      const image=path.match(/^\/media\/cover\/([0-9a-f-]{36})$/i);
      if(image&&request.method==="GET")return publicCover(env,image[1]);
      if(path==="/api/journal/articles"||path.startsWith("/api/journal/articles/"))return handlePublicJournal(request,env,path);
      const journalArchive=path==="/journal/archive/"||path==="/journal/archive";
      const journalStory=journalArchive?null:path.match(/^\/journal\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
      if((journalStory||journalArchive)&&(request.method==="GET"||request.method==="HEAD")){
        let article=null;
        if(journalStory){
          // The original JavaScript-only article shared the Journal landing
          // metadata with every post. Publish accurate HTML at request time.
          const apiResponse=await handlePublicJournal(new Request(url.toString(),{method:"GET"}),env,'/api/journal/articles/'+journalStory[1]);
          if(!apiResponse.ok)return apiResponse;
          article=(await apiResponse.json()).article;
        }
        const asset=new URL(url);asset.pathname="/journal/";asset.search="";
        const original=await env.ASSETS.fetch(new Request(asset.toString(),{method:"GET"}));
        const response=await serveJournalDocument(original,{article,archive:journalArchive});
        return request.method==="HEAD"?new Response(null,{status:response.status,headers:response.headers}):response;
      }
      if((path==='/store/'||path==='/store')&&url.searchParams.has('edition'))await ensureUpcomingProductReleaseSchedules(env);
      const sharedEdition=(path==='/store/'||path==='/store')?url.searchParams.get('edition'):null;
      if(sharedEdition!==null&&(request.method==='GET'||request.method==='HEAD')){
        if(!/^[0-9a-f-]{36}$/i.test(sharedEdition))return fail('Edition not found',404);
        const product=await publicProductForShare(env,sharedEdition);
        if(!product)return new Response('Published edition not found',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff'}});
        const asset=new URL(url);asset.pathname='/store/';asset.search='';asset.hash='';
        const original=await env.ASSETS.fetch(new Request(asset.toString(),{method:'GET'}));
        const response=await serveProductDocument(original,{product});
        return request.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response;
      }
      if(path==="/api/race-day-pulse")return handlePulseApi(request,env);
      const pulseImage=path.match(/^\/pulse\/(\d{4}-\d{2}-\d{2})\/([a-z0-9-]+)\/card-v1\.png$/);
      if(pulseImage)return handlePulseImage(request,env,pulseImage);
      const pulseRoute=path.match(/^\/pulse\/(\d{4}-\d{2}-\d{2})\/([a-z0-9-]+)\/?$/);
      if(pulseRoute)return handlePulsePage(request,env,pulseRoute);
      if(path==="/api/racing-wire"||path.startsWith("/api/preview/racing-wire-")||path.startsWith("/preview/racing-wire-"))return new Response(request.method==="HEAD"?null:"Racing Wire is disabled",{status:410,headers:{...textHeaders,"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow, noarchive"}});
      if(path.startsWith("/api/product-tabs/"))return withVerifiedRaceMetadata(await handleProductTabs(request,env,url),env,url);
      if(path.startsWith("/api/race-card-alerts/"))return handleRaceCardAlerts(request,env,url);
      if(path.startsWith("/api/membership/"))return handleMembershipApi(request,env,url);
       // Checkout retains the schedule guard. Scheduled/admin publication owns catalog repair; a public browse is not a production trigger.
       if(path==="/api/products"||path==="/api/checkout")await ensureUpcomingProductReleaseSchedules(env);
       // Temporary date-bound recovery for a previously approved immutable edition.
       // No caller-provided product data or pricing; no ordinary browse trigger.
       if(path==="/api/products"&&request.method==="GET"&&url.searchParams.get("qa")==="oaklawn1211-release")await syncDecember11OaklawnSupplement(env).catch(e=>console.warn("Oaklawn supplemental catalog held",String(e.message||e).slice(0,150)));
       if(path==="/api/products"&&request.method==="GET"&&url.searchParams.get("qa")==="target1210-resume")await registerVerifiedDecember10Target(env).catch(e=>console.warn("Verified Dec10 Target catalog recovery held",String(e.message||e).slice(0,150)));
       if(path==="/api/products"&&request.method==="GET"&&url.searchParams.get("qa")==="target1204-resume")await registerVerifiedDecember4Target(env).catch(e=>console.warn("Verified Target catalog recovery held",String(e.message||e).slice(0,150)));
      if(path.startsWith("/api/free-download/")||path==="/api/products"||path==="/api/checkout"||path==="/api/stripe/webhook"||path==="/api/stripe/live-webhook"||path.startsWith("/api/orders/")||path==="/api/delivery/download"||path==="/api/delivery/download-all"||path==="/api/delivery/items"||path==="/api/recovery/request")return handleCommerce(request,env,url,ctx);
      if(path.startsWith("/api/"))return fail("Not found",404);
      return env.ASSETS.fetch(request);
    }catch(e){console.error("Rail & Rye request error",e);return fail("An internal error occurred",500);}
  },
  async scheduled(controller,env,ctx){
    // Ignore already-enqueued legacy Pulse ticks. Scratch notices are owner-driven; no source connector exists.
    if(controller.cron==='*/15 0-7,13-23 * * *')return;
    // FREE-TIER COST LOCK: no paid services or upgrades. Keep the 10-minute
    // trigger for queues and exact ET rollover, but gate noncritical work.
    // Use the scheduled timestamp, not wall clock, for DST-safe daily windows.
    const easternParts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(controller.scheduledTime)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
    const hour=Number(easternParts.hour),minute=Number(easternParts.minute);
    const rolloverWindow=hour===3&&minute<=20;
    const policy=catalogCyclePolicy(hour,minute);
    // Owner directive 2026-12-18: scheduled racing-product promotion is OFF.
    // Preserve manual /api/admin/production-resume and all immutable stages.
    // Other scheduled housekeeping remains unchanged.
    const catalogDue=false;
    const hourlyDue=minute===40;
    const settlementDue=minute===50;
    const cleanupDue=minute===20&&[4,10,16,22].includes(hour);
    // Separate, bounded beta close job; does not change existing production rollover.
    ctx.waitUntil(recoverOwnerBetaLineup(env,new URL("https://railandryeracing.com"),controller.scheduledTime).then(r=>{if(r.status!=="outside_beta")console.log("Private beta repair",r.status,r.reason||"",r.revision||"");}).catch(e=>console.warn("Private beta repair held",String(e).slice(0,140))));
    if(hourlyDue||rolloverWindow)ctx.waitUntil(refreshHorseInbox(env,new URL("https://railandryeracing.com"),controller.scheduledTime).catch(e=>console.warn("Fantasy horse inbox refresh deferred",String(e).slice(0,100))));
    if(settlementDue||rolloverWindow)ctx.waitUntil(settleRecentContests(env,new URL("https://railandryeracing.com"),controller.scheduledTime).then(rows=>{for(const r of rows)console.info("Fantasy daily settlement",r.date,r.status,r.reason||"");}).catch(e=>console.warn("Fantasy daily settlement deferred",String(e).slice(0,140))));
    if(settlementDue||rolloverWindow)ctx.waitUntil(settleRecentFormats(env,new URL("https://railandryeracing.com"),controller.scheduledTime).catch(e=>console.warn("Fantasy format settlement deferred",String(e).slice(0,140))));
    ctx.waitUntil(capturePublishedPulseBaselines(env,controller.scheduledTime).then(out=>{
      if(out.captured)console.info('Private Pulse original-field snapshots preserved',out.captured);
    }).catch(e=>console.warn('Pulse baseline safety net deferred',String(e).slice(0,130))));
    if(catalogDue)ctx.waitUntil(runCatalogCycle(policy,{
      price:()=>applySingleTrackPriceChange(env),
      cards:()=>syncStagedRaceCardCatalog(env,controller.scheduledTime),
      pick:()=>prepareScheduledPickStages(env,controller.scheduledTime),
      radar:()=>prepareScheduledRadarStages(env,controller.scheduledTime),
      target:async()=>{const recovered=await registerVerifiedDecember10Target(env,controller.scheduledTime)||await registerVerifiedDecember4Target(env,controller.scheduledTime);if(recovered)return {prepared:1};return prepareScheduledTargetStages(env,controller.scheduledTime);},
      extraPick:()=>prepareSupplementalPickStages(env,controller.scheduledTime),
      extraCards1:()=>syncDecember1MvrSupplement(env,controller.scheduledTime),
      extraCards2:()=>syncDecember2MvrSupplement(env,controller.scheduledTime),
      earlyCards:()=>releaseNovember30CardsEarly(env,controller.scheduledTime),
      repairBundle:()=>repairNovember30Universal(env),
      recoverCatalog:()=>syncExistingGPTProductCatalog(env,'sync_existing'),
      bundles:()=>syncDailyBundles(env)
    }).then(out=>{
      if(out.changed||out.failures.length)console.info('Production catalog cycle',JSON.stringify(out));
    }).catch(e=>console.warn('Production catalog cycle deferred',String(e.message||e).slice(0,130))));
    // Native local-engine stages only: register verified products, never obtain or score racing data.
    // Keep the old scheduled production/recovery sweep disabled. Each approved stage is reconciled
    // independently, and publication markers prevent repeated catalog work after successful promotion.
    if(env.CARDS_BUCKET&&env.STORE_DB)ctx.waitUntil((async()=>{
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(controller.scheduledTime));
      const days=[today,new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10)];
      const native=[];
      for(const date of days){
        const f=await env.CARDS_BUCKET.get('projections/qa/'+date+'/staged-release.json');
        if(!f||f.customMetadata?.customer_publish_approved!=='true')continue;
        const m=await f.json();
        // The existing publishers scan today and tomorrow. Do not invoke them on a mixed legacy slate.
        if(m.scope!=='OWNER_TIMEFORM_NATIVE_CORE_V1'||m.source_scope!=='OWNER_TIMEFORM_NATIVE_CORE_V1'||m.status!=='VERIFIED_STAGED'||m.race_date!==date)return;
        native.push(date);
      }
      if(!native.length)return;
      const tasks=new Set();
      for(const date of native){
        const b=env.CARDS_BUCKET;
        if(!await b.head('projections/qa/'+date+'/staged-catalog-receipt.json'))tasks.add('cards');
        const ref=await b.get('pick-tickets/native-reference-stage/'+date+'.json');
        if(ref&&ref.customMetadata?.reference_policy==='OWNER_DEFAULT_MINIMUM_50_CENTS_V1'){
          const packet=await ref.json();
          for(const t of packet.tracks||[]){
            if(/^[a-z0-9-]+$/.test(t.slug)&&!await b.head('pick-tickets/native-reference-catalog/'+date+'/'+t.slug+'.json')&&!await b.head('racing-intelligence/product-tabs/pick-tickets/'+date+'/'+t.slug+'.json')){tasks.add('pick');break;}
          }
        }
        for(const [mode,task] of [['longshot-radar','radar'],['target-list','target']]){
          const root='intelligence/'+mode+'/staging/'+date+'/';
          if(await b.head(root+'gpt-reviewed-0001.json')){
            if(!await b.head(root+'gpt-prepared-0001.json'))tasks.add(task);
          }else if(date<'2026-12-22'&&await b.head(root+'revision-0001.json')&&!await b.head(root+'prepared-0001.json'))tasks.add(task);
        }
      }
      // A supplemental track failure must not block already-approved independent products.
      let supplement={registered:0};
      try{supplement=await syncNativeSupplementCatalog(env,controller.scheduledTime);}catch(e){console.warn('Native supplemental catalog held',String(e?.message||e).slice(0,200));}
      if(!tasks.size&&!supplement.registered)return;
      const actions={cards:()=>syncStagedRaceCardCatalog(env,controller.scheduledTime),pick:()=>prepareScheduledPickStages(env,controller.scheduledTime),radar:()=>prepareScheduledRadarStages(env,controller.scheduledTime),target:()=>prepareScheduledTargetStages(env,controller.scheduledTime)};
      for(const name of tasks){try{console.info('Native catalog '+name,JSON.stringify(await actions[name]()));}catch(e){console.warn('Native catalog '+name+' held',String(e?.message||e).slice(0,200));}}
      await syncDailyBundles(env);
    })().catch(e=>console.warn('Native catalog reconciliation held',String(e?.message||e).slice(0,200))));
    // Racing Wire intentionally disabled: no background ingestion or API calls.
    ctx.waitUntil(publishScheduledJournalArticles(env).catch(e=>console.warn('Scheduled Journal publication deferred',String(e).slice(0,160))));
    ctx.waitUntil(sendQueuedEmails(env,8));
    ctx.waitUntil(sendRaceCardAlerts(env,20).catch(e=>console.warn('Race Card alert queue retry deferred',String(e).slice(0,120))));
    if(hourlyDue)ctx.waitUntil(reconcileMemberships(env,25));
    if(cleanupDue)ctx.waitUntil(purgeExpiredRacePdfs(env,8).catch(e=>console.warn('Expired PDF cleanup deferred',String(e).slice(0,140))));
    if(cleanupDue)ctx.waitUntil(purgeStaleRacingStaging(env,24).then(result=>{
      if(result.catalog_archived||result.private_pdfs_purged)console.info('Stale racing staging cleaned',result);
    }).catch(e=>console.warn('Stale racing staging cleanup deferred',String(e).slice(0,140))));
  }
};

