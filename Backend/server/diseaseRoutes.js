// /storage4tb-1/Madhav/Backend/server/diseaseRoutes.js
import express from "express";
import {
  getDiseases,
  getDiseaseById,
  getKinasesForDisease,
  getDiseasesForKinase,
  getDrugsForDiseaseKinase,
} from "../disease/diseaseData.js";

const router = express.Router();

/**
 * GET /api/diseases_v2?q=lymphoma&onlyDiseases=true
 * Returns ONLY diseases that have ≥1 kinase association.
 * Optional ?q=... filters by name substring.
 * Optional ?onlyDiseases=true filters to disease_metadata.csv rows where is_disease_final is true.
 */
router.get("/diseases_v2", (req, res) => {
  try {
    const q = (req.query.q || "").toLowerCase().trim();
    const onlyDiseases =
      String(req.query.onlyDiseases || "false").toLowerCase() === "true";
    let diseases = getDiseases({ onlyFinal: onlyDiseases });

    if (q) {
      diseases = diseases.filter((d) =>
        (d.disease_name || "").toLowerCase().includes(q),
      );
    }

    res.json(diseases);
  } catch (err) {
    console.error("GET /api/diseases_v2 error:", err);
    res.status(500).json({ error: "Server error", details: err.message });
  }
});

/**
 * GET /api/disease/:id
 * Returns disease metadata row.
 */
router.get("/disease/:id", (req, res) => {
  try {
    const id = req.params.id;
    const d = getDiseaseById(id);
    if (!d) return res.status(404).json({ error: "Disease not found" });
    res.json(d);
  } catch (err) {
    console.error("GET /api/disease/:id error:", err);
    res.status(500).json({ error: "Server error", details: err.message });
  }
});

/**
 * Core function: get kinase rows for a disease_id.
 */
function sendKinasesForDisease(req, res) {
  try {
    const id = req.params.id;
    const rows = getKinasesForDisease(id);
    res.json(rows);
  } catch (err) {
    console.error("GET kinases for disease error:", err);
    res.status(500).json({ error: "Server error", details: err.message });
  }
}

/**
 * NEW endpoint name (v2).
 */
router.get("/disease/:id/kinases_v2", sendKinasesForDisease);

/**
 * OLD endpoint name, kept for compatibility with existing React code.
 */
router.get("/disease/:id/kinases", sendKinasesForDisease);

/**
 * NEW: diseases for a given UniProt, for kinase-centric page
 * GET /api/kinase/:uniprotId/diseases
 */
router.get("/kinase/:uniprotId/diseases", (req, res) => {
  try {
    const uniprotId = req.params.uniprotId;
    const rows = getDiseasesForKinase(uniprotId) || [];
    res.json(rows);
  } catch (err) {
    console.error("GET /api/kinase/:uniprotId/diseases error:", err);
    res.status(500).json({ error: "Server error", details: err.message });
  }
});

/**
 * NEW: detailed drug info for one disease–kinase pair
 * GET /api/disease/:id/kinase/:uniprotId/drugs
 */
router.get("/disease/:id/kinase/:uniprotId/drugs", (req, res) => {
  try {
    const diseaseId = req.params.id;
    const uniprotId = req.params.uniprotId;
    const rows = getDrugsForDiseaseKinase(diseaseId, uniprotId) || [];
    res.json(rows);
  } catch (err) {
    console.error("GET /api/disease/:id/kinase/:uniprotId/drugs error:", err);
    res.status(500).json({ error: "Server error", details: err.message });
  }
});

export default router;

