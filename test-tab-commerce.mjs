import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {handleCommerce,checkoutReadiness,verifyStoreAccessCode} from './src/commerce.js';
import {handleProductTabs} from './src/product-tabs.js';
import {pdfExpiryFromRaceDate} from './src/publication-schedule.js';
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (id TEXT PRIMARY KEY,title TEXT,slug TEXT,category TEXT,race_date TEXT,track TEXT,description TEXT,price_cents INTEGER,pdf_key TEXT,image_url TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
for (const file of ['001_stripe_orders.sql','002_email_delivery.sql','003_live_readiness.sql','004_automatic_bundles.sql','005_bundle_only_assets.sql','006_seven_day_access.sql']) db.exec(readFileSync('./migrations/'+file,'utf8'));
const item='ceb80f18-4e0d-4363-8323-0cdbe12d51de';
// Checkout fixtures must remain eligible under the rolling 3 AM race-day cutoff.
const fixtureDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
db.prepare('INSERT INTO products (id,title,slug,category,race_date,track,description,price_cents,pdf_key,status) VALUES (?,?,?,?,?,?,?,?,?,?)')
 .run(item,'Live Card','test','Race Cards',fixtureDate,'Keeneland','Paid tab',100,null,'published');
const other='11111111-1111-4111-8111-111111111111',bundle='22222222-2222-4222-8222-222222222222';
const add=db.prepare('INSERT INTO products (id,title,slug,category,race_date,track,description,price_cents,pdf_key,status) VALUES (?,?,?,?,?,?,?,?,?,?)');
add.run(other,'Other Track','other','Race Cards',fixtureDate,'Aqueduct','Separate paid tab',100,null,'published');
add.run(bundle,'Daily Cards','bundle','Race Cards',fixtureDate,'','Two tabs',100,'__rr_bundle__','published');
db.prepare('INSERT INTO bundle_items (bundle_id,product_id,position) VALUES (?,?,?)').run(bundle,item,0);
db.prepare('INSERT INTO bundle_items (bundle_id,product_id,position) VALUES (?,?,?)').run(bundle,other,1);
const cards=new Map();
for(const track of ['Keeneland','Aqueduct']){
 const card={schema_version:1,race_date:fixtureDate,track_name:track,projection_status:'prescratch',factor_basis:'verified_prescratch',model_receipts:{tri_sha256:'a'.repeat(64),f4_sha256:'b'.repeat(64)},races:[{race_number:1,purse:'$10,000',entries:[{program_number:'1',horse_name:'Synthetic QA runner',rank:1,win_probability:100,win_probability_exact:100,f4_probabilities:{exact_p1:1,exact_p2:0,exact_p3:0,exact_p4:0,exact_p5:0,p6_plus:0,top2:1,top3:1,top4:1}}]}]};
 cards.set('projections/dashboard/'+fixtureDate+'/'+track.toLowerCase()+'.json',JSON.stringify(card));
}
const bucket={async list({prefix=''}){return {objects:[...cards.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}},async get(key){assert.ok(!key.endsWith('.pdf'),'No PDF storage read in current commerce');const raw=cards.get(key);return raw?{text:async()=>raw,json:async()=>JSON.parse(raw),customMetadata:{customer_publish_approved:'true'}}:null}};
const wrap={prepare(sql){let args=[];const x={bind(...a){args=a;return x;},first(){return db.prepare(sql).get(...args);},all(){return {results:db.prepare(sql).all(...args)};},run(){const r=db.prepare(sql).run(...args);return {meta:{changes:r.changes}};}};return x;},async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const x=stmts.map(s=>s.run());db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}};
const env={STORE_DB:wrap,CARDS_BUCKET:bucket,STRIPE_SECRET_KEY:'sk_test_fake',STRIPE_WEBHOOK_SECRET:'whsec_test_fake_0123456789abc',STRIPE_LIVE_SECRET_KEY:'rk_live_fake',STRIPE_LIVE_WEBHOOK_SECRET:'whsec_live_fake_0123456789abc',RR_DELIVERY_SIGNING_KEY:'0123456789abcdef0123456789abcdef0123456789abcdef',RESEND_API_KEY:'re_fake',ADMIN_EMAIL:'admin@example.test',RR_PAYMENT_MODE:'live',RR_LIVE_ACTIVATION:'CONFIRM_LIVE_SALES'};
// Test least-privilege rk_live_ and the backward-compatible sk_live_ format.
assert.deepEqual(checkoutReadiness(env),{payment_mode:'live',checkout_ready:true,requirements:{store_database:true,private_storage:true,stripe_key:true,stripe_webhook:true,email_delivery:true,access_signing_key:true,live_activation:true,dedicated_live_signing_key:true}});
for(const [key,ready] of [['sk_live_fake',true],['sk_test_fake',false],['rk_test_fake',false],['not_a_stripe_key',false],['rk_live_fake',true]]){
  env.STRIPE_LIVE_SECRET_KEY=key;
  assert.equal(checkoutReadiness(env).checkout_ready,ready,`Live readiness key format ${key}`);
}
env.STRIPE_LIVE_SECRET_KEY='rk_live_fake';
const sid1='cs_live_'+'A'.repeat(50),sid2='cs_live_'+'B'.repeat(50),sid3='cs_live_'+'D'.repeat(50),sid4='cs_live_'+'E'.repeat(50),sid5='cs_live_'+'F'.repeat(50);let sessionCounter=0,mails=[],stripeCalls=0;
const origFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 if(String(url).includes('api.stripe.com/v1/checkout/sessions')){
   stripeCalls++;assert.equal(options.headers.Authorization,'Bearer rk_live_fake');
   const form=new URLSearchParams(options.body);assert.equal(form.get('line_items[0][price_data][unit_amount]'),'100');assert.equal(form.get('allow_promotion_codes'),'true');
   return Response.json({id:[sid1,sid2,sid3,sid4,sid5][sessionCounter++]||sid5,url:'https://checkout.stripe.com/c/pay/live',livemode:true});
 }
 if(String(url).includes('api.resend.com/emails')){
   const m=JSON.parse(options.body);mails.push(m);
   assert.equal(m.from,'Rail & Rye Racing <orders@railandryeracing.com>');
   assert.ok(!m.subject.endsWith('(TEST)'));
   assert.ok(!m.html.includes('SANDBOX ONLY'));
   return Response.json({id:'live_email_'+mails.length});
 }
 throw Error('Unexpected external request '+url);
};
const run=(req)=>handleCommerce(req,env,new URL(req.url),ctx);
const root='https://railandryeracing.com';
const tabs=req=>handleProductTabs(req,env,new URL(req.url));
const getTab=(path,cookie='')=>tabs(new Request(root+path,{headers:{cookie}}));
const accessPath='/api/product-tabs/access';
const editionPath='/api/product-tabs/edition?category=Race%20Cards&date='+fixtureDate;
const cookieFor=response=>response.headers.get('set-cookie')?.split(';')[0];
const post=(path,body)=>new Request(root+path,{method:'POST',headers:{Origin:root,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(body)});
const jobs=[];const ctx={waitUntil(p){jobs.push(p)}};
async function flush(){await Promise.all(jobs.splice(0));}
async function sig(payload,mode='live'){
 const t=Math.floor(Date.now()/1000);const secret=mode==='live'?env.STRIPE_LIVE_WEBHOOK_SECRET:env.STRIPE_WEBHOOK_SECRET;
 const k=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const v=Buffer.from(await webcrypto.subtle.sign('HMAC',k,new TextEncoder().encode(t+'.'+payload))).toString('hex');return `t=${t},v1=${v}`;
}
async function event(evt,mode='live'){const body=JSON.stringify(evt);return new Request(root+'/api/stripe/'+(mode==='live'?'live-webhook':'webhook'),{method:'POST',headers:{'Stripe-Signature':await sig(body,mode)},body});}
assert.equal((await getTab(editionPath)).status,403,'Unpaid tab cannot be read');
const missingKey='projections/dashboard/'+fixtureDate+'/keeneland.json',savedCard=cards.get(missingKey);
cards.delete(missingKey);
assert.equal((await run(post('/api/checkout',{product_id:item}))).status,409,'Do not sell an unpublished tab');
assert.equal(stripeCalls,0);
cards.set(missingKey,savedCard);
const launch=await run(post('/api/checkout',{product_id:item}));assert.equal(launch.status,200);assert.equal((await launch.json()).url,'https://checkout.stripe.com/c/pay/live');assert.equal(stripeCalls,1);
const pending=db.prepare('SELECT * FROM orders').get();assert.equal(pending.stripe_session_id,sid1);
assert.equal(pending.access_days,7,'Seven-day maximum, bounded by racing-date cutoff');
assert.equal(pending.pdf_key,'__rr_tab_access__');
assert.equal(pending.pdf_expires_at,pdfExpiryFromRaceDate(fixtureDate));
assert.equal((await tabs(post('/api/product-tabs/activate',{session_id:sid1}))).status,403,'Pending checkout cannot activate');
const payment={id:sid1,livemode:true,payment_status:'paid',mode:'payment',currency:'usd',amount_subtotal:100,amount_total:100,total_details:{amount_discount:0,amount_tax:0,amount_shipping:0},metadata:{order_id:pending.id},payment_intent:'pi_live_123',customer_details:{email:'buyer@example.org'}};
const completed={id:'evt_live_1111111111',livemode:true,type:'checkout.session.completed',data:{object:payment}};
// Signed test endpoint will reject a live event even if signed with test secret.
assert.equal((await run(await event(completed,'test'))).status,400);
assert.equal((await run(await event(completed))).status,200);await flush();
assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(pending.id).status,'paid');
assert.equal(mails.length,1);assert.ok(mails[0].html.includes('store/access.html?code='));
assert.equal((await run(await event(completed))).status,200);await flush();assert.equal(mails.length,1);
const recoverCode=new URL(mails[0].html.match(/href="(https:\/\/railandryeracing\.com\/store\/access\.html\?code=[^"]+)"/)[1]).searchParams.get('code');
assert.equal(await verifyStoreAccessCode(recoverCode,env),pending.id);
const activated=await tabs(post('/api/product-tabs/activate',{code:recoverCode}));assert.equal(activated.status,200);
const cookie=cookieFor(activated);assert.ok(cookie?.startsWith('__Host-rr_product_tab='));
const access=await (await getTab(accessPath,cookie)).json();assert.deepEqual(access.days.map(d=>d.product_id),[item]);
const unlocked=await getTab(editionPath,cookie);assert.equal(unlocked.status,200);
assert.deepEqual((await unlocked.json()).cards.map(row=>row.card.track_name),['Keeneland'],'Purchase must not unlock other tracks');
const delivery=await run(post('/api/delivery/items',{code:recoverCode}));assert.equal(delivery.status,200);
assert.equal((await delivery.json()).tab_access,true);
assert.equal((await run(post('/api/delivery/download',{code:recoverCode}))).status,410,'Tab access never downloads a PDF');
// Backward compatibility: V4.1 emailed tokens were signed with the old test
// webhook secret. They must remain valid for their original 24-hour lifespan.
const oldJob=db.prepare('SELECT id,order_id FROM email_jobs WHERE purpose=?').get('purchase');
const hmac=async(secret,message)=>{const k=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Buffer.from(await webcrypto.subtle.sign('HMAC',k,new TextEncoder().encode(message))).toString('hex');};
const legacyCode=oldJob.id+'.'+await hmac(env.STRIPE_WEBHOOK_SECRET,`rr-delivery-v3|${oldJob.id}|${oldJob.order_id}`);
assert.equal(await verifyStoreAccessCode(legacyCode,env),pending.id,'Existing signed activation codes remain valid');
assert.equal((await run(post('/api/recovery/request',{email:'buyer@example.org'}))).status,200);await flush();assert.equal(mails.length,2);
const refund={id:'evt_live_2222222222',livemode:true,type:'charge.refunded',data:{object:{payment_intent:'pi_live_123',refunded:true}}};
assert.equal((await run(await event(refund))).status,200);await flush();
assert.equal(await verifyStoreAccessCode(recoverCode,env),null);
assert.equal(await verifyStoreAccessCode(legacyCode,env),null,'Refund blocks legacy activation codes too');
assert.equal((await getTab(editionPath,cookie)).status,403,'Refund revokes an already-issued cookie');
assert.equal(db.prepare('SELECT reason FROM payment_revocations WHERE payment_intent=?').get('pi_live_123').reason,'refund');
// Refund arrives before the Checkout Session completion: it MUST NOT create an entitlement.
const second=await run(post('/api/checkout',{product_id:item}));assert.equal(second.status,200);
const pending2=db.prepare('SELECT id FROM orders WHERE stripe_session_id=?').get(sid2);
const earlyRefund={id:'evt_live_3333333333',livemode:true,type:'charge.refunded',data:{object:{payment_intent:'pi_live_456',refunded:true}}};
assert.equal((await run(await event(earlyRefund))).status,200);
const completed2={id:'evt_live_4444444444',livemode:true,type:'checkout.session.completed',data:{object:{...payment,id:sid2,metadata:{order_id:pending2.id},payment_intent:'pi_live_456'}}};
assert.equal((await run(await event(completed2))).status,200);await flush();
assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(pending2.id).status,'pending');
assert.equal(mails.length,2,'Previously refunded purchase may not email buyer');
// A synthetic paid tab order exercises recovery and dispute revocation.
const thirdOrder='d68fa657-ab00-46e7-ac9d-36ad96514a0c',thirdJob='purchase-'+thirdOrder;
db.prepare(`INSERT INTO orders (id,product_id,product_title,pdf_key,amount_cents,stripe_session_id,stripe_payment_intent,buyer_email,status,paid_at,access_days,pdf_expires_at)
 VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,7,?)`).run(thirdOrder,item,'Recovery Tab','__rr_tab_access__',100,'cs_live_'+'C'.repeat(50),'pi_live_quota','afterpause@example.org','paid',pdfExpiryFromRaceDate(fixtureDate));
db.prepare("INSERT INTO email_jobs(id,order_id,email,purpose,state,sent_at) VALUES (?,?,?,'purchase','sent',CURRENT_TIMESTAMP)").run(thirdJob,thirdOrder,'afterpause@example.org');
const thirdCode=thirdJob+'.'+await hmac(env.RR_DELIVERY_SIGNING_KEY,`rr-delivery-v3|${thirdJob}|${thirdOrder}`);
assert.equal(await verifyStoreAccessCode(thirdCode,env),thirdOrder);
db.prepare("UPDATE email_jobs SET sent_at=datetime('now','-25 hours') WHERE id=?").run(thirdJob);
assert.equal(await verifyStoreAccessCode(thirdCode,env),null,'Expired activation links are rejected');
env.RR_LIVE_ACTIVATION='NO';
const products=await (await run(new Request(root+'/api/products'))).json();assert.equal(products.checkout_mode,'paused');assert.equal(products.checkout_ready,false);
assert.equal((await run(post('/api/checkout',{product_id:item}))).status,503);
assert.equal((await run(post('/api/recovery/request',{email:'afterpause@example.org'}))).status,200);await flush();
assert.equal(mails.length,3,'Recovery works when checkout is paused');
const recovered=new URL(mails[2].html.match(/href="(https:\/\/railandryeracing\.com\/store\/access\.html\?code=[^"]+)"/)[1]).searchParams.get('code');
const thirdActivation=await tabs(post('/api/product-tabs/activate',{code:recovered}));assert.equal(thirdActivation.status,200);
const thirdCookie=cookieFor(thirdActivation);
assert.equal((await getTab(editionPath,thirdCookie)).status,200);
db.prepare("UPDATE orders SET pdf_expires_at=datetime('now','-1 minute') WHERE id=?").run(thirdOrder);
assert.equal((await getTab(editionPath,thirdCookie)).status,403,'Race-day cutoff revokes cookie even before seven-day maximum');
db.prepare('UPDATE orders SET pdf_expires_at=? WHERE id=?').run(pdfExpiryFromRaceDate(fixtureDate),thirdOrder);
const dispute={id:'evt_live_5555555555',livemode:true,type:'charge.dispute.created',data:{object:{payment_intent:'pi_live_quota'}}};
assert.equal((await run(await event(dispute))).status,200);await flush();
assert.equal((await getTab(editionPath,thirdCookie)).status,403,'Dispute revokes tab access');
assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(thirdOrder).status,'revoked');
// Discounted paid orders must match Stripe's signed pre-discount subtotal.
env.RR_LIVE_ACTIVATION='CONFIRM_LIVE_SALES';
const discounted=await run(post('/api/checkout',{product_id:item}));assert.equal(discounted.status,200);
const discountOrder=db.prepare('SELECT id FROM orders WHERE stripe_session_id=?').get(sid3);
const discountedPaid={...payment,id:sid3,metadata:{order_id:discountOrder.id},
  payment_intent:'pi_live_discounted',amount_total:75,
  total_details:{amount_discount:25,amount_shipping:0,amount_tax:0}};
assert.equal((await run(await event({id:'evt_live_discounted_1',livemode:true,type:'checkout.session.completed',data:{object:discountedPaid}}))).status,200);
await flush();
assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(discountOrder.id).status,'paid','25% promo purchase still delivers');
assert.equal(db.prepare('SELECT purpose FROM email_jobs WHERE order_id=?').get(discountOrder.id).purpose,'purchase');

// A valid 100%-off code produces a Stripe no-payment-required completion.
const freeLaunch=await run(post('/api/checkout',{product_id:bundle}));assert.equal(freeLaunch.status,200);
const freeOrder=db.prepare('SELECT id FROM orders WHERE stripe_session_id=?').get(sid4);
const freePaid={...payment,id:sid4,metadata:{order_id:freeOrder.id},payment_intent:null,
  amount_total:0,payment_status:'no_payment_required',
  total_details:{amount_discount:100,amount_shipping:0,amount_tax:0}};
assert.equal((await run(await event({id:'evt_live_free_1',livemode:true,type:'checkout.session.completed',data:{object:freePaid}}))).status,200);
await flush();
const completedFree=db.prepare('SELECT status,stripe_payment_intent FROM orders WHERE id=?').get(freeOrder.id);
assert.equal(completedFree.status,'paid','100% promo Checkout delivers a free entitlement after signed Stripe event');
assert.equal(completedFree.stripe_payment_intent,null);
assert.equal(db.prepare('SELECT purpose FROM email_jobs WHERE order_id=?').get(freeOrder.id).purpose,'purchase');
assert.deepEqual(db.prepare('SELECT pdf_key FROM bundle_order_items WHERE order_id=? ORDER BY position').all(freeOrder.id).map(x=>x.pdf_key),['__rr_tab_access__','__rr_tab_access__']);
const bundleActivation=await tabs(post('/api/product-tabs/activate',{session_id:sid4}));assert.equal(bundleActivation.status,200);
const bundleCookie=cookieFor(bundleActivation);
const bundleEdition=await getTab(editionPath,bundleCookie);assert.equal(bundleEdition.status,200);
assert.deepEqual((await bundleEdition.json()).cards.map(x=>x.card.track_name).sort(),['Aqueduct','Keeneland']);

// Invalid arithmetic cannot authorize a tab, even when a Checkout event is signed.
const badLaunch=await run(post('/api/checkout',{product_id:item}));assert.equal(badLaunch.status,200);
const badOrder=db.prepare('SELECT id FROM orders WHERE stripe_session_id=?').get(sid5);
const forged={...payment,id:sid5,metadata:{order_id:badOrder.id},
  payment_intent:'pi_live_invalid_discount',amount_total:75,
  total_details:{amount_discount:10,amount_shipping:0,amount_tax:0}};
assert.equal((await run(await event({id:'evt_live_invalid_1',livemode:true,type:'checkout.session.completed',data:{object:forged}}))).status,200);
await flush();
assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(badOrder.id).status,'pending','Inconsistent discount must not grant tabs');

// Fail-closed: missing production keys means checkout unavailable (not automatic fallback).
env.RR_LIVE_ACTIVATION='CONFIRM_LIVE_SALES';delete env.STRIPE_LIVE_SECRET_KEY;
assert.equal((await run(post('/api/checkout',{product_id:item}))).status,503);
globalThis.fetch=origFetch;
console.log('PASS tab commerce: published content gate, exact track entitlements, bundles, signed payments, promos, refund/dispute revocation, cutoff and recovery; no PDFs or network.');
