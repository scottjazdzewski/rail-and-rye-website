// Source-only staged sequence templates -> locked card-wide construction.
import fs from 'node:fs';
import {constructProductionCard} from '../src/pick-tickets-v34.js';
import {validateStagedPickBatch} from '../src/pick-tickets-staging.js';
const batch=JSON.parse(fs.readFileSync(0,'utf8'));
for(const row of batch.tracks){if(row.market_assistance)throw Error('Private additions need separate owner-approved validation');row.card.sequences=constructProductionCard(row.card.sequences,{date:batch.date}).map(x=>x.sequence);}
validateStagedPickBatch(batch);
process.stdout.write(JSON.stringify(batch));
