// copy_kps_summary_to_usabledatas.js
// Run with: mongosh "mongodb://localhost:27017/ipdb" copy_kps_summary_to_usabledatas.js

print("Starting bulk copy kps_summary -> usabledatas");

let cursor = db.kps_summary.find({}, {_id:0, uniprot_id:1, kps:1});
let processed = 0, updated = 0, notFound = 0;

while (cursor.hasNext()) {
  let doc = cursor.next();
  processed++;
  let uni = (doc.uniprot_id || "").toString().trim().toUpperCase();
  if (!uni) { continue; }

  let kps = doc.kps || {};
  // prefer numeric overall_max; fallback to other names if present
  let val = null;
  if (kps.overall_max != null) val = kps.overall_max;
  else if (kps.overall != null) val = kps.overall;
  else if (kps.overallMax != null) val = kps.overallMax;

  if (val == null) {
    // nothing numeric to set
    continue;
  }

  // set both best_disease and overall; only update if value differs or missing
  let update = {
    $set: {
      "kps.overall": val,
      "kps.best_disease": (kps.best_disease || kps.bestDisease || null)
    }
  };

  let res = db.usabledatas.updateOne({ uniprot_id: uni }, update);
  if (res.matchedCount === 0) {
    notFound++;
  } else if (res.modifiedCount > 0) {
    updated++;
  }
  if (processed % 200 === 0) {
    print("processed:", processed, "updated:", updated, "notFound:", notFound);
  }
}

print("Done. processed:", processed, "updated:", updated, "notFound:", notFound);

