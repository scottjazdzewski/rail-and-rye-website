import {syncDailyBundles} from './daily-bundles.js';
import {syncExistingGPTProductCatalog} from './gpt-product-catalog-sync.js';
import {prepareScheduledPickStages} from './pick-tickets-staging.js';
import {prepareScheduledRadarStages} from './longshot-radar-staging.js';
import {registerVerifiedNovember30Target} from './target-list-staging.js';
import {PRODUCT_TAB_CATEGORIES} from './product-tab-content.js';
const date="2026-11-30";
let running=null,lastAttempt=0;
export async function repairNovember30Universal(env,now=Date.now()){
 if(now<Date.parse(date+"T08:00:00Z")||now>=Date.parse("2026-12-01T08:00:00Z")||!env?.STORE_DB||!env?.CARDS_BUCKET)return;
 if(running)return running;
 if(now-lastAttempt<30000)return;
 lastAttempt=now;
 running=(async()=>{
  const db=env.STORE_DB;
  const parent=await db.prepare("SELECT id,price_cents FROM products WHERE category='Race Cards' AND title='Universal Access' AND race_date=? AND status='published' AND pdf_key='__rr_bundle__' AND datetime(pdf_expires_at)>CURRENT_TIMESTAMP").bind(date).first();
  if(parent){
   const child=(await db.prepare("SELECT p.id,p.category FROM bundle_items b JOIN products p ON p.id=b.product_id WHERE b.bundle_id=? AND p.race_date=? AND p.status='published' AND datetime(p.pdf_expires_at)>CURRENT_TIMESTAMP").bind(parent.id,date).all()).results||[];
   const all=(await db.prepare("SELECT id,category FROM products WHERE race_date=? AND status='published' AND category IN ('Race Cards','Pick Tickets','Longshot Radar','Target List') AND COALESCE(pdf_key,'')<>'__rr_bundle__' AND datetime(pdf_expires_at)>CURRENT_TIMESTAMP AND NOT EXISTS(SELECT 1 FROM bundle_only_assets a WHERE a.product_id=products.id)").bind(date).all()).results||[];
   if(parent.price_cents===600&&PRODUCT_TAB_CATEGORIES.every(c=>child.some(p=>p.category===c))&&all.every(p=>child.some(c=>c.id===p.id)))return;
  }
  // Use only the existing certified customer-stage and catalog paths.
  await Promise.allSettled([prepareScheduledPickStages(env),prepareScheduledRadarStages(env),registerVerifiedNovember30Target(env)]);
  const catalog=await syncExistingGPTProductCatalog(env,"sync_existing",date);
  const bundles=await syncDailyBundles(env,date);
  console.log("November 30 bundle reconciliation",catalog.synced_count,bundles);
 })().finally(()=>{running=null;});
 return running;
}
