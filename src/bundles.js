/* Automatic bundles: only server-authorized admin users can edit memberships.
   Buyer entitlements are captured at checkout, not resolved from the live catalog
   after payment. R2 keys are never exposed in an API response. */
import {ensureReleaseSchedule,validReleaseAt,releaseAt3amEastern,pdfExpiryFromRaceDate} from './publication-schedule.js';
import {readyProductTabProductIds,PRODUCT_TAB_CATEGORIES} from './product-tab-content.js';
export const BUNDLE_KEY = '__rr_bundle__';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES=new Set(['Race Cards','Pick Tickets','Longshot Radar','Stable Notes','Target List']);
const HEAD={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const out=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:HEAD});
const bad=(message,status=400)=>out({error:message},status);
function validDate(s) {
  if (!s) return true;
  if (typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d=new Date(s+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s;
}
function originOk(request) {
  const u=new URL(request.url);return request.headers.get('origin')===u.origin&&request.headers.get('sec-fetch-site')!=='cross-site';
}
async function payload(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw Error('Expected JSON');
  if (Number(request.headers.get('content-length')||0)>12000) throw Error('Request too large');
  const raw=await request.text();if(raw.length>12000)throw Error('Request too large');
  let data;try{data=JSON.parse(raw);}catch{throw Error('Invalid JSON');}
  const title=String(data?.title||'').trim();
  const description=String(data?.description||'').trim();
  const category=String(data?.category||'');
  const race_date=data?.race_date||null;
  const price_cents=Number(data?.price_cents);
  const status=String(data?.status||'draft');
  const product_ids=data?.product_ids;
  const id=data?.id?String(data.id):null;
  const release_at=data?.release_at===undefined?undefined:(data.release_at||null);
  if(id&&!UUID.test(id))throw Error('Invalid bundle request ID');
  if(title.length<3||title.length>140)throw Error('Bundle name must contain 3–140 characters');
  if(description.length>4000)throw Error('Bundle description too long');
  if(!CATEGORIES.has(category))throw Error('Invalid collection');
  if(!validDate(race_date))throw Error('Invalid race date');
  if(!Number.isSafeInteger(price_cents)||price_cents<0||price_cents>500000)throw Error('Invalid price');
  if(!['draft','published','archived'].includes(status))throw Error('Invalid status');
  if(status==='published'&&price_cents<50)throw Error('Bundles must cost at least $0.50 to publish');
  if(!validReleaseAt(release_at))throw Error('Invalid scheduled release timestamp');
  if(release_at&&status!=='published')throw Error('Scheduled bundles must have published status');
  if(!Array.isArray(product_ids)||product_ids.length<2||product_ids.length>100||
    product_ids.some(x=>typeof x!=='string'||!UUID.test(x))||
    new Set(product_ids).size!==product_ids.length)throw Error('Select 2–100 different racing tabs');
  return {id,title,description,category,race_date,price_cents,status,product_ids,release_at};
}
function releaseWindowValid(utc){
  const time=Date.parse(utc.replace(' ','T')+'Z');
  return time>=Date.now()+60000&&time<=Date.now()+366*86400000;
}
function eligibleChild(p){return !!p&&p.pdf_key!==BUNDLE_KEY&&PRODUCT_TAB_CATEGORIES.includes(p.category)&&!!p.race_date&&validDate(p.race_date)&&!!p.pdf_expires_at&&Date.parse(String(p.pdf_expires_at).replace(' ','T')+'Z')>Date.now()&&!p.pending_release&&(p.status==='published'||p.status==='draft');}
async function validatedChildren(env,ids) {
  const placeholders=ids.map(()=>'?').join(',');
  const result=await env.STORE_DB.prepare(
    "SELECT p.id,p.title,p.category,p.race_date,p.track,p.pdf_key,p.pdf_expires_at,p.status,a.product_id AS asset_id,CASE WHEN s.release_at>CURRENT_TIMESTAMP THEN 1 ELSE 0 END AS pending_release FROM products p LEFT JOIN bundle_only_assets a ON a.product_id=p.id LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id IN ("+placeholders+")"
  ).bind(...ids).all();
  const byId=new Map((result.results||[]).map(p=>[p.id,p]));
  const rows=ids.map(id=>byId.get(id));
  for(const p of rows)if(!eligibleChild(p))
    throw Error('Include only dated tab editions with a current access window');
  const ready=await readyProductTabProductIds(env,rows);
  for(const p of rows)if(!ready.has(p.id))
    throw Error('Tab content is not available for '+p.category+' on '+p.race_date);
  return rows;
}
function bundleExpiry(b,children,releaseAt){
  const cutoffs=children.map(p=>p.pdf_expires_at);
  const dateCutoff=pdfExpiryFromRaceDate(b.race_date);
  if(dateCutoff)cutoffs.push(dateCutoff);
  const expiry=cutoffs.sort()[0];
  if(!expiry||!Number.isFinite(Date.parse(expiry.replace(' ','T')+'Z'))||Date.parse(expiry.replace(' ','T')+'Z')<=Date.now())throw Error('Bundle access period has ended');
  if(releaseAt&&releaseAt>=expiry)throw Error('Bundle release must precede the access cutoff');
  return expiry;
}
function slugFor(title,id) {
  return (title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'bundle')+'-'+id.slice(0,8);
}
async function allBundles(env) {
  const [bundleRows,itemRows,singleRows]=await Promise.all([
    env.STORE_DB.prepare(
      "SELECT p.id,p.title,p.category,p.race_date,p.description,p.price_cents,p.status,p.created_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.pdf_key=? AND p.status!='archived' ORDER BY p.created_at DESC LIMIT 100"
    ).bind(BUNDLE_KEY).all(),
    env.STORE_DB.prepare(
      "SELECT bi.bundle_id,bi.product_id,p.id,p.title,p.category,p.race_date,p.track,p.status,p.pdf_key,p.pdf_expires_at,a.product_id AS asset_id,CASE WHEN s.release_at>CURRENT_TIMESTAMP THEN 1 ELSE 0 END AS pending_release FROM bundle_items bi LEFT JOIN products b ON b.id=bi.bundle_id LEFT JOIN products p ON p.id=bi.product_id LEFT JOIN bundle_only_assets a ON a.product_id=p.id LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE b.pdf_key=? AND b.status!='archived' AND b.id IN (SELECT id FROM products WHERE pdf_key=? AND status!='archived' ORDER BY created_at DESC LIMIT 100) ORDER BY b.created_at DESC,bi.position"
    ).bind(BUNDLE_KEY,BUNDLE_KEY).all(),
    env.STORE_DB.prepare(
      "SELECT p.id,p.title,p.category,p.race_date,p.track,p.pdf_key,p.pdf_expires_at,p.price_cents,p.status,COALESCE(a.created_at,p.created_at) AS uploaded_at,CASE WHEN a.product_id IS NOT NULL THEN 1 ELSE 0 END AS bundle_only,CASE WHEN EXISTS(SELECT 1 FROM product_release_schedule s WHERE s.product_id=p.id AND s.release_at>CURRENT_TIMESTAMP) THEN 1 ELSE 0 END AS pending_release,CASE WHEN p.pdf_expires_at IS NOT NULL AND datetime(p.pdf_expires_at)>CURRENT_TIMESTAMP AND NOT EXISTS(SELECT 1 FROM product_release_schedule s WHERE s.product_id=p.id AND s.release_at>CURRENT_TIMESTAMP) THEN 1 ELSE 0 END AS bundle_eligible FROM products p LEFT JOIN bundle_only_assets a ON a.product_id=p.id WHERE p.status IN ('published','draft') AND COALESCE(p.pdf_key,'') != ? AND p.category IN ('Race Cards','Pick Tickets','Longshot Radar','Target List') ORDER BY uploaded_at DESC,p.id DESC LIMIT 250"
    ).bind(BUNDLE_KEY).all()
  ]);
  const allItems=itemRows.results||[];
  const byBundle=new Map();
  for(const item of allItems){
    if(!byBundle.has(item.bundle_id))byBundle.set(item.bundle_id,[]);
    byBundle.get(item.bundle_id).push(item);
  }
  const bundles=[];
  for(const bundle of bundleRows.results||[]){
    const items=byBundle.get(bundle.id)||[];
    const components=items.map(item=>({
      id:item.product_id,title:item.title,status:item.status,
      available:eligibleChild(item),
      bundle_only:!!item.asset_id
    }));
    bundles.push({...bundle,categories:[...new Set([bundle.category,...items.map(x=>x.category)].filter(Boolean))],
      product_ids:items.map(x=>x.product_id),components});
  }
  const available_products=(singleRows.results||[]).map(item=>({
    ...item,bundle_eligible:eligibleChild(item)?1:0
  }));
  return out({bundles,available_products});
}
export async function handleAdminBundles(request,env,path) {
  if (!env.STORE_DB) return bad('Database unavailable',503);
  await ensureReleaseSchedule(env);
  if (!['GET','POST','PATCH'].includes(request.method))return bad('Method not allowed',405);
  if(request.method!=='GET'&&!originOk(request))return bad('Same-origin request required',403);
  if(path==='/api/admin/bundles'&&request.method==='GET')return allBundles(env);
  if(path==='/api/admin/bundles'&&request.method==='POST') {
    let b,release_at,expiresAt;try{
      b=await payload(request);
      release_at=b.status==='published'?(b.release_at||releaseAt3amEastern(b.race_date)):null;
      if(b.id){
        const existing=await env.STORE_DB.prepare('SELECT status,pdf_key FROM products WHERE id=?').bind(b.id).first();
        if(existing){
          if(existing.pdf_key!==BUNDLE_KEY)return bad('This request ID is already in use',409);
          if(existing.status==='archived')return bad('This bundle was already removed',409);
          return out({id:b.id,created:false,already_exists:true});
        }
      }
      if(release_at&&!releaseWindowValid(release_at))throw Error('Choose a release at least one minute ahead, within the next year');
      expiresAt=bundleExpiry(b,await validatedChildren(env,b.product_ids),release_at);
    }catch(e){return bad(e.message);}
    const id=b.id||crypto.randomUUID();
    const ops=[env.STORE_DB.prepare(
      "INSERT INTO products (id,title,slug,category,race_date,track,description,price_cents,pdf_key,image_url,status,pdf_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(id,b.title,slugFor(b.title,id),b.category,b.race_date,'',b.description,b.price_cents,BUNDLE_KEY,null,b.status,expiresAt)];
    b.product_ids.forEach((p,i)=>ops.push(env.STORE_DB.prepare(
      'INSERT INTO bundle_items (bundle_id,product_id,position) VALUES (?,?,?)'
    ).bind(id,p,i)));
    if(release_at)ops.push(env.STORE_DB.prepare(
      'INSERT INTO product_release_schedule(product_id,release_at) VALUES (?,?)'
    ).bind(id,release_at));
    await env.STORE_DB.batch(ops);
    return out({id,created:true},201);
  }
  const m=path.match(/^\/api\/admin\/bundles\/([0-9a-f-]{36})$/i);
  if(!m||request.method!=='PATCH')return bad('Not found',404);
  const id=m[1];
  const original=await env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id=? AND p.pdf_key=?").bind(id,BUNDLE_KEY).first();
  if(!original)return bad('Bundle not found',404);
  let b,release_at,expiresAt;
  try{
    b=await payload(request);
    if(b.product_ids.includes(id))throw Error('Bundles cannot contain bundles');
    const requestedRelease=b.release_at===undefined?(original.release_at||null):b.release_at;
    release_at=b.status==='published'?(requestedRelease||releaseAt3amEastern(b.race_date)):null;
    if(release_at&&release_at!==original.release_at){
      if(!releaseWindowValid(release_at))throw Error('Choose a release at least one minute ahead, within the next year');
      if(original.status==='published'&&(!original.release_at||Date.parse(original.release_at.replace(' ','T')+'Z')<=Date.now())&&
        release_at!==releaseAt3amEastern(b.race_date))
        throw Error('An already-live bundle cannot be scheduled again. Create a new draft');
    }
    expiresAt=b.status==='archived'?original.pdf_expires_at:bundleExpiry(b,await validatedChildren(env,b.product_ids),release_at);
  }catch(e){return bad(e.message);}
  const ops=[
    env.STORE_DB.prepare("UPDATE products SET title=?,category=?,race_date=?,description=?,price_cents=?,status=?,pdf_expires_at=? WHERE id=? AND pdf_key=?")
      .bind(b.title,b.category,b.race_date,b.description,b.price_cents,b.status,expiresAt,id,BUNDLE_KEY),
    env.STORE_DB.prepare('DELETE FROM bundle_items WHERE bundle_id=?').bind(id)
  ];
  b.product_ids.forEach((p,i)=>ops.push(env.STORE_DB.prepare(
    'INSERT INTO bundle_items (bundle_id,product_id,position) VALUES (?,?,?)'
  ).bind(id,p,i)));
  if(release_at){
    ops.push(env.STORE_DB.prepare('INSERT INTO product_release_schedule(product_id,release_at) VALUES (?,?) ON CONFLICT(product_id) DO UPDATE SET release_at=excluded.release_at').bind(id,release_at));
  }else{
    ops.push(env.STORE_DB.prepare('DELETE FROM product_release_schedule WHERE product_id=?').bind(id));
  }
  await env.STORE_DB.batch(ops);
  return out({id,updated:true});
}
