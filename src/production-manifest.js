// Pure validator: no network, storage, billing or publication side effects.
export const PRODUCTS = Object.freeze(['race-cards','pick-tickets','longshot-radar','target-list','pulse','fantasy']);
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
export function validateProductionManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {ready:false,errors:['manifest required']};
  if (m.schemaVersion !== 1) errors.push('unsupported schema');
  if (!date(m.raceDate)) errors.push('invalid race date');
  if (!digest(m.sourceSha256)) errors.push('missing source digest');
  if (!digest(m.raceRevision)) errors.push('missing race revision');
  if (!Number.isSafeInteger(m.expectedRaces) || m.expectedRaces < 1 || m.certifiedRaces !== m.expectedRaces) errors.push('incomplete race coverage');
  if (!Number.isSafeInteger(m.expectedRunners) || m.expectedRunners < 1 || m.certifiedRunners !== m.expectedRunners) errors.push('incomplete runner coverage');
  for (const name of PRODUCTS) {
    const p = m.products?.[name];
    if (!p || p.raceDate !== m.raceDate || p.raceRevision !== m.raceRevision || !digest(p.artifactSha256) || !digest(p.validationReceiptSha256) || !['staged','verified-empty'].includes(p.status)) errors.push(name + ': missing or stale validation');
    else if (p.status === 'verified-empty' && !['longshot-radar','target-list','pulse','pick-tickets'].includes(name)) errors.push(name + ': empty not permitted');
  }
  return {ready:errors.length === 0,errors};
}
