import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=path=>readFileSync(path,'utf8');
const catalog=read('public/store/index.html');
const detail=read('public/assets/publication-detail-v1.js');
const race=read('public/assets/race-cards-page-v1.js');
const admin=read('public/admin/index.html');
// Verify actual current hub functions, not the retired PDF catalog filter.
assert.match(catalog,/rr-commerce-hub\.js\?v=\d+/);
const hub=read('public/assets/rr-commerce-hub.js');
const start=hub.indexOf('const bundleItems='),end=hub.indexOf('function render(){',start);
assert.ok(start>=0&&end>start);
const date='2026-12-13',other='2026-12-14';
const cats=['Race Cards','Pick Tickets','Longshot Radar','Target List'];
const items=cats.map((category,i)=>({id:'item-'+i,category,race_date:date,kind:'single',price_cents:100}));
const trackBundle={id:'track-bundle',kind:'bundle',included_products:[items[0],{...items[0],id:'extra-card'}],price_cents:200};
const mixed={id:'full',kind:'bundle',included_products:[...trackBundle.included_products,...items.slice(1)],price_cents:600};
const wrongDate={id:'wrong-date',kind:'bundle',included_products:[items[0],{...items[0],id:'next',race_date:other}],price_cents:100};
const incomplete={id:'incomplete',kind:'bundle',included_products:items,price_cents:400};
const products=[...items,trackBundle,mixed,wrongDate,incomplete];
const result=vm.runInNewContext(hub.slice(start,end)+'\nJSON.stringify({cards:choices("Race Cards",date).map(p=>p.id),picks:choices("Pick Tickets",date).map(p=>p.id),all:fullBundle(mixed,date),incomplete:fullBundle(incomplete,date),wrongDay:fullBundle(mixed,other),radarCovered:covered(mixed,"Longshot Radar",date)})',{products,cats,date,other,trackBundle,mixed,incomplete,wrongDate});
assert.deepEqual(JSON.parse(result),{cards:['track-bundle','item-0'],picks:['item-1'],all:true,incomplete:false,wrongDay:false,radarCovered:true});
for(const category of cats)assert.ok(catalog.includes('data-product-category="'+category+'"'));
assert.ok(detail.includes('p.categories.includes(category)'),'Three publication categories use all placements');
assert.ok(race.includes("p.categories.includes('Race Cards')"),'Race Cards considers bundle placement');
assert.ok(admin.includes('Appears in:'),'Admin shows each collection containing the bundle');
assert.ok(admin.includes('id="bundleReleaseAt"')&&admin.includes('id="bundleSchedule"')&&admin.includes('id="bundleCancelSchedule"'),
 'Publisher offers schedule and cancel actions for bundles');
assert.ok(admin.includes('window.rrReleaseUTC=releaseUTC')&&admin.includes('window.rrLocalRelease=localRelease'),
 'Bundle schedule uses the existing Eastern Time daylight-saving conversion');
assert.ok(admin.includes("pendingBundle(b)?'SCHEDULED'"),'Scheduled bundles are marked in admin inventory');
for(const fragment of admin.split('<script>').slice(1)){
 const code=fragment.split('</script>')[0];
 if(code)new Function(code);
}
for(const category of ['longshot-radar','target-list']){
 assert.match(read('public/publications/'+category+'/index.html'),/rr-commerce-hub\.js\?v=\d+/);
}
assert.match(read('public/race-cards/index.html'),/rr-commerce-hub\.js\?v=\d+/);
assert.match(read('public/publications/stable-notes/index.html'),/publication-detail-v1\.js\?v=\d+/);
console.log('PASS category placement: four publication pages, store filter, bundle admin, cache refresh.');
