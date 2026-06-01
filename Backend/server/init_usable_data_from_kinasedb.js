// init_usable_data_from_kinasedb.js
// One-time script: seed UsableData collection from KinaseDB_final.csv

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
  process.env.MONGO_URI ||
  process.env.MONGODB_URI ||
  "mongodb://localhost:27017/ipdb";

const ROOT = path.join(__dirname, "..");

// ----- helpers -----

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

function cleanString(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

function firstToken(v) {
  const s = cleanString(v);
  if (!s) return null;
  return s.split(/[ ,;]/)[0];
}

// ----- main -----

async function main() {
  console.log("🔗 Connecting to Mongo:", MONGO_URI);
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 30000 });
  console.log("✅ Connected");

  const file = path.join(ROOT, "KinaseDB_final.csv");
  if (!fs.existsSync(file)) {
    console.error("❌ KinaseDB_final.csv not found at", file);
    process.exit(1);
  }

  console.log("📥 Loading KinaseDB_final from", file);
  const rows = await loadCsv(file, { separator: "," });
  console.log(`   → ${rows.length} rows`);

  let upserted = 0;
  let skipped = 0;

  for (const r of rows) {
    const uniprot =
      cleanString(r.uniprot_id) ||
      cleanString(r.uniprot) ||
      cleanString(r.UniProt);

    if (!uniprot) {
      skipped += 1;
      continue;
    }

    const gene_name =
      firstToken(r["gene names (primary)"]) ||
      firstToken(r.gene_name) ||
      firstToken(r.gene);

    const kinase_name =
      cleanString(r["kinase name"]) ||
      cleanString(r.kinase_name);

    const group = cleanString(r.group);
    const description =
      cleanString(r.description) ||
      cleanString(r["protein names"]);

    const baseDoc = {
      uniprot_id: uniprot,
      uniprot,
      gene_name,
      kinase_name,
      group,
      description,
    };

    // new pocket residue columns (if present in CSV)
    const alphafold_best_pocket_residues = cleanString(r.alphafold_best_pocket_residues) ||
      cleanString(r['alphafold_best_pocket_residues']);
    const modeller_best_pocket_residues = cleanString(r.modeller_best_pocket_residues) ||
      cleanString(r['modeller_best_pocket_residues']);
    const uniprot_best_pocket_residues = cleanString(r.uniprot_best_pocket_residues) ||
      cleanString(r['uniprot_best_pocket_residues']);

    const setFields = {};
    if (alphafold_best_pocket_residues) setFields.alphafold_best_pocket_residues = alphafold_best_pocket_residues;
    if (modeller_best_pocket_residues) setFields.modeller_best_pocket_residues = modeller_best_pocket_residues;
    if (uniprot_best_pocket_residues) setFields.uniprot_best_pocket_residues = uniprot_best_pocket_residues;

    const res = await UsableData.updateOne(
      { uniprot_id: uniprot },
      { $setOnInsert: baseDoc, $set: setFields },
      { upsert: true }
    );

    // For newer mongoose, res.upsertedCount; for older, check upsertedId
    if (res.upsertedCount > 0 || res.upsertedId) {
      upserted += 1;
    }
  }

  const total = await UsableData.countDocuments();
  console.log(`✅ Upserted ${upserted} new docs (skipped ${skipped})`);
  console.log(`📦 UsableData total documents now: ${total}`);

  await mongoose.disconnect();
  console.log("🔌 Disconnected");
}

main().catch((err) => {
  console.error("❌ Unhandled error in init_usable_data_from_kinasedb:", err);
  process.exit(1);
});

