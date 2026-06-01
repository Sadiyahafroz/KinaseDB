import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import UsableData from "./usableData.model.js";  // IMPORTANT

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FILE_PATH = path.join(
  __dirname,
  "../KPS/kps_mongo_summary_with_components_with_family_and_subfamily.jsonl"
);

router.get("/", async (req, res) => {
  try {
    if (!fs.existsSync(FILE_PATH)) {
      return res.status(500).json({ error: "Global KPS file not found" });
    }

    // Load JSONL rows
    const raw = fs
      .readFileSync(FILE_PATH, "utf8")
      .trim()
      .split("\n")
      .map(l => JSON.parse(l));

    // ENRICH with MongoDB data
    const enriched = await Promise.all(
      raw.map(async (item) => {
        const doc = await UsableData.findOne(
          { uniprot_id: item.uniprot_id },
          { _id: 0 }
        );

        return {
          ...item,
          // Extract ONLY the fields we want to show in frontend
          meta: {
            gene_name: doc?.["gene names (primary)"] ?? null,
            protein_name: doc?.["protein names"] ?? null,
            group: doc?.group ?? null,
            pdb: doc?.pdb ?? null
          }
        };
      })
    );

    res.json(enriched);
  } catch (err) {
    console.error("Global KPS error:", err);
    res.status(500).json({ error: err.message });
  }
});

export default router;

