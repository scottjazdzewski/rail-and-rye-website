import fs from "node:fs";
import {validateStagedPickBatch} from "../src/pick-tickets-staging.js";
import {publicPick} from "../src/product-tab-content.js";
import {assertTicketFloor} from "../src/pick-ticket-hard-floor.js";
const x=JSON.parse(fs.readFileSync(0,"utf8"));
if(x.mode==="stage"){
 const cards=validateStagedPickBatch(x.batch);
 console.log(JSON.stringify({tracks:cards.length,sequences:cards.reduce((n,c)=>n+c.sequences.length,0)}));
}else if(x.mode==="reference"){
 const c=publicPick(x.card);
 if(!c||c.sequences.length!==x.card.sequences.length)throw Error("Missing verified reference ticket");
 for(const s of c.sequences)assertTicketFloor(s);
 console.log(JSON.stringify({stored:x.card.sequences.length,displayable:c.sequences.length,rebuilt:c.reference_rebuilt_count??0}));
}else throw Error("Unknown production verification mode");
