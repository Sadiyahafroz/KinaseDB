// Frontend/src/KinaseDiseaseSection.jsx
import React, { useEffect, useState, useMemo } from "react";
import "./Kinase_Disease.css";
import { LINKS } from "./utils/externalLinks";

// Base URL for API calls:
// - If VITE_API_HOST is set, use it
// - Otherwise use relative /api so proxy can forward correctly
const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

// --- Helpers for score category + stats ---

function categorizeScore(score) {
  const s = parseFloat(score);
  if (Number.isNaN(s)) return "unknown";
  if (s >= 0.7) return "high";
  if (s >= 0.4) return "medium";
  return "low";
}

function calcLevelCounts(rows) {
  const counts = { high: 0, medium: 0, low: 0, total: 0 };
  (rows || []).forEach((row) => {
    const cat = categorizeScore(row.score);
    if (cat === "high") counts.high += 1;
    else if (cat === "medium") counts.medium += 1;
    else if (cat === "low") counts.low += 1;
    counts.total += 1;
  });
  return counts;
}

function filterByScore(rows, filter) {
  return (rows || []).filter((row) => {
    const cat = categorizeScore(row.score);
    if (cat === "high") return filter.high;
    if (cat === "medium") return filter.medium;
    if (cat === "low") return filter.low;
    // keep unknowns always
    return true;
  });
}

function KinaseDiseaseSection({ uniprotId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // filters for this table
  const [scoreFilter, setScoreFilter] = useState({
    high: true,
    medium: true,
    low: true,
  });

  useEffect(() => {
    if (!uniprotId) return;

    setLoading(true);
    setError(null);

    fetch(`${API_BASE}/kinase/${encodeURIComponent(uniprotId)}/diseases`)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((data) => {
        const arr = Array.isArray(data) ? data : [];

        const mapped = arr.map((r) => {
          // ---- robust score parsing ----
          const scoreRaw =
            r.max_score ??
            r.mean_score ??
            r.sum_score ??
            r.score ??
            r.Score;

          let score = null;
          if (scoreRaw !== undefined && scoreRaw !== null && scoreRaw !== "") {
            const parsed = parseFloat(scoreRaw);
            score = Number.isNaN(parsed) ? null : parsed;
          }

          // ---- robust booleans / ints ----
          const nDrugsRaw = r.n_drugs ?? r.N_drugs ?? r.nDrugs;
          const nApprovedRaw = r.n_approved ?? r.N_approved ?? r.nApproved;
          const hasApprovedRaw =
            r.has_approved_drug ?? r.hasApprovedDrug ?? r.has_approved;

          const n_drugs = parseInt(nDrugsRaw || 0, 10) || 0;
          const n_approved = parseInt(nApprovedRaw || 0, 10) || 0;
          const has_approved_drug =
            String(hasApprovedRaw).toLowerCase().trim() === "true" ||
            hasApprovedRaw === true;

          // ---- drug names display (array / string / single / fallback) ----
          let drugNamesDisplay = "—";

          if (Array.isArray(r.drug_names) && r.drug_names.length > 0) {
            // 1) explicit array from backend
            drugNamesDisplay = r.drug_names.join(", ");
          } else if (
            typeof r.drug_names_str === "string" &&
            r.drug_names_str.trim() !== ""
          ) {
            // 2) ";"- or ","-separated string
            drugNamesDisplay = r.drug_names_str.trim();
          } else if (
            typeof r.drug_name === "string" &&
            r.drug_name.trim() !== ""
          ) {
            // 3) single name field
            drugNamesDisplay = r.drug_name.trim();
          } else if (n_drugs > 0) {
            // 4) only counts known
            drugNamesDisplay = `Unnamed drug evidence (n=${n_drugs})`;
          }

          const assocLevel = r.association_level || "";

          return {
            disease_id: r.disease_id || r.Disease_ID || "",
            disease_name: r.disease_name || r.Disease_Name || "",
            score,
            association_level: assocLevel,
            n_drugs,
            n_approved,
            has_approved_drug,
            drug_names_display: drugNamesDisplay,

            // detailed drug info from backend
            drug_details: Array.isArray(r.drug_details) ? r.drug_details : [],
            drug_names_raw: r.drug_names || r.drug_list || "",

            // expression info with fallback
            expr_log2fc:
              r.expr_log2fc !== undefined && r.expr_log2fc !== null
                ? parseFloat(r.expr_log2fc)
                : r.expr_mean_log2fc !== undefined &&
                  r.expr_mean_log2fc !== null
                ? parseFloat(r.expr_mean_log2fc)
                : null,
            expr_direction: r.expr_direction || r.expr_direction_majority || null,
            expr_n_support:
              r.expr_n_support !== undefined && r.expr_n_support !== null
                ? parseInt(r.expr_n_support, 10) || null
                : r.expr_n_evidence !== undefined &&
                  r.expr_n_evidence !== null
                ? parseInt(r.expr_n_evidence, 10) || null
                : null,
          };
        });

        setRows(mapped);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to fetch kinase→diseases associations:", err);
        setError(err.message || "Failed to load disease associations");
        setRows([]);
        setLoading(false);
      });
  }, [uniprotId]);

  const levelCounts = useMemo(() => calcLevelCounts(rows), [rows]);
  const filteredRows = useMemo(
    () => filterByScore(rows, scoreFilter),
    [rows, scoreFilter]
  );

  // ---------- CSV helpers (kinase-centric) ----------

  const downloadCsvForKinase = (filename, exportRows) => {
    if (!exportRows || exportRows.length === 0) return;

    const headers = [
      "index",
      "disease_name",
      "disease_id",
      "score",
      "expr_log2fc",
      "expr_direction",
      "expr_n_support",
      "association_level",
      "n_drugs",
      "n_approved",
      "has_approved_drug",
      "drug_names_display",
    ];

    const lines = [];
    lines.push(headers.join(","));

    exportRows.forEach((row, idx) => {
      const scoreStr =
        typeof row.score === "number" && !Number.isNaN(row.score)
          ? row.score.toFixed(3)
          : "";

      const out = {
        index: idx + 1,
        disease_name: row.disease_name || "",
        disease_id: row.disease_id || "",
        score: scoreStr,
        expr_log2fc:
          row.expr_log2fc != null ? row.expr_log2fc.toFixed(2) : "",
        expr_direction: row.expr_direction || "",
        expr_n_support: row.expr_n_support ?? "",
        association_level: row.association_level || "",
        n_drugs: row.n_drugs ?? "",
        n_approved: row.n_approved ?? "",
        has_approved_drug: row.has_approved_drug ? "yes" : "no",
        drug_names_display: row.drug_names_display || "",
      };

      const line = headers
        .map((h) => String(out[h] ?? "").replace(/,/g, ";"))
        .join(",");
      lines.push(line);
    });

    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadDrugDetailsCsvForKinase = (filename, exportRows) => {
    const flattened = [];

    (exportRows || []).forEach((row) => {
      if (!Array.isArray(row.drug_details) || row.drug_details.length === 0)
        return;

      row.drug_details.forEach((d) => {
        let statusLabel = "Investigational";
        if (d.hasBeenWithdrawn) statusLabel = "Withdrawn";
        else if (d.isApproved) statusLabel = "Approved";

        flattened.push({
          uniprot: uniprotId || "",
          disease_id: row.disease_id || "",
          disease_name: row.disease_name || "",
          score:
            typeof row.score === "number" && !Number.isNaN(row.score)
              ? row.score.toFixed(3)
              : "",
          association_level: row.association_level || "",
          drug_name: d.name || "",
          status: statusLabel,
          phase: d.phase ?? "",
          isApproved: d.isApproved ? "yes" : "no",
          hasBeenWithdrawn: d.hasBeenWithdrawn ? "yes" : "no",
          blackBoxWarning: d.blackBoxWarning ? "yes" : "no",
          actionType: d.actionType || "",
          mechanismOfAction: d.mechanismOfAction || "",
        });
      });
    });

    if (flattened.length === 0) return;

    const headers = [
      "uniprot",
      "disease_id",
      "disease_name",
      "score",
      "association_level",
      "drug_name",
      "status",
      "phase",
      "isApproved",
      "hasBeenWithdrawn",
      "blackBoxWarning",
      "actionType",
      "mechanismOfAction",
    ];

    const lines = [];
    lines.push(headers.join(","));

    flattened.forEach((r) => {
      const line = headers
        .map((h) => String(r[h] ?? "").replace(/,/g, ";"))
        .join(",");
      lines.push(line);
    });

    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!uniprotId) return null;

  return (
    <div
      style={{
        marginTop: 24,
        background: "white",
        borderRadius: 14,
        boxShadow: "0 2px 8px 0 rgba(35,102,168,0.06)",
        border: "1px solid #e3eaf1",
        padding: 20,
      }}
    >
      <h3
        style={{
          color: "#1565a5",
          fontWeight: 700,
          fontSize: 20,
          marginBottom: 12,
        }}
      >
        Disease and phenotypic associations for this kinase
      </h3>
      <p className="small text-muted" style={{ marginTop: -4, marginBottom: 12 }}>
        Associations are derived from Open Targets and the Experimental Factor Ontology (EFO);
        terms may include diseases, phenotypes, traits and measurement-related endpoints.
      </p>


      {/* Drug pill legend */}
      <div className="kd-drug-legend" style={{ marginBottom: 12 }}>
        <span className="kd-drug-pill kd-drug-approved">Approved</span>
        <span className="kd-legend-text">Marketed / Phase 4</span>

        <span className="kd-drug-pill kd-drug-investigational">
          Investigational
        </span>
        <span className="kd-legend-text">Phase 1–3</span>

        <span className="kd-drug-pill kd-drug-withdrawn">Withdrawn</span>
        <span className="kd-legend-text">Removed from market</span>

        <div className="kd-legend-help">
          Hover pills to view phase, black-box warning, mechanism & action type.
        </div>
      </div>

      {loading && (
        <div style={{ color: "#2366a8", fontWeight: 600 }}>
          Loading disease and phenotypic associations...
        </div>
      )}
      {error && (
        <div style={{ color: "red", fontWeight: 600 }}>{error}</div>
      )}

      {!loading && !error && rows.length === 0 && (
        <div style={{ color: "#2366a8", fontWeight: 600 }}>
          No disease or phenotypic associations found in this dataset.
        </div>
      )}

      {!loading && !error && rows.length > 0 && (
        <>
          {/* Stats + filters row */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              marginBottom: 8,
            }}
          >
            <div style={{ fontSize: 14, color: "#2c3e50" }}>
              <strong>Association counts:</strong>{" "}
              <span style={{ marginLeft: 8 }}>
                High: <b>{levelCounts.high}</b> · Medium:{" "}
                <b>{levelCounts.medium}</b> · Low:{" "}
                <b>{levelCounts.low}</b> · Total:{" "}
                <b>{levelCounts.total}</b>
              </span>
            </div>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 12,
              }}
            >
              <label style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={scoreFilter.high}
                  onChange={(e) =>
                    setScoreFilter((prev) => ({
                      ...prev,
                      high: e.target.checked,
                    }))
                  }
                  style={{ marginRight: 4 }}
                />
                High (≥0.7)
              </label>
              <label style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={scoreFilter.medium}
                  onChange={(e) =>
                    setScoreFilter((prev) => ({
                      ...prev,
                      medium: e.target.checked,
                    }))
                  }
                  style={{ marginRight: 4 }}
                />
                Medium (0.4–0.7)
              </label>
              <label style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={scoreFilter.low}
                  onChange={(e) =>
                    setScoreFilter((prev) => ({
                      ...prev,
                      low: e.target.checked,
                    }))
                  }
                  style={{ marginRight: 4 }}
                />
                Low (&lt;0.4)
              </label>
            </div>
          </div>

          {/* Download buttons */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 8,
              marginBottom: 8,
            }}
          >
            {filteredRows.length > 0 && (
              <>
                <button
                  className="kd-export-button"
                  onClick={() =>
                    downloadCsvForKinase(
                      `kinase_${uniprotId || "NA"}_diseases_table.csv`,
                      filteredRows
                    )
                  }
                >
                  Download table (CSV)
                </button>
                <button
                  className="kd-export-button"
                  onClick={() =>
                    downloadDrugDetailsCsvForKinase(
                      `kinase_${uniprotId || "NA"}_drug_details.csv`,
                      filteredRows
                    )
                  }
                >
                  Download drug details (CSV)
                </button>
              </>
            )}
          </div>

          {/* Table */}
          <div
            style={{
              overflowX: "auto",
              maxHeight: 400,
            }}
          >
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                minWidth: 900,
                fontSize: 14,
              }}
            >
              <thead>
                <tr style={{ background: "#e3f0ff" }}>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>#</th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Disease
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Disease ID
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Score
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Expression
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Association
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Drugs
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Approved
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Has approved?
                  </th>
                  <th style={{ padding: 8, border: "1px solid #e3eaf1" }}>
                    Drug names
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => {
                  const scoreStr =
                    typeof row.score === "number" && !Number.isNaN(row.score)
                      ? row.score.toFixed(3)
                      : "NA";

                  let assocColor = "#999";
                  if (row.association_level === "high") assocColor = "#15803d";
                  else if (row.association_level === "medium")
                    assocColor = "#eab308";
                  else if (row.association_level === "low")
                    assocColor = "#0f766e";

                  const hasApprovedLabel = row.has_approved_drug ? "yes" : "no";

                  return (
                    <tr
                      key={`${row.disease_id}-${idx}`}
                      style={{
                        background: idx % 2 === 0 ? "#f8fbff" : "white",
                      }}
                    >
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textAlign: "center",
                        }}
                      >
                        {idx + 1}
                      </td>
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                        }}
                      >
                        <a href={LINKS.efo(row.disease_id)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">
                          {row.disease_name}
                        </a>
                        {row.disease_id.startsWith('EFO_') && (
                          <a href={`https://www.ebi.ac.uk/ols4/ontologies/efo/classes?short_form=${row.disease_id}`} target="_blank" rel="noreferrer" className="ms-1 text-muted" style={{fontSize: '12px'}}>
                            EFO ↗
                          </a>
                        )}
                      </td>
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          fontFamily: "monospace",
                        }}
                      >
                        {row.disease_id}
                      </td>
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textAlign: "right",
                        }}
                      >
                        {scoreStr}
                      </td>

                      <td
                        className="kd-table-expression"
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textAlign: "center",
                        }}
                      >
                        {row.expr_log2fc != null && row.expr_direction ? (
                          <span
                            className={
                              "kd-exp-badge " +
                              (row.expr_direction === "up"
                                ? "kd-exp-up"
                                : row.expr_direction === "down"
                                ? "kd-exp-down"
                                : "")
                            }
                            title={
                              "log2FC: " +
                              row.expr_log2fc.toFixed(2) +
                              ` (${row.expr_direction})` +
                              (row.expr_n_support
                                ? `, n=${row.expr_n_support}`
                                : "")
                            }
                          >
                            {row.expr_direction === "up"
                              ? "↑"
                              : row.expr_direction === "down"
                              ? "↓"
                              : "±"}{" "}
                            {row.expr_log2fc.toFixed(2)}
                          </span>
                        ) : (
                          <span className="kd-exp-none">No DE evidence</span>
                        )}
                      </td>

                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textTransform: "capitalize",
                          color: assocColor,
                          fontWeight: 600,
                        }}
                      >
                        {row.association_level || "—"}
                      </td>
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textAlign: "center",
                        }}
                      >
                        {row.n_drugs}
                      </td>
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textAlign: "center",
                        }}
                      >
                        {row.n_approved}
                      </td>
                      <td
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          textAlign: "center",
                          fontWeight: 600,
                          color: row.has_approved_drug ? "#15803d" : "#7f1d1d",
                        }}
                      >
                        {hasApprovedLabel}
                      </td>

                      <td
                        className="kd-table-drugnames"
                        style={{
                          padding: 6,
                          border: "1px solid #e3eaf1",
                          fontFamily: "monospace",
                        }}
                      >
                        {Array.isArray(row.drug_details) &&
                        row.drug_details.length > 0 ? (
                          <div className="kd-drug-pill-container">
                            {row.drug_details.map((d, i) => {
                              let cls = "kd-drug-pill kd-drug-investigational";
                              let statusLabel = "Investigational";

                              if (d.hasBeenWithdrawn) {
                                cls = "kd-drug-pill kd-drug-withdrawn";
                                statusLabel = "Withdrawn";
                              } else if (d.isApproved) {
                                cls = "kd-drug-pill kd-drug-approved";
                                statusLabel = "Approved";
                              } else if (d.phase != null) {
                                statusLabel = `Phase ${d.phase}`;
                              }

                              const tooltip = [
                                `Name: ${d.name}`,
                                `Status: ${statusLabel}`,
                                d.phase != null ? `Max phase: ${d.phase}` : null,
                                `Black-box warning: ${
                                  d.blackBoxWarning ? "yes" : "no"
                                }`,
                                d.actionType ? `Action: ${d.actionType}` : null,
                                d.mechanismOfAction
                                  ? `MoA: ${d.mechanismOfAction}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join("\n");

                              return (
                                <a
                                  key={d.name + i}
                                  href={d.chembl_id ? LINKS.chembl(d.chembl_id) : LINKS.pubchem(d.name)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`${cls} text-decoration-none`}
                                  title={tooltip}
                                >
                                  {d.name}
                                </a>
                              );
                            })}
                          </div>
                        ) : row.drug_names_display &&
                          row.drug_names_display !== "—" ? (
                          row.drug_names_display
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default KinaseDiseaseSection;

