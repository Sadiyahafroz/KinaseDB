// Backend/server/update_kinase_annotations.js
// Adds: tissue_specificity, safety, tractability, COSMIC summary, KPS to UsableData

import fs from "fs";
import path from "path";
import csv from "csv-parser";
import mongoose from "mongoose";
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import UsableData from "./usableData.model.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ----- ENV / DB -----

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const MONGO_URI =
  process.env.MONGO_URI || process.env.MONGODB_URI || "mongodb://localhost:27017/ipdb";

// Backend root (.. from /server)
const ROOT = path.join(__dirname, "..");

// KPS JSON path
const KPS_JSON_PATH = path.join(ROOT, "KPS", "kps_mongo_summary.json");

// ----- Helpers -----

function loadCsv(filePath, { separator = ",", comment } = {}) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv({ separator, comment }))
      .on("data", (row) => rows.push(row))
      .on("end", () => resolve(rows))
      .on("error", (err) => reject(err));
  });
}

function toFloat(v) {
  if (v === undefined || v === null || v === "") return null;
  const x = parseFloat(v);
  return Number.isNaN(x) ? null : x;
}

function toBool(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(s)) return true;
  if (["false", "0", "no", "n"].includes(s)) return false;
  return null;
}

// Update helper: try uniprot_id, then uniprot
async function updateByUniprot(uniprot, update) {
  if (!uniprot) return { matched: 0 };
  const u = String(uniprot).trim();
  if (!u) return { matched: 0 };

  let res = await UsableData.updateOne({ uniprot_id: u }, { $set: update });
  if (!res.matchedCount) {
    res = await UsableData.updateOne({ uniprot: u }, { $set: update });
  }
  return { matched: res.matchedCount || 0 };
}

// =====================================
// 1) Tissue specificity (tau / gini)
// =====================================
//
// File: Backend/tissue_specificity/tissue_specificity_metrics.tsv
// Columns:
//   uniprot  tau  gini  entropy_norm  top_tissues_by_expr  n_tissues_measured

async function applyTissueSpecificity() {
  const file = path.join(
    ROOT,
    "tissue_specificity",
    "tissue_specificity_metrics.tsv"
  );
  if (!fs.existsSync(file)) {
    console.warn(
      "  No tissue_specificity_metrics.tsv found, skipping tissue_specificity"
    );
    return;
  }

  console.log("📥 Loading tissue specificity from", file);
  const rows = await loadCsv(file, { separator: "\t" });
  console.log(`   → ${rows.length} rows`);

  let updated = 0;
  for (const r of rows) {
    const uniprot = r.uniprot || r.uniprot_id || r.Uniprot;
    if (!uniprot) continue;

    const ts = {
      tau: toFloat(r.tau),
      gini: toFloat(r.gini),
      entropy_norm: toFloat(r.entropy_norm),
      top_tissues_by_expr: r.top_tissues_by_expr || null,
      n_tissues_measured: toFloat(r.n_tissues_measured),
    };

    const { matched } = await updateByUniprot(uniprot, {
      tissue_specificity: ts,
    });
    if (matched > 0) updated += 1;
  }

  console.log(`✅ Tissue specificity: updated ${updated} docs`);
}

// =====================================
// 2) Safety: LOEUF + DepMap CRISPR
// =====================================
//
// File: Backend/annotations/loeuf.tsv
// File: Backend/annotations/depmap_crispr.tsv

async function loadLoeufMap() {
  const file = path.join(ROOT, "annotations", "loeuf.tsv");
  const map = new Map();

  if (!fs.existsSync(file)) {
    console.warn("  No loeuf.tsv found, safety will only use DepMap");
    return map;
  }

  console.log("📥 Loading LOEUF from", file);
  const rows = await loadCsv(file, { separator: "\t" });
  for (const r of rows) {
    const u = (r.kinase_id || r.uniprot_id || "").trim();
    if (!u) continue;
    const loeuf = toFloat(r.loeuf);
    map.set(u, { loeuf });
  }
  console.log(`   → LOEUF for ${map.size} kinases`);
  return map;
}

async function loadDepmapMap() {
  const file = path.join(ROOT, "annotations", "depmap_crispr.tsv");
  const map = new Map();

  if (!fs.existsSync(file)) {
    console.warn("  No depmap_crispr.tsv found, safety will only use LOEUF");
    return map;
  }

  console.log("📥 Loading DepMap from", file);
  const rows = await loadCsv(file, { separator: "\t" });
  for (const r of rows) {
    const u = (r.kinase_id || r.uniprot_id || "").trim();
    if (!u) continue;
    const depmap_mean = toFloat(r.depmap_score); // your column name
    map.set(u, { depmap_mean });
  }
  console.log(`   → DepMap for ${map.size} kinases`);
  return map;
}

// Simple safety label rules using loeuf + depmap_mean
function deriveSafetyLabel(loeuf, depmap_mean) {
  if (loeuf == null && depmap_mean == null) return "unknown";

  const loeufEssential = loeuf != null && loeuf <= 0.35;
  const loeufModerate = loeuf != null && loeuf > 0.35 && loeuf <= 0.75;

  const depEssential = depmap_mean != null && depmap_mean <= -0.5;
  const depModerate =
    depmap_mean != null && depmap_mean > -0.5 && depmap_mean <= -0.2;

  if (loeufEssential && depEssential) return "core_essential";
  if (depEssential || loeufEssential) return "likely_essential";
  if (loeufModerate || depModerate) return "context_dependent";
  return "tolerant_safeish";
}

async function applySafety() {
  const loeufMap = await loadLoeufMap();
  const depMap = await loadDepmapMap();

  const allKeys = new Set([...loeufMap.keys(), ...depMap.keys()]);
  console.log(`📊 Building safety block for ${allKeys.size} kinases`);

  let updated = 0;
  for (const u of allKeys) {
    const l = loeufMap.get(u) || {};
    const d = depMap.get(u) || {};

    const loeuf = l.loeuf ?? null;
    const depmap_mean = d.depmap_mean ?? null;

    const safety_label = deriveSafetyLabel(loeuf, depmap_mean);

    const safety = {
      loeuf,
      depmap_mean,
      depmap_median: null,
      depmap_pct_cells_dependent: null,
      n_depmap_samples: null,
      safety_label,
    };

    const { matched } = await updateByUniprot(u, { safety });
    if (matched > 0) updated += 1;
  }

  console.log(`✅ Safety: updated ${updated} docs`);
}

// =====================================
// 3) Tractability: drugs + ChEMBL + fpocket
// =====================================
//
// File: Backend/annotations/drug_summary_per_kinase.csv
// File: Backend/annotations/tractability.tsv
// File: Backend/annotations/fpocket_summary.csv

async function loadDrugSummaryMap() {
  const file = path.join(ROOT, "annotations", "drug_summary_per_kinase.csv");
  const map = new Map();

  if (!fs.existsSync(file)) {
    console.warn(
      "  No drug_summary_per_kinase.csv found, tractability will miss drug counts"
    );
    return map;
  }

  console.log("📥 Loading drug summary from", file);
  const rows = await loadCsv(file, { separator: "," });
  for (const r of rows) {
    const u = (r.uniprot_id || "").trim();
    if (!u) continue;
    map.set(u, {
      n_drugs: toFloat(r.n_drugs),
      n_approved: toFloat(r.n_approved),
      n_withdrawn: toFloat(r.n_withdrawn),
      any_blackbox: toBool(r.any_blackbox),
      max_phase: r.max_phase || null,
      has_approved_drug: toBool(r.has_approved_drug),
      max_phase_label: r.max_phase_label || null,
    });
  }
  console.log(`   → drug summary for ${map.size} kinases`);
  return map;
}

async function loadChemblTractabilityMap() {
  let file = path.join(ROOT, "annotations", "tractability.tsv");

  if (!fs.existsSync(file)) {
    console.warn(
      "  No annotations/tractability.tsv found, skipping ChEMBL tractability"
    );
    return new Map();
  }

  console.log("📥 Loading ChEMBL tractability from", file);
  const rows = await loadCsv(file, { separator: "\t" });
  const map = new Map();
  for (const r of rows) {
    const u = (r.kinase_id || r.uniprot_id || "").trim();
    if (!u) continue;
    map.set(u, {
      tractability_class: r.tractability_class || null,
      modality: r.modality || null,
      chembl_potency_score: toFloat(r.chembl_potency_score),
      chembl_evidence_score: toFloat(r.chembl_evidence_score),
      chembl_tractability_score: toFloat(r.chembl_tractability_score),
      DTS: toFloat(r.DTS), // main combined score
    });
  }
  console.log(`   → ChEMBL tractability for ${map.size} kinases`);
  return map;
}

async function loadFpocketMap() {
  const file = path.join(ROOT, "annotations", "fpocket_summary.csv");
  const map = new Map();

  if (!fs.existsSync(file)) {
    console.warn("  No fpocket_summary.csv found, skipping fpocket info");
    return map;
  }

  console.log("📥 Loading fpocket summary from", file);
  const rows = await loadCsv(file, { separator: "," });

  for (const r of rows) {
    const u =
      (r.uniprot || r.uniprot_id || r.pdb_id || "").trim(); // you said pdb_id holds UniProt-like IDs
    if (!u) continue;

    const score = toFloat(r.score);
    const druggability = toFloat(r.druggability_score);

    const existing = map.get(u);
    const bestSoFar = existing?.best_pocket_score ?? -Infinity;

    if (existing == null || (score != null && score > bestSoFar)) {
      map.set(u, {
        best_pocket_score: score,
        best_pocket_druggability: druggability,
      });
    }
  }

  console.log(`   → fpocket summary for ${map.size} kinases`);
  return map;
}

async function applyTractability() {
  const drugMap = await loadDrugSummaryMap();
  const chemblMap = await loadChemblTractabilityMap();
  const fpMap = await loadFpocketMap();

  const allKeys = new Set([
    ...drugMap.keys(),
    ...chemblMap.keys(),
    ...fpMap.keys(),
  ]);

  console.log(`📊 Building tractability block for ${allKeys.size} kinases`);

  let updated = 0;
  for (const u of allKeys) {
    const d = drugMap.get(u) || {};
    const c = chemblMap.get(u) || {};
    const f = fpMap.get(u) || {};

    const tractability = {
      // drug summary
      n_drugs: d.n_drugs ?? null,
      n_approved: d.n_approved ?? null,
      n_withdrawn: d.n_withdrawn ?? null,
      any_blackbox: d.any_blackbox ?? null,
      max_phase: d.max_phase ?? null,
      max_phase_label: d.max_phase_label ?? null,
      has_approved_drug: d.has_approved_drug ?? null,

      // ChEMBL tractability
      tractability_class: c.tractability_class ?? null,
      modality: c.modality ?? null,
      chembl_potency_score: c.chembl_potency_score ?? null,
      chembl_evidence_score: c.chembl_evidence_score ?? null,
      chembl_tractability_score: c.chembl_tractability_score ?? null,
      DTS: c.DTS ?? null, // main numeric tractability score

      // fpocket
      best_pocket_score: f.best_pocket_score ?? null,
      best_pocket_druggability: f.best_pocket_druggability ?? null,
    };

    const { matched } = await updateByUniprot(u, { tractability });
    if (matched > 0) updated += 1;
  }

  console.log(`✅ Tractability: updated ${updated} docs`);
}

// =====================================
// 4) COSMIC mutation summary
// =====================================
//
// File: Backend/cosmic/mutation_summary_per_kinase.tsv

async function applyCosmicSummary() {
  const file = path.join(ROOT, "cosmic", "mutation_summary_per_kinase.tsv");
  if (!fs.existsSync(file)) {
    console.warn(
      "  No cosmic/mutation_summary_per_kinase.tsv found, skipping COSMIC summary"
    );
    return;
  }

  console.log("📥 Loading COSMIC summary from", file);
  const rows = await loadCsv(file, { separator: "\t" });
  console.log(`   → ${rows.length} rows`);

  let updated = 0;
  for (const r of rows) {
    const u = (r.uniprot || r.uniprot_id || "").trim();
    if (!u) continue;

    const cosmic_summary = {
      total_mutation_count: toFloat(r.total_mutation_count),
      n_mutated_residues: toFloat(r.n_mutated_residues),
      max_residue_mutation_count: toFloat(r.max_residue_mutation_count),
      max_residue_index: toFloat(r.max_residue_index),
      max_hotspot_score: toFloat(r.max_hotspot_score),
      top_mutated_residues: r.top_mutated_residues || null,
    };

    const { matched } = await updateByUniprot(u, { cosmic_summary });
    if (matched > 0) updated += 1;
  }

  console.log(`✅ COSMIC summary: updated ${updated} docs`);
}

// =====================================
// 5) KPS (Kinase Prioritization Score) from JSON
// =====================================
//
// File: Backend/KPS/kps_mongo_like_mongo.json
// Structure: array of docs like
//   { kinase_id, gene_symbol, uniprot_id, kps: { ... global_components, per_disease ... } }

async function applyKpsFromJson() {
  if (!fs.existsSync(KPS_JSON_PATH)) {
    console.warn(
      "  No kps_mongo_like_mongo.json found in KPS/, skipping KPS integration"
    );
    return;
  }

  console.log("📥 Loading KPS JSON from", KPS_JSON_PATH);
  let raw;
  try {
    raw = await fs.promises.readFile(KPS_JSON_PATH, "utf8");
  } catch (err) {
    console.error("❌ Failed to read KPS JSON:", err);
    return;
  }

  let docs;
  try {
    docs = JSON.parse(raw);
  } catch (err) {
    console.error("❌ Failed to parse KPS JSON:", err);
    return;
  }

  if (!Array.isArray(docs)) {
    console.error("❌ Expected KPS JSON to be an array of docs");
    return;
  }

  console.log(`   → ${docs.length} KPS docs`);

  let updated = 0;
  let missingUni = 0;

  for (const doc of docs) {
    const uni =
      (doc.uniprot_id || doc.uniprot || doc.kinase_id || "").trim();
    if (!uni) {
      missingUni += 1;
      continue;
    }

    const kps = doc.kps || null;
    if (!kps || typeof kps !== "object") continue;

    // Add per-kinase summary: best disease + max score (if not already present)
    if (!("overall_max" in kps) && kps.per_disease) {
      let bestDisease = null;
      let bestScore = null;

      for (const [diseaseId, entry] of Object.entries(kps.per_disease)) {
        const val =
          entry && typeof entry.overall === "number"
            ? entry.overall
            : null;
        if (val == null || Number.isNaN(val)) continue;
        if (bestScore == null || val > bestScore) {
          bestScore = val;
          bestDisease = diseaseId;
        }
      }

      kps.overall_max = bestScore; // per-kinase “best KPS”
      kps.best_disease = bestDisease;
    }

    const { matched } = await updateByUniprot(uni, { kps });
    if (matched > 0) updated += 1;
  }

  console.log(
    `✅ KPS: updated ${updated} docs from JSON (missing UniProt for ${missingUni})`
  );
}

// =====================================
// Main
// =====================================

async function main() {
  console.log("🔗 Connecting to Mongo:", MONGO_URI);
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 30000 });
  console.log("✅ Connected");

  // 👉 Add this:
  const count = await UsableData.countDocuments();
  console.log("📦 UsableData documents visible to this script:", count);

  try {
    await applyTissueSpecificity();
    await applySafety();
    await applyTractability();
    await applyCosmicSummary();
    await applyKpsFromJson();
  } catch (err) {
    console.error("❌ Error during update:", err);
  } finally {
    await mongoose.disconnect();
    console.log("🔌 Disconnected");
  }
}
main().catch((err) => {
  console.error("❌ Unhandled error in main():", err);
  process.exit(1);
});
