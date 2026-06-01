import React, { useState, useEffect, useMemo } from "react";
import { Routes, Route } from "react-router-dom";

import Home from "./Home";
import Results from "./Results";
import BlastResults from "./BlastResults";
import BatchResults from "./BatchResults";
import Kinase_Disease from "./Kinase_Disease";
import KinaseTissue from "./KinaseTissue";
import Tutorial from "./Tutorial";
import Download from "./Download";

/* =========================
  Helpers
========================= */

function fmt(num, digits = 3) {
  if (num === null || num === undefined) return "NA";
  if (!Number.isFinite(num)) return "NA";
  return Number(num).toFixed(digits);
}

/* ---- CRITICAL NORMALIZER ---- */
function normalizeRow(r) {
  const m = r.meta || {};

  return {
    uniprot: r.uniprot_id,
    gene:
      r.gene_symbol ||
      r.gene ||
      r.gene_name ||
      r["gene names (primary)"] ||
      m["gene names (primary)"] ||
      r.All_Gene_Names ||
      "NA",
    protein:
      r["protein names"] ||
      m["protein names"] ||
      r.protein_name ||
      m.protein_name ||
      "NA",
    group: r.group || m.group || "NA",
    family: r.family || "NA",
    subfamily: r.subfamily || "NA",

    pdb: r.pdb || m.pdb || "NA",
    kps:
      // try multiple possible keys returned by different APIs / CSVs
      (r.overall ?? r.kps_score ?? r.KPS_Score ?? r.kps?.overall ?? r.kps ?? null),
    tier: r.tier ?? r.tier_number ?? m.tier ?? "NA",
    nDiseases:
      r.kps?.n_diseases_contributing ?? r.n_diseases_contributing ?? "NA",
    bestDisease:
      r.best_disease ?? r.bestDisease ?? r.best_disease_tier ?? "NA",
  };
}

/* =========================
   GlobalKPSPage
========================= */

function GlobalKPSPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  /* UI state */
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [onlyWithPdb, setOnlyWithPdb] = useState(false);
  const [minKps, setMinKps] = useState(0);
  const [selectedGroups, setSelectedGroups] = useState({});
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);

  const PAGE_SIZE = 25;

  /* ---------- fetch ---------- */
  useEffect(() => {
    const API = import.meta.env.VITE_API_HOST;
    // use the new kps-summary API (local dev server: http://localhost:5002/api/kps-summary)
    const url = API ? `${API}/api/kps-summary` : "/api/kps-summary";

    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error("Fetch failed: " + r.status);
        return r.json();
      })
      .then((json) => {
        setRows(Array.isArray(json) ? json : []);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  /* ---------- ESC closes filter ---------- */
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  /* ---------- derived ---------- */

  const normalized = useMemo(
    () => rows.map(normalizeRow),
    [rows]
  );

  const allGroups = useMemo(() => {
    return Array.from(
      new Set(
        normalized
          .map((r) => r.group)
          .filter((g) => g && g !== "NA")
      )
    ).sort();
  }, [normalized]);

  const filtered = useMemo(() => {
    return normalized.filter((r) => {
      if (onlyWithPdb && r.pdb === "NA") return false;
      if (r.kps !== null && r.kps < minKps) return false;

      const activeGroups = Object.keys(selectedGroups).filter(
        (g) => selectedGroups[g]
      );
      if (activeGroups.length && !activeGroups.includes(r.group))
        return false;

      if (searchText) {
        const q = searchText.toLowerCase();
        const blob = `${r.uniprot} ${r.gene} ${r.protein} ${r.group} ${r.bestDisease}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }

      return true;
    });
  }, [normalized, searchText, onlyWithPdb, minKps, selectedGroups]);

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const av = a.kps ?? -1;
      const bv = b.kps ?? -1;
      return sortDir === "asc" ? av - bv : bv - av;
    });
  }, [filtered, sortDir]);

  const totalPages = Math.max(
    1,
    Math.ceil(sorted.length / PAGE_SIZE)
  );

  const pageRows = showAll
    ? sorted
    : sorted.slice(
        (page - 1) * PAGE_SIZE,
        page * PAGE_SIZE
      );

  /* ---------- render ---------- */

  if (loading)
    return (
      <div style={{ padding: 16 }}>
        Loading Global KPS...
      </div>
    );

  if (error)
    return (
      <div style={{ padding: 16, color: "red" }}>
        Error: {error}
      </div>
    );

  return (
    <div style={{ position: "relative" }}>
      <div
        style={{
          maxWidth: "1600px",
          width: "100%",
          margin: "0 auto",
          padding: 18,
        }}
      >
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          <button onClick={() => setDrawerOpen(!drawerOpen)}>
            {drawerOpen ? "Hide Filters" : "Show Filters"}
          </button>

          <button onClick={() => setShowAll((s) => !s)}>
            {showAll ? "Enable pagination" : "Show all"}
          </button>

          <div style={{ marginLeft: "auto", fontSize: "0.95rem", color: "#555" }}>
            {filtered.length} / {normalized.length} kinases
          </div>
        </div>

        {drawerOpen && (
          <div
            style={{
              marginTop: 12,
              marginBottom: 12,
              padding: 16,
              background: "#f7f9fc",
              border: "1px solid #ddd",
              borderRadius: 8,
              fontSize: "0.9rem",
            }}
          >
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <input
                  placeholder="Search..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", boxSizing: "border-box" }}
                />

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: "block", marginBottom: 6 }}>KPS ≥ {minKps.toFixed(2)}</label>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={minKps}
                    onChange={(e) => setMinKps(Number(e.target.value))}
                    style={{ width: "100%" }}
                  />
                </div>

                <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                  <input type="checkbox" checked={onlyWithPdb} onChange={(e) => setOnlyWithPdb(e.target.checked)} />
                  PDB available
                </label>
              </div>

              <div style={{ flex: 1, minWidth: 240 }}>
                <div style={{ maxHeight: 160, overflowY: "auto", padding: 8, border: "1px solid #ccc", borderRadius: 4, background: "#fff" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 6 }}>
                    {allGroups.map((g) => (
                      <label key={g} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: "0.9rem" }}>
                        <input
                          type="checkbox"
                          checked={!!selectedGroups[g]}
                          onChange={(e) => setSelectedGroups((p) => ({ ...p, [g]: e.target.checked }))}
                        />
                        {g}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <div style={{ overflowX: "hidden", overflowY: "auto", maxHeight: "75vh" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.95rem", border: "1.5px solid #9fb8c2" }}>
            <thead style={{ position: "sticky", top: 0, background: "#cfeefb", color: "#052934", fontWeight: 700, zIndex: 2 }}>
              <tr>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 48, borderRight: "1px solid #c7dfe6" }}>S. No.</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 110, borderRight: "1px solid #c7dfe6" }}>UniProt ID</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 100, borderRight: "1px solid #c7dfe6" }}>Gene Symbol</th>
                <th style={{ textAlign: "left", padding: "12px 14px", minWidth: 420, borderRight: "1px solid #c7dfe6" }}>Protein</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 90, borderRight: "1px solid #c7dfe6" }}>Group</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 90, borderRight: "1px solid #c7dfe6" }}>Family</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 90, borderRight: "1px solid #c7dfe6" }}>Subfamily</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 80, borderRight: "1px solid #c7dfe6" }}>PDB ID</th>
                <th style={{ textAlign: "right", padding: "12px 14px", width: 90, borderRight: "1px solid #c7dfe6" }}>KPS Score</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 140, borderRight: "1px solid #c7dfe6" }}>Best Disease</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: 140 }}>Tier (Priority)</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r, i) => {
                const idx = showAll ? i + 1 : (page - 1) * PAGE_SIZE + i + 1;
                const bg = i % 2 === 0 ? "#ffffff" : "#fbfcfd";
                return (
                  <tr key={r.uniprot} style={{ background: bg, height: 56 }}>
                    <td style={{ padding: "10px 12px", borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{idx}</td>
                    <td style={{ padding: "10px 12px", borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}><a href={`/results?uniprot_id=${r.uniprot}`}>{r.uniprot}</a></td>
                    <td style={{ padding: "10px 12px", borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.gene}</td>
                    <td style={{ padding: "10px 12px", borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.protein}</td>
                    <td style={{ padding: "10px 12px", width: 90, borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.group}</td>
                    <td style={{ padding: "10px 12px", width: 90, borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.family}</td>
                    <td style={{ padding: "10px 12px", width: 90, borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.subfamily}</td>
                    <td style={{ padding: "10px 12px", width: 80, borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.pdb}</td>
                    <td style={{ padding: "10px 12px", textAlign: "right", width: 90, borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.kps !== null && r.kps !== undefined && !Number.isNaN(Number(r.kps)) ? Number(r.kps).toFixed(3) : "NA"}</td>
                    <td style={{ padding: "10px 12px", width: 140, borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.bestDisease}</td>
                    <td style={{ padding: "10px 12px", width: 140, borderBottom: "1px solid #e6eef3" }}>{r.tier}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!showAll && (
          <div style={{ marginTop: 12 }}>
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
            <span style={{ margin: "0 8px" }}>Page {page} / {totalPages}</span>
            <button disabled={page === totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* =========================
   AppRouter
========================= */

export default function AppRouter() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/results" element={<Results />} />
      <Route path="/blast-results" element={<BlastResults />} />
      <Route path="/batch-results" element={<BatchResults />} />
      <Route
        path="/kinase_disease"
        element={<Kinase_Disease />}
      />
      <Route
        path="/kinase_tissue"
        element={<KinaseTissue />}
      />
      <Route
        path="/global-kps"
        element={<GlobalKPSPage />}
      />
      <Route path="/tutorial" element={<Tutorial />} />
      <Route path="/tutorial/:page" element={<Tutorial />} />
      <Route path="/download" element={<Download />} />
    </Routes>
  );
}