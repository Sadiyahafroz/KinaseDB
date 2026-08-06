import React, { useState, useEffect, useMemo, Suspense, lazy } from "react";
import { Routes, Route } from "react-router-dom";

// Home stays as a normal import for the fastest possible first paint.
import Home from "./Home";
// Everything else loads its own code only when a user actually visits it,
// instead of every page (incl. Home) downloading heavy libraries like
// Plotly/D3/NGL up front. This is what was making every page load slow.
const Results = lazy(() => import("./Results"));
const BlastResults = lazy(() => import("./BlastResults"));
const BatchResults = lazy(() => import("./BatchResults"));
const Kinase_Disease = lazy(() => import("./Kinase_Disease"));
const KinaseTissue = lazy(() => import("./KinaseTissue"));
const Tutorial = lazy(() => import("./Tutorial"));
const Download = lazy(() => import("./Download"));
const Contact = lazy(() => import("./Contact"));
const ApiDocs = lazy(() => import("./ApiDocs"));
const KpsWeightExplorer = lazy(() => import("./KpsWeightExplorer"));

const PageLoading = () => (
  <div style={{ padding: 40, textAlign: "center", color: "#456" }}>Loading&hellip;</div>
);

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
    tierNum:
      r.tier_number != null && r.tier_number !== ""
        ? Number(r.tier_number)
        : typeof r.tier === "string" && r.tier.match(/[123]/)
        ? Number(r.tier.match(/[123]/)[0])
        : null,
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
  const [selectedTiers, setSelectedTiers] = useState({});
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

      const activeTiers = Object.keys(selectedTiers).filter(
        (t) => selectedTiers[t]
      );
      if (activeTiers.length && !activeTiers.includes(String(r.tierNum)))
        return false;

      if (searchText) {
        const q = searchText.toLowerCase();
        const blob = `${r.uniprot} ${r.gene} ${r.protein} ${r.group} ${r.bestDisease}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }

      return true;
    });
  }, [normalized, searchText, onlyWithPdb, minKps, selectedGroups, selectedTiers]);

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

        <div style={{ fontSize: "0.82rem", color: "#5a6b72", marginBottom: 10, lineHeight: 1.6 }}>
          Kinases follow the <strong>Manning classification</strong> (Manning et al., Science 2002), a three-level hierarchy:
          <ul style={{ margin: "6px 0 8px 0", paddingLeft: 20 }}>
            <li><strong>Group</strong> — the broad evolutionary class the kinase belongs to (e.g. TK = tyrosine kinases, CMGC, AGC, CAMK, STE, CK1, TKL, or "Atypical")</li>
            <li><strong>Family</strong> — the kinase family within that group (e.g. EGFR, SRC, CDK)</li>
            <li><strong>Subfamily</strong> — a finer subdivision within the family, where one exists</li>
            <li><strong>Tier (Priority)</strong> — a percentile-based priority tier over the global KPS distribution (n=559): <strong>Higher priority</strong> (top 10%, KPS &gt; 0.5607), <strong>Intermediate priority</strong> (50th–90th percentile, 0.4375–0.5607), <strong>Lower priority</strong> (below median, KPS &lt; 0.4375). Tiers are operational summaries of the continuous KPS distribution and are not biologically or clinically calibrated classes.</li>
          </ul>
          Click the <strong>KPS Score</strong> header to sort.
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

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: "block", marginBottom: 6, fontWeight: 600 }}>Priority tier</label>
                  {[
                    { n: "1", label: "Higher priority (top 10%, KPS > 0.5607)" },
                    { n: "2", label: "Intermediate priority (50th–90th pct, 0.4375–0.5607)" },
                    { n: "3", label: "Lower priority (below median, KPS < 0.4375)" },
                  ].map((t) => (
                    <label key={t.n} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={!!selectedTiers[t.n]}
                        onChange={(e) => setSelectedTiers((p) => ({ ...p, [t.n]: e.target.checked }))}
                      />
                      {t.label}
                    </label>
                  ))}
                </div>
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

        <div style={{ overflowX: showAll ? "visible" : "auto", overflowY: "auto", maxHeight: "75vh" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem", border: "1.5px solid #9fb8c2", tableLayout: "fixed" }}>
            <thead style={{ position: "sticky", top: 0, background: "#cfeefb", color: "#052934", fontWeight: 700, zIndex: 2 }}>
              <tr>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "4%", borderRight: "1px solid #c7dfe6" }}>S. No.</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "8%", borderRight: "1px solid #c7dfe6" }}>UniProt ID</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "7%", borderRight: "1px solid #c7dfe6" }}>Gene Symbol</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "26%", whiteSpace: "normal", wordBreak: "break-word", borderRight: "1px solid #c7dfe6" }}>Protein</th>
                <th title="Manning kinase group (e.g. TK, CMGC, AGC, CAMK)" style={{ textAlign: "left", padding: "12px 14px", width: "7%", borderRight: "1px solid #c7dfe6", cursor: "help" }}>Group</th>
                <th title="Kinase family within the Manning group" style={{ textAlign: "left", padding: "12px 14px", width: "7%", borderRight: "1px solid #c7dfe6", cursor: "help" }}>Family</th>
                <th title="Kinase subfamily within the family" style={{ textAlign: "left", padding: "12px 14px", width: "6%", borderRight: "1px solid #c7dfe6", cursor: "help" }}>Subfamily</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "6%", borderRight: "1px solid #c7dfe6" }}>PDB ID</th>
                <th onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))} title="Kinase Prioritisation Score (0–1). Click to sort." style={{ textAlign: "right", padding: "12px 14px", width: "8%", borderRight: "1px solid #c7dfe6", cursor: "pointer", userSelect: "none" }}>KPS Score {sortDir === "asc" ? "▲" : "▼"}</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "10%", borderRight: "1px solid #c7dfe6" }}>Best Disease</th>
                <th title="Percentile-based priority tier from global KPS: Higher > 0.5607 (top 10%), Intermediate 0.4375–0.5607 (50th–90th pct), Lower < 0.4375 (below median)" style={{ textAlign: "left", padding: "12px 14px", width: "11%", cursor: "help" }}>Tier (Priority)</th>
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
                    <td style={{ padding: "10px 12px", whiteSpace: "normal", wordBreak: "break-word", borderRight: "1px solid #e6eef3", borderBottom: "1px solid #e6eef3" }}>{r.protein}</td>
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
    <Suspense fallback={<PageLoading />}>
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
        <Route path="/kps-explorer" element={<KpsWeightExplorer />} />
        <Route path="/tutorial" element={<Tutorial />} />
        <Route path="/tutorial/:page" element={<Tutorial />} />
        <Route path="/download" element={<Download />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/rest-api" element={<ApiDocs />} />
      </Routes>
    </Suspense>
  );
}