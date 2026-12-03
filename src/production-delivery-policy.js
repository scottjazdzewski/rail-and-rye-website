// Forward production is delivered as approved finished products, not legacy admin recalculation.
// Historical review remains available without granting forward publishing authority.
export const FINISHED_DELIVERY_START="2026-12-04";
export function requiresFinishedDelivery(date){
 return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=FINISHED_DELIVERY_START;
}
export const LEGACY_FORWARD_HOLD="Use the unified finished-product release for this racing date; legacy publication is disabled.";
