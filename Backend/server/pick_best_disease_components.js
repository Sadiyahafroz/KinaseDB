// pick_best_disease_components.js
// Run with: mongosh "mongodb://localhost:27017/ipdb" pick_best_disease_components.js

const src = db.getCollection("kps_per_kinase_disease"); // per-disease KPS (imported)
const usable = db.getCollection("usabledatas");

print("Starting: copy best-disease components -> usabledatas");

// Aggregate: for each uniprot_id take the row with highest overall
const agg = [
  { $match: { uniprot_id: { $exists: true, $ne: "" }, overall: { $exists: true } } },
  { $sort: { uniprot_id: 1, overall: -1 } },
  { $group: { _id: "$uniprot_id", top: { $first: "$$ROOT" }, count: { $sum: 1 } } }
];

const cursor = src.aggregate(agg, { allowDiskUse: true });

let processed = 0;
let updated = 0;
while (cursor.hasNext()) {
  const rec = cursor.next();
  const uni = String(rec._id).trim().toUpperCase();
  const top = rec.top || {};
  const n_contrib = rec.count || 0;

  // ensure components is an object (if string, try parse)
  let components = top.components || null;
  if (!components && typeof top.components === "string") {
    try { components = JSON.parse(top.components); } catch (e) { components = null; }
  }

  // prepare update
  const updateObj = {
    "kps.overall": (top.overall !== undefined) ? top.overall : null,
    "kps.best_disease": top.disease_id || top.disease || null,
    "kps.n_diseases_contributing": n_contrib,
    "kps.components": components || null
  };

  const res = usable.updateOne(
    { $or: [ { uniprot_id: uni }, { uniprot: uni } ] },
    { $set: updateObj }
  );

  processed++;
  if (res.matchedCount > 0) updated++;
}

print("Done. processed:", processed, "updated usabledata:", updated);

