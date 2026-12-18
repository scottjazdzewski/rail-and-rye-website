// Owner-approved display/selection fallback, NOT a frozen PCI rating.
export const OWNER_LOW_CONFIDENCE_FALLBACK='OWNER_LOW_CONFIDENCE_FALLBACK_V1';
const fields={
 'Delta Downs':['7a9f4d66dd958f8748ebbac7d45166199fed7cc886e43756cdf4d8880408e755','4d046e46f99960e17090e73eb5271aba732f0330d6f12be147b71dc0299f6b19'],
 'Gulfstream Park':['5b545b58516ec7fa79d338491b4816ae5b2030997f1961ac0de7df893cc4b3a2','976b9fd71e0326e052013ec8bdd11751ee2e78b1a6eb3fa7dfc398aede19e5ea']
};
export function approvedLowField(card,hash,ratedHash){
 const pin=fields[card.track_name];
 if(card.race_date!=='2026-12-18'||card.projection_status!=='prescratch'||!pin||pin[0]!==hash||(ratedHash!==undefined&&ratedHash!==pin[1]))return null;
 const r=card.races.find(x=>x.race_number===3);
 return r?.entries.length===7?r:null;
}
