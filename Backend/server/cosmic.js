// Backend/server/cosmic.js
//
// Robust streaming COSMIC route for TSV files.
// DROP-IN REPLACEMENT for the existing file — only change is that
// protein_length is now read from the summary TSV and returned in the
// summary object so the frontend can align x-axes across COSMIC and MSP plots.
//
// Place this file at:  Backend/server/cosmic.js
// (same location as before — no changes to index.js or any other file needed)

import fs from "fs";
import path from "path";
import express from "express";
import readline from "readline";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// COSMIC folder is one level above "server" (Backend/cosmic)
const COSMIC_DIR  = path.resolve(path.join(__dirname, "..", "cosmic"));
const SUMMARY_TSV = path.join(COSMIC_DIR, "mutation_summary_per_kinase.tsv");
const RESIDUE_TSV = path.join(COSMIC_DIR, "mutation_residue_level.tsv");

const router = express.Router();

function fileExists(p) {
  try { return fs.existsSync(p); } catch (e) { return false; }
}

// --- Summary lookup ----------------------------------------------------------

async function findSummaryByUniprot(uniprot) {
  if (!fileExists(SUMMARY_TSV)) return null;

  const stream = fs.createReadStream(SUMMARY_TSV, { encoding: "utf8" });
  const rl     = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let headers = null;
  try {
    let firstLine = true;
    for await (const line of rl) {
      if (firstLine) {
        firstLine = false;
        if (line && /uniprot/i.test(line)) {
          headers = line.split(/\t/).map((h) => h.trim());
          continue;
        }
      }
      if (!line) continue;
      if (line.startsWith(uniprot + "\t")) {
        const cols = line.split("\t");

        if (headers && headers.length > 1) {
          const out = {};
          headers.forEach((h, i) => { out[h] = cols[i] === undefined ? null : cols[i]; });

          return {
            uniprot:                    out.uniprot || uniprot,
            GENE_NAME:                  out.GENE_NAME || null,
            total_mutation_count:       out.total_mutation_count       ? Number(out.total_mutation_count)       : 0,
            n_mutated_residues:         out.n_mutated_residues         ? Number(out.n_mutated_residues)         : 0,
            max_resnum:                 out.max_resnum                 ? Number(out.max_resnum)                 : 0,
            max_residue_mutation_count: out.max_residue_mutation_count ? Number(out.max_residue_mutation_count) : 0,
            max_residue_index:          out.max_residue_index          ? Number(out.max_residue_index)          : null,
            // ? NEW: protein_length drives x-axis range in both plots
            protein_length:             out.protein_length             ? Number(out.protein_length)             : null,
          };
        } else {
          // Headerless fallback (old file format without GENE_NAME / protein_length)
          return {
            uniprot:                    cols[0] || uniprot,
            total_mutation_count:       cols[1] ? Number(cols[1]) : 0,
            n_mutated_residues:         cols[2] ? Number(cols[2]) : 0,
            max_residue_mutation_count: cols[3] ? Number(cols[3]) : 0,
            max_residue_index:          cols[4] || null,
            protein_length:             null,   // old files don't have this
          };
        }
      }
    }
  } catch (err) {
    console.warn("Error scanning summary TSV:", err && err.message);
  } finally {
    try { rl.close();      } catch (e) {}
    try { stream.destroy(); } catch (e) {}
  }
  return null;
}

// --- Residues lookup ---------------------------------------------------------

async function findResiduesByUniprot(uniprot) {
  const out = [];
  if (!fileExists(RESIDUE_TSV)) return out;

  const stream = fs.createReadStream(RESIDUE_TSV, { encoding: "utf8" });
  const rl     = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let headers = null;
  try {
    let firstLine = true;
    for await (const line of rl) {
      if (firstLine) {
        firstLine = false;
        if (line && /uniprot/i.test(line) && /resnum/i.test(line)) {
          headers = line.split(/\t/).map((h) => h.trim());
          continue;
        }
      }
      if (!line) continue;
      if (line.startsWith(uniprot + "\t")) {
        const cols = line.split("\t");

        if (headers && headers.length > 1) {
          const obj = {};
          headers.forEach((h, i) => { obj[h] = cols[i] === undefined ? null : cols[i]; });
          out.push({
            uniprot:              obj.uniprot || uniprot,
            resnum:               obj.resnum ? Number(obj.resnum) : null,
            total_mutation_count: obj.total_mutation_count ? Number(obj.total_mutation_count) : 0,
            hotspot_score_within_kinase: obj.hotspot_score_within_kinase
              ? Number(obj.hotspot_score_within_kinase)
              : null,
            aa_change_counts: obj.aa_change_counts || "",
          });
        } else {
          out.push({
            uniprot:              cols[0] || uniprot,
            resnum:               cols[1] ? Number(cols[1]) : null,
            total_mutation_count: cols[2] ? Number(cols[2]) : 0,
            aa_change_counts: cols[6] || "",
          });
        }
      }
    }
  } catch (err) {
    console.warn("Error scanning residue TSV:", err && err.message);
  } finally {
    try { rl.close();      } catch (e) {}
    try { stream.destroy(); } catch (e) {}
  }
  return out;
}

// --- Routes ------------------------------------------------------------------

// Combined: summary + residues in one call (kept for any existing callers)
router.get("/:uniprot", async (req, res) => {
  try {
    const uniprot = String(req.params.uniprot || "").trim();
    if (!uniprot) return res.status(400).json({ ok: false, error: "missing_uniprot" });

    const [summary, residues] = await Promise.all([
      findSummaryByUniprot(uniprot),
      findResiduesByUniprot(uniprot),
    ]);

    return res.json({ ok: true, summary: summary || null, residues: residues || [] });
  } catch (err) {
    console.error("COSMIC route error:", err && err.message);
    return res.status(500).json({ ok: false, error: "server_error", details: err && err.message });
  }
});

// Summary only
router.get("/:uniprot/summary", async (req, res) => {
  try {
    const uniprot = String(req.params.uniprot || "").trim();
    if (!uniprot) return res.status(400).json({ ok: false, error: "missing_uniprot" });
    const summary = await findSummaryByUniprot(uniprot);
    return res.json({ ok: true, summary: summary || null });
  } catch (err) {
    console.error("COSMIC summary error:", err && err.message);
    return res.status(500).json({ ok: false, error: "server_error" });
  }
});

// Residues only
router.get("/:uniprot/residues", async (req, res) => {
  try {
    const uniprot = String(req.params.uniprot || "").trim();
    if (!uniprot) return res.status(400).json({ ok: false, error: "missing_uniprot" });
    const residues = await findResiduesByUniprot(uniprot);
    return res.json({ ok: true, residues: residues || [] });
  } catch (err) {
    console.error("COSMIC residues error:", err && err.message);
    return res.status(500).json({ ok: false, error: "server_error" });
  }
});

console.log(
  "[cosmic.route] COSMIC_DIR ->", COSMIC_DIR,
  "| summaryExists:", fileExists(SUMMARY_TSV),
  "| residueExists:", fileExists(RESIDUE_TSV)
);

export default router;
