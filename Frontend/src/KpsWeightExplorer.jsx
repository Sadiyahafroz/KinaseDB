import React, { useEffect, useMemo, useState, useCallback } from "react";

/*
 * KPS Weight Explorer  (Reviewer R1.5 — user-configurable weights)
 * ----------------------------------------------------------------
 * Lets a user re-weight the seven populated KPS components and see the whole
 * kinome re-rank live. Recompute is done entirely client-side from the
 * released component values (kps_explorer_data.json, built from
 * Backend/KPS/kps_mongo_FINAL.jsonl). At the default weights the recompute
 * reproduces the published KPS to |err| < 1e-3, so "your" scores are
 * directly comparable to the released ones.
 *
 * KPS = Σ (w_i / Σ w_present) · C_i  −  (w_SPS / Σ w_present) · SPS
 * renormalised over the components present for that (kinase, disease) pair;
 * SPS is a subtracted safety penalty. A weight of 0 drops the component.
 *
 * HES is not included: it has zero populated values across the entire
 * dataset (0/559 global rows, 0/38,571 disease-specific pairs, verified
 * against kps_mongo_FINAL.jsonl directly), so it never contributes to any
 * score. Only components that can actually affect a score are shown here.
 */
const ALL_COMPS = ["DAS", "DDE", "TSS", "DTS", "NCS", "SDS", "SPS"];

// Full names and plain-language meaning of each component, grounded in the same source used to
// build kps_explorer_data.json (componentLabels) and the manuscript's Methods text. DAS/DDE are
// disease-specific evidence (computed for a given kinase-disease pair) and have no value outside a
// chosen disease context; TSS/DTS/NCS/SDS/SPS are kinase-level and always present.
const COMPONENT_GLOSSARY = [
  { c: "DAS", name: "Disease Association Score", scope: "disease-specific", desc: "Strength of association between the kinase and the selected disease, from Open Targets." },
  { c: "DDE", name: "Disease Differential Expression", scope: "disease-specific", desc: "How differentially expressed the kinase is in the selected disease versus normal tissue." },
  { c: "TSS", name: "Tissue Specificity Score", scope: "kinase-level", desc: "How tissue-restricted the kinase's expression is (Tau statistic across GTEx tissues)." },
  { c: "DTS", name: "Drug Tractability Score", scope: "kinase-level", desc: "How tractable the kinase already is to drug development, from existing ChEMBL chemical matter." },
  { c: "NCS", name: "Network Centrality Score", scope: "kinase-level", desc: "Centrality of the kinase in the curated kinase-substrate interaction network." },
  { c: "SDS", name: "Structural Druggability Score", scope: "kinase-level", desc: "Druggability of the kinase's predicted/experimental binding pocket, from fpocket structural analysis." },
  { c: "SPS", name: "Safety Penalty Score", scope: "kinase-level, subtracted", desc: "Essentiality/constraint risk (DepMap gene essentiality + LOEUF); higher SPS lowers the score to flag on-target toxicity risk." },
];

const GROUPS = [
  {
    title: "Disease evidence",
    hint: "How strongly the kinase is implicated in the selected disease. Only active when a disease is selected.",
    comps: ["DAS", "DDE"],
  },
  {
    title: "Actionability",
    hint: "Whether the kinase can realistically be drugged.",
    comps: ["DTS", "SDS"],
  },
  {
    title: "Biological context",
    hint: "Tissue/expression/network context modifiers.",
    comps: ["TSS", "NCS"],
  },
  {
    title: "Safety penalty (subtracted)",
    hint: "Essentiality / constraint — higher SPS lowers the score.",
    comps: ["SPS"],
  },
];

// Percentile-based priority bands over the global KPS distribution (n=559):
// Higher = top 10% (KPS > 0.5607), Intermediate = 50th-90th pct, Lower = below median.
function tierOf(kps) {
  if (kps === null || kps === undefined || Number.isNaN(kps)) return "Unscored";
  if (kps > 0.5607) return "Higher priority";
  if (kps >= 0.4375) return "Intermediate priority";
  return "Lower priority";
}

const TIER_COLOR = {
  "Higher priority": "#0b6b3a",
  "Intermediate priority": "#1668b3",
  "Lower priority": "#8a6d1f",
  Unscored: "#888",
};

export default function KpsWeightExplorer() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [weights, setWeights] = useState(null);
  const [diseaseId, setDiseaseId] = useState(""); // "" = disease-neutral (Global)
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [page, setPage] = useState(1);
  const [sortCol, setSortCol] = useState("yours");
  const [sortAsc, setSortAsc] = useState(false);
  const [showGlossary, setShowGlossary] = useState(true);
  const PAGE_SIZE = 25;

  /* ---------- load static data ---------- */
  useEffect(() => {
    const API = import.meta.env.VITE_API_HOST;
    // static asset served from the frontend; API host used only if assets proxied
    const url = "/kps_explorer_data.json";
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error("Fetch failed: " + r.status);
        return r.json();
      })
      .then((json) => {
        setData(json);
        setWeights({ ...json.defaults });
      })
      .catch((e) => setError(e.message));
  }, []);

  const setWeight = useCallback((c, v) => {
    setWeights((w) => ({ ...w, [c]: v }));
    setPage(1);
  }, []);

  const resetWeights = useCallback(() => {
    if (data) setWeights({ ...data.defaults });
    setPage(1);
  }, [data]);

  /* ---------- recompute ---------- */
  const kwSet = useMemo(
    () => new Set(data ? data.kinomeWide : []),
    [data]
  );

  const computeKps = useCallback(
    (comps, W) => {
      const avail = ALL_COMPS.filter(
        (c) =>
          comps[c] !== null &&
          comps[c] !== undefined &&
          !Number.isNaN(comps[c]) &&
          W[c] > 0
      );
      if (!avail.length) return null;
      const sw = avail.reduce((s, c) => s + W[c], 0);
      if (sw <= 0) return null;
      let pos = 0;
      avail.forEach((c) => {
        if (c !== "SPS") pos += (W[c] / sw) * comps[c];
      });
      const pen = avail.includes("SPS") ? (W.SPS / sw) * comps.SPS : 0;
      return Math.max(0, Math.min(1, pos - pen));
    },
    []
  );

  // Build (yours, default) for every kinase, then rank both.
  const ranked = useMemo(() => {
    if (!data || !weights) return [];
    const inDisease = !!diseaseId;
    const out = [];
    for (const k of data.kinases) {
      let comps;
      let released;
      if (inDisease) {
        const pv = k.pd[diseaseId];
        if (!pv) continue; // kinase not scored in this disease
        comps = { ...k.gc, DAS: pv.DAS, DDE: pv.DDE };
        released = pv.k;
      } else {
        comps = { ...k.gc, DAS: null, DDE: null };
        released = k.gs;
      }
      const yours = computeKps(comps, weights);
      if (yours === null) continue;
      out.push({
        u: k.u,
        g: k.g || k.u,
        grp: k.grp || "—",
        yours,
        released,
      });
    }
    // rank by default (released) to compute movement
    const byDefault = [...out].sort(
      (a, b) => (b.released ?? -1) - (a.released ?? -1)
    );
    byDefault.forEach((r, i) => (r.defRank = i + 1));
    // rank by yours
    out.sort((a, b) => (b.yours ?? -1) - (a.yours ?? -1));
    out.forEach((r, i) => {
      r.rank = i + 1;
      r.delta = r.defRank - r.rank; // + = moved up under your weights
    });
    return out;
  }, [data, weights, diseaseId, computeKps]);

  const filtered = useMemo(() => {
    if (!search) return ranked;
    const q = search.toLowerCase();
    return ranked.filter(
      (r) =>
        r.u.toLowerCase().includes(q) ||
        r.g.toLowerCase().includes(q) ||
        r.grp.toLowerCase().includes(q)
    );
  }, [ranked, search]);

  // Column sort is a separate display order from `rank`/`delta`, which always reflect true
  // ranking by KPS(yours) vs the published order -- sorting by another column (e.g. Gene) just
  // reorders the rows on screen, it doesn't recompute what "rank" means.
  const sortKey = useCallback(
    (r) => {
      switch (sortCol) {
        case "rank": return r.rank;
        case "delta": return r.delta;
        case "u": return r.u;
        case "g": return r.g;
        case "grp": return r.grp;
        case "yours": return r.yours;
        case "released": return r.released ?? -1;
        case "tier": return tierOf(r.yours);
        default: return r.rank;
      }
    },
    [sortCol]
  );

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const av = sortKey(a), bv = sortKey(b);
      const cmp = typeof av === "string" ? av.localeCompare(bv) : av - bv;
      return sortAsc ? cmp : -cmp;
    });
    return arr;
  }, [filtered, sortKey, sortAsc]);

  const toggleSort = (col) => {
    setSortCol((prev) => col);
    setSortAsc((prev) => (sortCol === col ? !prev : ["u", "g", "grp", "tier"].includes(col)));
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const pageRows = showAll
    ? sorted
    : sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  /* ---------- weight normalisation display ---------- */
  const normPct = useMemo(() => {
    if (!weights) return {};
    const active = ALL_COMPS.filter((c) => {
      if (weights[c] <= 0) return false;
      if (!diseaseId && !kwSet.has(c)) return false; // DAS/DDE inactive in global mode
      return true;
    });
    const sw = active.reduce((s, c) => s + weights[c], 0) || 1;
    const out = {};
    ALL_COMPS.forEach((c) => {
      out[c] = active.includes(c) ? (weights[c] / sw) * 100 : 0;
    });
    return out;
  }, [weights, diseaseId, kwSet]);

  const exportCsv = useCallback(() => {
    if (!data) return;
    const dn = diseaseId
      ? (data.diseases.find((d) => d.id === diseaseId)?.name || diseaseId)
      : "Global (disease-neutral)";
    const head = [
      "rank",
      "uniprot",
      "gene",
      "group",
      "kps_your_weights",
      "kps_default",
      "rank_change_vs_default",
      "tier_your_weights",
    ];
    const lines = [
      `# KPS re-weighting — context: ${dn}`,
      `# weights: ${ALL_COMPS.map((c) => `${c}=${weights[c]}`).join(" ")}`,
      head.join(","),
    ];
    sorted.forEach((r) => {
      lines.push(
        [
          r.rank,
          r.u,
          r.g,
          r.grp,
          r.yours.toFixed(4),
          r.released != null ? r.released.toFixed(4) : "NA",
          r.delta,
          `"${tierOf(r.yours)}"`,
        ].join(",")
      );
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kps_reweighted_${diseaseId || "global"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }, [data, weights, diseaseId, sorted]);

  const isDefault = useMemo(() => {
    if (!data || !weights) return true;
    return ALL_COMPS.every((c) => Number(weights[c]) === Number(data.defaults[c]));
  }, [data, weights]);

  if (error)
    return <div style={{ padding: 20, color: "#b00" }}>Error loading KPS data: {error}</div>;
  if (!data || !weights)
    return <div style={{ padding: 20 }}>Loading KPS Weight Explorer…</div>;

  const diseaseName = diseaseId
    ? data.diseases.find((d) => d.id === diseaseId)?.name || diseaseId
    : null;

  return (
    <div style={{ maxWidth: 1500, margin: "0 auto", padding: 18 }}>
      <h2 style={{ color: "#052934", marginBottom: 4 }}>KPS Weight Explorer</h2>
      <p style={{ fontSize: "0.86rem", color: "#5a6b72", lineHeight: 1.6, marginTop: 0, maxWidth: 1050 }}>
        The Kinase Prioritisation Score combines evidence components under a{" "}
        <strong>causal weight hierarchy</strong> (the default weights below). Adjust any weight to
        impose your own prioritisation and the kinome re-ranks instantly. Scores are recomputed from
        the released component values using the exact KPS formula; at the default weights they
        reproduce the published KPS. Choose a disease to activate the disease-evidence components
        DAS and DDE, or keep <em>Global</em> for the disease-neutral score.
      </p>

      <button
        onClick={() => setShowGlossary((s) => !s)}
        style={{ ...btn(false), marginBottom: 10 }}
      >
        {showGlossary ? "Hide" : "Show"} component glossary &amp; Global vs. disease-specific explanation
      </button>

      {showGlossary && (
        <div
          style={{
            background: "#f7fbfd",
            border: "1px solid #dbe6ec",
            borderRadius: 10,
            padding: "14px 18px",
            marginBottom: 14,
            fontSize: "0.84rem",
            color: "#3a4b52",
            maxWidth: 1050,
          }}
        >
          <p style={{ marginTop: 0 }}>
            <strong style={{ color: "#0b4a63" }}>Global vs. disease-specific: </strong>
            KPS is computed two ways. The <strong>Global</strong> score (the default view) answers
            "how promising is this kinase in general?" and uses five kinase-level components — TSS,
            DTS, NCS, SDS, SPS — that don't depend on any particular disease. A{" "}
            <strong>disease-specific</strong> score (pick one from the dropdown) answers "how
            promising is this kinase <em>for this disease</em>?" and additionally pulls in two
            components computed specifically for that kinase-disease pair — DAS and DDE. That's
            why DAS/DDE have no value, and their sliders are disabled, until a disease is
            selected: the quantity they measure doesn't exist without a disease to measure it
            against.
          </p>
          <strong style={{ color: "#0b4a63" }}>What each component means:</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18, columns: "2 320px", columnGap: 24 }}>
            {COMPONENT_GLOSSARY.map((g) => (
              <li key={g.c} style={{ marginBottom: 6, breakInside: "avoid" }}>
                <strong>{g.c}</strong> — {g.name}{" "}
                <span style={{ color: "#8aa" }}>({g.scope})</span>: {g.desc}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ---------- controls ---------- */}
      <div
        style={{
          display: "flex",
          gap: 18,
          flexWrap: "wrap",
          alignItems: "flex-start",
          background: "#f7f9fc",
          border: "1px solid #dbe6ec",
          borderRadius: 10,
          padding: 16,
          marginTop: 12,
        }}
      >
        {/* disease + actions */}
        <div style={{ minWidth: 260, flex: "0 0 auto" }}>
          <label style={{ display: "block", fontWeight: 600, marginBottom: 6, fontSize: "0.9rem" }}>
            Disease context
          </label>
          <select
            value={diseaseId}
            onChange={(e) => {
              setDiseaseId(e.target.value);
              setPage(1);
            }}
            style={{ width: "100%", padding: "8px 10px", boxSizing: "border-box" }}
          >
            <option value="">Global (disease-neutral)</option>
            {data.diseases.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={resetWeights} disabled={isDefault} style={btn(isDefault)}>
              Reset to defaults
            </button>
            <button onClick={exportCsv} style={btn(false)}>
              Export CSV
            </button>
          </div>

          <input
            placeholder="Filter by gene / UniProt / group…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            style={{ width: "100%", padding: "8px 10px", boxSizing: "border-box", marginTop: 12 }}
          />

          <div style={{ fontSize: "0.78rem", color: "#6a7a82", marginTop: 10, lineHeight: 1.5 }}>
            {isDefault ? (
              <span>Showing the <strong>published</strong> default weights.</span>
            ) : (
              <span style={{ color: "#b85c00" }}>Custom weights — differs from published KPS.</span>
            )}
          </div>
        </div>

        {/* sliders */}
        <div style={{ flex: 1, minWidth: 420 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "10px 22px" }}>
            {GROUPS.map((grp) => (
              <div key={grp.title}>
                <div style={{ fontWeight: 700, fontSize: "0.82rem", color: "#264653", marginBottom: 4 }} title={grp.hint}>
                  {grp.title}
                </div>
                {grp.comps.map((c) => {
                  const inactive = !diseaseId && !kwSet.has(c);
                  return (
                    <div key={c} style={{ opacity: inactive ? 0.4 : 1, marginBottom: 6 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                        <span title={data.componentLabels[c]}>
                          <strong>{c}</strong> {c === "SPS" ? "↓" : ""}
                        </span>
                        <span style={{ color: "#556" }}>
                          w={Number(weights[c]).toFixed(2)}
                          {!inactive && (
                            <span style={{ color: "#8aa", marginLeft: 6 }}>
                              ({normPct[c].toFixed(0)}%)
                            </span>
                          )}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="0.4"
                        step="0.01"
                        value={weights[c]}
                        disabled={inactive}
                        onChange={(e) => setWeight(c, Number(e.target.value))}
                        style={{ width: "100%" }}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div style={{ fontSize: "0.74rem", color: "#7a8a92", marginTop: 6 }}>
            Weights are renormalised over the components present for each kinase; a weight of 0 drops
            that component. SPS (↓) is subtracted. {diseaseName ? `Context: ${diseaseName}.` : "Disease-neutral (DAS/DDE inactive)."}
          </div>
        </div>
      </div>

      {/* ---------- table ---------- */}
      <div style={{ display: "flex", gap: 12, alignItems: "center", margin: "14px 0 8px" }}>
        <button onClick={() => setShowAll((s) => !s)} style={btn(false)}>
          {showAll ? "Enable pagination" : "Show all"}
        </button>
        <div style={{ marginLeft: "auto", fontSize: "0.9rem", color: "#555" }}>
          {filtered.length} kinases{diseaseName ? ` scored in ${diseaseName}` : ""}
        </div>
      </div>

      <div style={{ overflowX: "auto", maxHeight: "70vh", overflowY: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem", border: "1.5px solid #9fb8c2" }}>
          <thead style={{ position: "sticky", top: 0, background: "#cfeefb", color: "#052934", fontWeight: 700, zIndex: 2 }}>
            <tr>
              {sortTh("rank", "Rank", 56, "left", sortCol, sortAsc, toggleSort)}
              {sortTh("delta", "Δ", 70, "center", sortCol, sortAsc, toggleSort, "Rank change vs the published default weights (— = no change yet at these weights)")}
              {sortTh("u", "UniProt", 110, "left", sortCol, sortAsc, toggleSort)}
              {sortTh("g", "Gene", 110, "left", sortCol, sortAsc, toggleSort)}
              {sortTh("grp", "Group", 80, "left", sortCol, sortAsc, toggleSort, "Manning kinase group")}
              {sortTh("yours", "KPS (yours)", 120, "right", sortCol, sortAsc, toggleSort, "KPS under your weights")}
              {sortTh("released", "KPS (default)", 120, "right", sortCol, sortAsc, toggleSort, "Published KPS (default weights)")}
              {sortTh("tier", "Tier (your weights)", 160, "left", sortCol, sortAsc, toggleSort)}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r, i) => {
              const bg = i % 2 === 0 ? "#ffffff" : "#fbfcfd";
              const t = tierOf(r.yours);
              const up = r.delta > 0;
              const dn = r.delta < 0;
              return (
                <tr key={r.u} style={{ background: bg, height: 50 }}>
                  <td style={td()}>{r.rank}</td>
                  <td style={{ ...td("center"), color: up ? "#0b6b3a" : dn ? "#b0341f" : "#aab", fontWeight: 600 }}>
                    {r.delta === 0 ? "—" : `${up ? "▲" : "▼"}${Math.abs(r.delta)}`}
                  </td>
                  <td style={td()}>
                    <a href={`/results?uniprot_id=${r.u}`}>{r.u}</a>
                  </td>
                  <td style={td()}>{r.g}</td>
                  <td style={td()}>{r.grp}</td>
                  <td style={{ ...td("right"), fontWeight: 700 }}>{r.yours.toFixed(3)}</td>
                  <td style={{ ...td("right"), color: "#667" }}>
                    {r.released != null ? r.released.toFixed(3) : "NA"}
                  </td>
                  <td style={{ ...td(), color: TIER_COLOR[t], fontWeight: 600 }}>{t}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!showAll && (
        <div style={{ marginTop: 12 }}>
          <button disabled={page === 1} onClick={() => setPage((p) => p - 1)} style={btn(page === 1)}>
            Prev
          </button>
          <span style={{ margin: "0 10px" }}>
            Page {page} / {totalPages}
          </span>
          <button disabled={page === totalPages} onClick={() => setPage((p) => p + 1)} style={btn(page === totalPages)}>
            Next
          </button>
        </div>
      )}

      <p style={{ fontSize: "0.74rem", color: "#8a97a0", marginTop: 16, lineHeight: 1.6, maxWidth: 1050 }}>
        Source: {data.source}. Formula: {data.formula}. Default weights (DAS 0.20, DDE 0.20, DTS 0.15,
        SDS 0.15, TSS 0.07, NCS 0.06, SPS −0.10) follow the causal hierarchy used to compute
        the published scores and reproduce them to |error| &lt; 1e-3. Re-weighting is provided as a
        transparency and sensitivity aid; it does not change the database's stored KPS values.
      </p>
    </div>
  );
}

/* ---- small style helpers ---- */
function btn(disabled) {
  return {
    padding: "7px 12px",
    borderRadius: 6,
    border: "1px solid #9fb8c2",
    background: disabled ? "#eef2f4" : "#fff",
    color: disabled ? "#aab" : "#134",
    cursor: disabled ? "default" : "pointer",
    fontSize: "0.85rem",
  };
}
function th(width, align) {
  return {
    textAlign: align,
    padding: "11px 12px",
    width,
    borderRight: "1px solid #c7dfe6",
    whiteSpace: "nowrap",
  };
}
function sortTh(col, label, width, align, sortCol, sortAsc, onSort, hint) {
  const active = sortCol === col;
  return (
    <th
      key={col}
      style={{ ...th(width, align), cursor: "pointer", userSelect: "none" }}
      title={hint || `Click to sort by ${label}`}
      onClick={() => onSort(col)}
    >
      {label}
      <span style={{ display: "inline-block", width: 12, color: active ? "#052934" : "#aab8c0" }}>
        {active ? (sortAsc ? " ▲" : " ▼") : ""}
      </span>
    </th>
  );
}
function td(align = "left") {
  return {
    padding: "8px 12px",
    textAlign: align,
    borderRight: "1px solid #e6eef3",
    borderBottom: "1px solid #e6eef3",
  };
}
