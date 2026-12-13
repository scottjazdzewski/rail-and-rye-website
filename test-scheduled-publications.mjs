import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleCommerce} from './src/commerce.js';
import {ensureReleaseSchedule,validReleaseAt} from './src/publication-schedule.js';

const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE products (
 id TEXT PRIMARY KEY,title TEXT,slug TEXT,category TEXT,race_date TEXT,track TEXT,
 description TEXT,price_cents INTEGER,pdf_key TEXT,image_url TEXT,status TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);
for(const name of ['001_stripe_orders.sql','002_email_delivery.sql','003_live_readiness.sql','004_automatic_bundles.sql','005_bundle_only_assets.sql','006_seven_day_access.sql'])db.exec(readFileSync('migrations/'+name,'utf8'));
const STORE_DB={prepare(sql){
 let args=[];
 const statement={bind(...values){args=values;return statement;},
  first(){return db.prepare(sql).get(...args);},
  all(){return {results:db.prepare(sql).all(...args)};},
  run(){return db.prepare(sql).run(...args);}};
 return statement;
},async batch(entries){
 db.exec('BEGIN IMMEDIATE');
 try{const out=entries.map(q=>q.run());db.exec('COMMIT');return out;}
 catch(err){db.exec('ROLLBACK');throw err;}
}};
let pdfReads=0;
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const projection=n=>({schema_version:1,race_date:today,track_name:'Synthetic Track '+n,projection_status:'prescratch',model_receipts:{tri_sha256:'a'.repeat(64),f4_sha256:'b'.repeat(64)},races:[{race_number:1,entries:[1,2,3,4].map(n=>({program_number:String(n),horse_name:'Runner '+n,win_probability:25,win_probability_exact:25,morning_line:'3-1',fair_odds:'3-1',f4_probabilities:{exact_p1:.25,exact_p2:.25,exact_p3:.25,exact_p4:.25,exact_p5:0,p6_plus:0,top2:.5,top3:.75,top4:1}}))}]});
const env={STORE_DB,CARDS_BUCKET:{async list(){return {objects:[],truncated:false}},async get(key){if(key.startsWith('cards/')){pdfReads++;throw Error('Tab delivery must never read PDF bytes')};const i=id.findIndex(v=>key==='projections/'+v+'.json');return i>=0&&i<3?{text:async()=>JSON.stringify(projection(i)),customMetadata:{customer_publish_approved:'true'}}:null}},
 STRIPE_LIVE_SECRET_KEY:'rk_live_fake',STRIPE_LIVE_WEBHOOK_SECRET:'whsec_live_fake',RR_PAYMENT_MODE:'live',RR_LIVE_ACTIVATION:'CONFIRM_LIVE_SALES',RESEND_API_KEY:'re_fake',
 RR_DELIVERY_SIGNING_KEY:'123456789abcdef0123456789abcdef0123456789abcdef',ADMIN_EMAIL:'test@example.com'};
const id=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
 '33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const add=db.prepare('INSERT INTO products(id,title,slug,category,race_date,track,price_cents,pdf_key,status) VALUES(?,?,?,?,?,?,?,?,?)');
add.run(id[0],'Scheduled free','scheduled-free','Race Cards',today,'Synthetic Track 0',0,'cards/scheduled-free.pdf','published');
add.run(id[1],'Scheduled paid','scheduled-paid','Race Cards',today,'Synthetic Track 1',999,'cards/scheduled-paid.pdf','published');
add.run(id[2],'Existing free','existing-free','Race Cards',today,'Synthetic Track 2',0,'cards/existing-free.pdf','published');
add.run(id[3],'Bundle with unpublished card','bundle','Race Cards',today,'Synthetic Track 3',1599,'__rr_bundle__','published');
db.prepare('INSERT INTO bundle_items(bundle_id,product_id,position) VALUES(?,?,?)').run(id[3],id[1],0);
db.prepare('INSERT INTO bundle_items(bundle_id,product_id,position) VALUES(?,?,?)').run(id[3],id[2],1);
await ensureReleaseSchedule(env);
await ensureReleaseSchedule(env); // Idempotent on deployed and already-migrated stores.
assert.equal(db.prepare("SELECT count(*) AS total FROM sqlite_master WHERE type='table' AND name='product_release_schedule'").get().total,1);
const future=new Date(Date.now()+24*3600_000).toISOString().slice(0,19).replace('T',' ');
const past=new Date(Date.now()-3600_000).toISOString().slice(0,19).replace('T',' ');
assert.ok(validReleaseAt(future));
assert.ok(validReleaseAt(past));
assert.ok(!validReleaseAt('2026-02-30 12:34:00'));
assert.ok(!validReleaseAt('2026-11-01T05:30:00Z'));
assert.ok(!validReleaseAt('2026-11-01 01:30:00-04:00'));
const save=db.prepare('INSERT INTO product_release_schedule(product_id,release_at) VALUES (?,?)');
save.run(id[0],future);save.run(id[1],future);
const root='https://railandryeracing.com';
const get=async path=>{
 const request=new Request(root+path);
 return handleCommerce(request,env,new URL(request.url),{});
};
const listing=await (await get('/api/products')).json();
assert.ok(listing.products.some(p=>p.id===id[2]),'Existing public products remain visible');
assert.ok(!listing.products.some(p=>[id[0],id[1],id[3]].includes(p.id)),
 'Future free/paid releases and bundles containing those files stay hidden');
assert.equal((await get('/api/free-download/'+id[0])).status,404,
 'A scheduled $0 tab cannot be opened with its direct URL');
assert.equal(pdfReads,0,'No R2 read before release');
const post=new Request(root+'/api/checkout',{method:'POST',headers:{Origin:root,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify({product_id:id[1]})});
assert.equal((await handleCommerce(post,env,new URL(post.url),{})).status,404,
 'Stripe checkout cannot start early for a scheduled paid publication');
assert.equal(db.prepare('SELECT count(*) AS total FROM orders').get().total,0,'No order made for embargoed product');
assert.equal((await handleCommerce(new Request(root+'/api/checkout',{method:'POST',headers:{Origin:root,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify({product_id:id[3]})}),env,new URL(root+'/api/checkout'),{})).status,409,
 'Bundle containing a future-release tab cannot be purchased early');
db.prepare('UPDATE product_release_schedule SET release_at=? WHERE product_id IN (?,?)').run(past,id[0],id[1]);
const released=await (await get('/api/products')).json();
assert.ok(released.products.some(p=>p.id===id[0]),'Scheduled free tab appears after release');
assert.ok(released.products.some(p=>p.id===id[1]),'Scheduled paid tab appears after release');
assert.ok(released.products.some(p=>p.id===id[3]),'Bundle eligibility recovers after component release');
assert.equal((await get('/api/free-download/'+id[0])).status,302,'Scheduled free tab opens after release');
assert.equal(pdfReads,0,'No PDF bytes are read by tab access');
const src=readFileSync('./src/index.js','utf8');
assert.ok(src.includes('await ensureReleaseSchedule(env)'),'Admin and covers initialize schedule gating');
assert.ok(src.includes('INSERT INTO product_release_schedule')&&src.includes('env.STORE_DB.batch(ops)'),
 'Schedule and publish status are written transactionally');
console.log('PASS scheduled publications: UTC validation, automatic release, public catalog/checkout/free-download embargo, bundle leak prevention, admin atomic gate, schema auto-setup.');
