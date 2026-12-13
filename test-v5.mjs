import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {handleCommerce,checkoutReadiness,verifyStoreAccessCode} from './src/commerce.js';
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (id TEXT PRIMARY KEY,title TEXT,slug TEXT,category TEXT,race_date TEXT,track TEXT,description TEXT,price_cents INTEGER,pdf_key TEXT,image_url TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
for (const file of ['001_stripe_orders.sql','002_email_delivery.sql','003_live_readiness.sql','004_automatic_bundles.sql','005_bundle_only_assets.sql','006_seven_day_access.sql']) db.exec(readFileSync('./migrations/'+file,'utf8'));
const item='ceb80f18-4e0d-4363-8323-0cdbe12d51de';
// A live-checkout fixture must be within the current racing edition window.
const editionDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
db.prepare('INSERT INTO products (id,title,slug,category,race_date,track,description,price_cents,pdf_key,status) VALUES (?,?,?,?,?,?,?,?,?,?)')
 .run(item,'Live Card','test','Race Cards',editionDate,'Keeneland','Paid item',100,'cards/'+item+'/test.pdf','published');
const wrap={prepare(sql){let args=[];const x={bind(...a){args=a;return x;},first(){return db.prepare(sql).get(...args);},all(){return {results:db.prepare(sql).all(...args)};},run(){const r=db.prepare(sql).run(...args);return {meta:{changes:r.changes}};}};return x;},async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const x=stmts.map(s=>s.run());db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}};
// Current checkout is tab-only. Supply a genuine schema-valid synthetic Race Card
// to the real reader; keep separately issued legacy PDF entitlements for quota tests.
const projection={schema_version:1,race_date:editionDate,track_name:'Keeneland',projection_status:'prescratch',model_receipts:{tri_sha256:'a'.repeat(64),f4_sha256:'b'.repeat(64)},races:[{race_number:1,entries:[1,2,3,4].map(n=>({program_number:String(n),horse_name:'Synthetic runner '+n,win_probability:25,win_probability_exact:25,morning_line:'3-1',fair_odds:'3-1',f4_probabilities:{exact_p1:.25,exact_p2:.25,exact_p3:.25,exact_p4:.25,exact_p5:0,p6_plus:0,top2:.5,top3:.75,top4:1}}))}]};
const env={STORE_DB:wrap,CARDS_BUCKET:{async list(){return {objects:[],truncated:false};},async get(key){if(key==='projections/'+item+'.json')return {text:async()=>JSON.stringify(projection),customMetadata:{customer_publish_approved:'true'}};if(key==='cards/'+item+'/test.pdf')return {body:new TextEncoder().encode('%PDF- live simulator')};return null;}},STRIPE_SECRET_KEY:'sk_test_fake',STRIPE_WEBHOOK_SECRET:'whsec_test_fake_0123456789abc',STRIPE_LIVE_SECRET_KEY:'rk_live_fake',STRIPE_LIVE_WEBHOOK_SECRET:'whsec_live_fake_0123456789abc',RR_DELIVERY_SIGNING_KEY:'0123456789abcdef0123456789abcdef0123456789abcdef',RESEND_API_KEY:'re_fake',ADMIN_EMAIL:'admin@example.test',RR_PAYMENT_MODE:'live',RR_LIVE_ACTIVATION:'CONFIRM_LIVE_SALES'};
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
 return origFetch(url,options);
};
const run=(req)=>handleCommerce(req,env,new URL(req.url),ctx);
const root='https://railandryeracing.com';
const post=(path,body)=>new Request(root+path,{method:'POST',headers:{Origin:root,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(body)});
const jobs=[];const ctx={waitUntil(p){jobs.push(p)}};
async function flush(){await Promise.all(jobs.splice(0));}
async function sig(payload,mode='live'){
 const t=Math.floor(Date.now()/1000);const secret=mode==='live'?env.STRIPE_LIVE_WEBHOOK_SECRET:env.STRIPE_WEBHOOK_SECRET;
 const k=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const v=Buffer.from(await webcrypto.subtle.sign('HMAC',k,new TextEncoder().encode(t+'.'+payload))).toString('hex');return `t=${t},v1=${v}`;
}
async function event(evt,mode='live'){const body=JSON.stringify(evt);return new Request(root+'/api/stripe/'+(mode==='live'?'live-webhook':'webhook'),{method:'POST',headers:{'Stripe-Signature':await sig(body,mode)},body});}
const launch=await run(post('/api/checkout',{product_id:item}));assert.equal(launch.status,200);assert.equal((await launch.json()).url,'https://checkout.stripe.com/c/pay/live');assert.equal(stripeCalls,1);
const pending=db.prepare('SELECT * FROM orders').get();assert.equal(pending.stripe_session_id,sid1);
assert.equal(pending.access_days,7,'All new purchases get seven-day access');
assert.equal(pending.pdf_key,'__rr_tab_access__','New checkout is tab access only');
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
assert.equal((await run(post('/api/delivery/download',{code:recoverCode}))).status,410,'New tab purchase must never expose a PDF');
// Backward compatibility: V4.1 emailed tokens were signed with the old test
// webhook secret. They must remain valid for their original 24-hour lifespan.
const oldJob=db.prepare('SELECT id,order_id FROM email_jobs WHERE purpose=?').get('purchase');
const hmac=async(secret,message)=>{const k=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Buffer.from(await webcrypto.subtle.sign('HMAC',k,new TextEncoder().encode(message))).toString('hex');};
const legacyCode=oldJob.id+'.'+await hmac(env.STRIPE_WEBHOOK_SECRET,`rr-delivery-v3|${oldJob.id}|${oldJob.order_id}`);
assert.equal(await verifyStoreAccessCode(legacyCode,env),pending.id,'Existing 24h access signatures survive V5 signing-key change');
assert.equal((await run(post('/api/recovery/request',{email:'buyer@example.org'}))).status,200);await flush();assert.equal(mails.length,2);
const refund={id:'evt_live_2222222222',livemode:true,type:'charge.refunded',data:{object:{payment_intent:'pi_live_123',refunded:true}}};
assert.equal((await run(await event(refund))).status,200);await flush();
assert.equal(await verifyStoreAccessCode(recoverCode,env),null,'Refund revokes tab access');
assert.equal(await verifyStoreAccessCode(legacyCode,env),null,'Refund blocks legacy signatures too');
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
// Independently test quota and URL expiry using a paid synthetic order that
// has passed the same DB entitlement checks as a webhook-paid purchase.
const thirdOrder='d68fa657-ab00-46e7-ac9d-36ad96514a0c',thirdJob='purchase-'+thirdOrder;
db.prepare(`INSERT INTO orders (id,product_id,product_title,pdf_key,amount_cents,stripe_session_id,stripe_payment_intent,buyer_email,status,paid_at)
  VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`).run(thirdOrder,item,'Quota Card','cards/'+item+'/test.pdf',100,'cs_live_'+'C'.repeat(50),'pi_live_quota','buyer@example.org','paid');
db.prepare(`INSERT INTO email_jobs(id,order_id,email,purpose,state,sent_at) VALUES (?,?,?,'purchase','sent',CURRENT_TIMESTAMP)`).run(thirdJob,thirdOrder,'buyer@example.org');
const thirdCode=thirdJob+'.'+await hmac(env.RR_DELIVERY_SIGNING_KEY,`rr-delivery-v3|${thirdJob}|${thirdOrder}`);
const thirdLegacyCode=thirdJob+'.'+await hmac(env.STRIPE_WEBHOOK_SECRET,`rr-delivery-v3|${thirdJob}|${thirdOrder}`);
assert.equal((await run(post('/api/delivery/download',{code:thirdLegacyCode}))).status,200,'Previously issued PDF signatures remain valid');
for(let i=1;i<5;i++)assert.equal((await run(post('/api/delivery/download',{code:thirdCode}))).status,200,'Permitted download '+(i+1));
assert.equal((await run(post('/api/delivery/download',{code:thirdCode}))).status,410,'Sixth download blocked');
// Verify 24-hour email token expiry independently of the quota.
db.prepare('UPDATE orders SET download_count=0 WHERE id=?').run(thirdOrder);
db.prepare("UPDATE email_jobs SET sent_at=datetime('now','-25 hours') WHERE id=?").run(thirdJob);
assert.equal((await run(post('/api/delivery/download',{code:thirdCode}))).status,410,'Expired 24-hour URL blocked');
// Fail-closed: no activation flag means sandbox, regardless of presence of live keys.
env.RR_LIVE_ACTIVATION='NO';const products=await (await run(new Request(root+'/api/products'))).json();assert.equal(products.checkout_mode,'paused');
assert.equal(products.checkout_ready,false,'Disabling activation must not open sandbox checkout');
assert.equal((await run(post('/api/checkout',{product_id:item}))).status,503,'Paused shop never charges');
// Live buyers retain access to recovery even after a store-wide checkout pause.
db.prepare('UPDATE orders SET buyer_email=?,download_count=0 WHERE id=?').run('afterpause@example.org',thirdOrder);
assert.equal((await run(post('/api/recovery/request',{email:'afterpause@example.org'}))).status,200);await flush();
assert.equal(mails.length,3,'Paused live buyer recovery remains operational');
assert.equal(mails[2].to[0],'afterpause@example.org');
// Test-only email recipients remain admin restricted even after going live.
db.prepare(`UPDATE orders SET buyer_email=? WHERE id=?`).run('stranger@example.org',thirdOrder);
assert.equal((await run(post('/api/recovery/request',{email:'stranger@example.org'}))).status,200);await flush();
assert.equal(mails.length,4,'Live customer recovery remains allowed');
// Disputed live payments revoke access even while new checkouts are paused.
db.prepare("UPDATE email_jobs SET sent_at=CURRENT_TIMESTAMP WHERE id=?").run(thirdJob);
assert.equal((await run(post('/api/delivery/download',{code:thirdCode}))).status,200);
const dispute={id:'evt_live_5555555555',livemode:true,type:'charge.dispute.created',data:{object:{payment_intent:'pi_live_quota'}}};
assert.equal((await run(await event(dispute))).status,200);await flush();
assert.equal((await run(post('/api/delivery/download',{code:thirdCode}))).status,410,'Dispute revokes PDF');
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
const freeLaunch=await run(post('/api/checkout',{product_id:item}));assert.equal(freeLaunch.status,200);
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

// Invalid arithmetic cannot authorize a PDF, even when a Checkout event is signed.
const badLaunch=await run(post('/api/checkout',{product_id:item}));assert.equal(badLaunch.status,200);
const badOrder=db.prepare('SELECT id FROM orders WHERE stripe_session_id=?').get(sid5);
const forged={...payment,id:sid5,metadata:{order_id:badOrder.id},
  payment_intent:'pi_live_invalid_discount',amount_total:75,
  total_details:{amount_discount:10,amount_shipping:0,amount_tax:0}};
assert.equal((await run(await event({id:'evt_live_invalid_1',livemode:true,type:'checkout.session.completed',data:{object:forged}}))).status,200);
await flush();
assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(badOrder.id).status,'pending','Inconsistent discount must not grant PDFs');

// Fail-closed: missing production keys means checkout unavailable (not automatic fallback).
env.RR_LIVE_ACTIVATION='CONFIRM_LIVE_SALES';delete env.STRIPE_LIVE_SECRET_KEY;
assert.equal((await run(post('/api/checkout',{product_id:item}))).status,503);
console.log('PASS V5 and promo codes: checkout code field, signed subtotal verification, valid discounted and 100%-comped PDFs, invalid discounts rejected, old order protection, refunds and recovery. No real Stripe/network charges.');
