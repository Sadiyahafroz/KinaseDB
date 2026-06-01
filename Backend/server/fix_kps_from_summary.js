// fix_kps_from_summary.js
let processed = 0, updated = 0, notFound = 0;
db.kps_summary.find().forEach(s => {
  processed++;
  const uni = s.uniprot_id && s.uniprot_id.trim().toUpperCase();
  const val = s.kps && s.kps.overall_max !== undefined ? s.kps.overall_max : null;
  if(!uni || val === null) return;
  const res = db.usabledatas.updateOne(
    { uniprot_id: uni, $or: [ { "kps.overall": { $exists: false } }, { "kps.overall": null } ] },
    { $set: { "kps.overall": val, "kps.best_disease": s.kps.best_disease } }
  );
  if(res.matchedCount) updated++;
  else notFound++;
});
print(`Done. processed: ${processed}  updated: ${updated}  notFound: ${notFound}`);

