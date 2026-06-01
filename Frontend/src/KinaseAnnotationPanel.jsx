// KinaseAnnotationPanel.jsx
import React, { useState, useMemo } from "react";
import SCORE_EXPLANATIONS from "./scoreExplanations.js"; // adjust path if needed

/* ---------- small utility functions ---------- */
function formatNumber(value, digits = 3) {
  if (value === null || value === undefined) return "-";
  const num = Number(value);
  if (!Number.isFinite(num)) return "-";
  return num.toFixed(digits);
}

function parseTopTissues(raw) {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(";")
    .map((pair) => {
      const [t, v] = pair.trim().split(":");
      return { tissue: (t || "").trim(), value: v !== undefined ? Number(v) : null };
    })
    .filter(Boolean);
}

// parse top mutated residues string like "1783:51;1938:29;26:14"
function parseTopMutations(raw) {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(";")
    .map((pair) => {
      const parts = pair.trim().split(":");
      if (!parts[0]) return null;
      const pos = parts[0].trim();
      const count = parts[1] !== undefined ? Number(parts[1].trim()) : null;
      return { position: pos, count: Number.isFinite(count) ? count : null, raw: pair.trim() };
    })
    .filter(Boolean);
}

/* ---------- fallback tooltips for components ---------- */
const COMPONENT_TOOLTIPS = {
  DAS: "Disease Association Score � evidence linking the kinase to disease.",
  DDE: "Drug�Disease Evidence � overlap between drug and disease evidence.",
  TSS: "Tissue-specific signal � higher means more tissue-specific expression relevant to disease contexts.",
  HES: "High-evidence score � curated high-confidence evidence.",
  DTS: "Disease-tissue specificity � tissue-specific disease signal.",
  NCS: "Network connectivity score � how well connected the kinase is in interaction networks.",
  SDS: "Somatic density score � mutation density in samples (COSMIC).",
  SPS: "Somatic proximity/peak score � proximity to mutation hotspots.",
};

const CARD_EXPLANATIONS = {
  tissue: "How specifically this gene is expressed across different tissues (higher = more tissue-specific).",
  safety: "Measures of how essential this gene is and whether targeting it might cause safety concerns.",
  tract: "Information about existing drugs, druggable pockets, and how easy it may be to target this protein.",
  kps: "Composite prioritization score combining multiple evidence sources to rank kinases.",
  cosmic: "Summary of observed somatic mutations from the COSMIC database; useful for mutation density and hotspots.",
};

/* ---------- small style helpers (inline for safety) ---------- */
const smallButtonStyle = {
  border: "1px solid rgba(0,0,0,0.06)",
  background: "#fff",
  padding: "6px 10px",
  borderRadius: 8,
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 700,
};

const helpBoxStyle = {
  background: "#fff",
  border: "1px solid rgba(0,0,0,0.06)",
  padding: 12,
  borderRadius: 8,
  marginBottom: 8,
};

function cardContainer(bg = "#fff") {
  return {
    background: bg,
    borderRadius: 12,
    padding: 14,
    boxShadow: "0 4px 14px rgba(0,0,0,0.02)",
    border: "1px solid rgba(0,0,0,0.03)",
    minHeight: 150,
  };
}

/* ---------- color mapping for component pills ---------- */
function scoreToColor(v) {
  if (v == null) return "#ececec";
  const n = Number(v);
  if (Number.isNaN(n)) return "#ececec";
  if (n >= 0.66) return "#dff3e6";
  if (n >= 0.33) return "#fff4d6";
  return "#ffdede";
}

/* ---------- Info pill (non-clickable) ---------- */
function InfoPill({ keyName, ariaLabel }) {
  const entry = keyName ? SCORE_EXPLANATIONS?.[keyName] : null;
  const title = entry ? `${entry.title}: ${entry.text}` : "No additional information available";
  return (
    <span
      role="img"
      aria-label={ariaLabel || (entry ? `${entry.title} � more info` : "More info")}
      title={title}
      style={{
        display: "inline-block",
        marginLeft: 6,
        padding: "2px 6px",
        borderRadius: 10,
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1,
        background: "#f4f6f8",
        border: "1px solid rgba(0,0,0,0.04)",
        cursor: "help",
        userSelect: "none",
      }}
    >
      i
    </span>
  );
}

/* ---------- small UI pieces ---------- */
function CardHeader({ title, onExplain }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>{title}</h3>
      <button onClick={onExplain} style={{ ...smallButtonStyle, padding: "4px 8px" }} title="Explain card">
        Explain
      </button>
    </div>
  );
}

function MetricRow({ label, labelKey, value }) {
  return (
    <div style={{ fontSize: 13, marginBottom: 6, display: "flex", gap: 8, alignItems: "center" }}>
      <div style={{ minWidth: 140, fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center" }}>
        {label}
        {labelKey && <InfoPill keyName={labelKey} />}
      </div>
      <div style={{ fontSize: 13 }}>{value}</div>
    </div>
  );
}

/* ---------- main component ---------- */
export default function KinaseAnnotationPanel({ result }) {
  if (!result) return null;

  // Inject tiny global CSS to hide browser marker artifacts (only once)
  const injectedCss = useMemo(() => {
    const css = `
      details summary { list-style: none; cursor: pointer; }
      details summary::-webkit-details-marker { display: none !important; }
      details summary::marker { display: none !important; }
      *::marker { display: none !important; }
    `;
    return css;
  }, []);
  if (typeof document !== "undefined" && !document.getElementById("kps-panel-global-css")) {
    const styleEl = document.createElement("style");
    styleEl.id = "kps-panel-global-css";
    styleEl.appendChild(document.createTextNode(injectedCss));
    document.head.appendChild(styleEl);
  }

  // local state
  const [showHelpGlobal, setShowHelpGlobal] = useState(false);
  const [cardHelp, setCardHelp] = useState({
    tissue: false,
    safety: false,
    tract: false,
    kps: false,
    cosmic: false,
  });
  const [openComp, setOpenComp] = useState({});
  const [scoreDetails, setScoreDetails] = useState({
    tissue: false,
    safety: false,
    tract: false,
    kps: false,
    cosmic: false,
  });

  // data extraction
  const ts = result.tissue_specificity || {};
  const safety = result.safety || {};
  const tract = result.tractability || {};
  const cosmic = result.cosmic_summary || {};

  // KPS normalization guard (same permissive shape handling)
  const kps = (() => {
    const root = result.kps || result.kps_summary || result.kpsSummary || {};
    // Support both database field names (best_kps, global_score) and legacy names (overall, overall_max)
    const overall = root.overall ?? root.overall_max ?? root.best_kps ?? root.global_score ?? result.overall ?? result.kps?.overall_max ?? null;
    const components = root.components ?? result.components ?? result.kps?.components ?? null;
    const best_disease = root.best_disease ?? result.best_disease ?? null;
    // Support both database field name (n_diseases_scored) and legacy name (n_diseases_contributing)
    const n_diseases = root.n_diseases_contributing ?? root.n_diseases_scored ?? result.n_diseases_contributing ?? null;
    const tier = root.tier ?? result.tier ?? null;
    return { overall, components, best_disease, n_diseases_contributing: n_diseases, tier };
  })();

  const compEntries = kps.components ? Object.entries(kps.components) : [];

  function toggleCard(key) {
    setCardHelp((s) => ({ ...s, [key]: !s[key] }));
  }
  function toggleComp(key) {
    setOpenComp((s) => ({ ...s, [key]: !s[key] }));
  }
  function toggleScoreDetails(key) {
    setScoreDetails((s) => ({ ...s, [key]: !s[key] }));
  }

  function handleDownload() {
    try {
      const payload = { annotation: result, normalized_kps: kps };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const id = result?.uniprot_id || "kinase";
      a.download = `${id}-annotation.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("Download failed", e);
    }
  }

  const hasRawTau = result?.tissue_specificity?.tau_raw != null;
  const hasRawGini = result?.tissue_specificity?.gini_raw != null;
  const hasRawEntropy = result?.tissue_specificity?.entropy_raw != null;

  function renderScoreDetails(keys) {
    if (!keys || keys.length === 0) {
      return <div style={{ fontSize: 13 }}>No detailed explanations available.</div>;
    }
    return (
      <div style={{ marginTop: 8, fontSize: 13, color: "#223", lineHeight: 1.35 }}>
        {keys.map((k) => {
          const entry = SCORE_EXPLANATIONS?.[k];
          if (!entry) {
            return (
              <div key={k} style={{ marginBottom: 6 }}>
                <strong>{k}:</strong> No explanation available.
              </div>
            );
          }
          return (
            <div key={k} style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 700 }}>{entry.title}</div>
              <div>{entry.text}</div>
              {entry.normalized !== undefined && (
                <div style={{ fontSize: 12, color: "#556", marginTop: 4 }}>
                  <em>Normalized: {String(entry.normalized)}</em>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  // parsed top mutations for display
  const topMutations = parseTopMutations(cosmic.top_mutated_residues || "");

  return (
    <div style={{ padding: 8 }}>
      {/* Top controls */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ fontSize: 12, color: "rgba(0,0,0,0.45)", fontStyle: "italic", display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ display: "inline-flex", width: 14, height: 14 }}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="#c9a800" aria-hidden>
              <path d="M9 21h6v-1H9v1zm3-20C7.48 1 4 4.48 4 9c0 3 1.64 5.64 4 6.93V18c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.07c2.36-1.29 4-3.93 4-6.93 0-4.52-3.48-8-8-8zm2.65 12.35L14 14.17V17H10v-2.83l-.65-.82C8.25 12.27 7.5 10.7 7.5 9c0-3.03 2.47-5.5 5.5-5.5S18.5 5.97 18.5 9c0 1.7-.75 3.27-2.35 4.35z" />
            </svg>
          </span>
          Hover the small <span style={{ fontWeight: 700 }}>i</span> next to terms for details
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setShowHelpGlobal((s) => !s)} title="Explain metrics" style={smallButtonStyle}>
            Explain metrics
          </button>
          <button onClick={handleDownload} title="Download JSON" style={smallButtonStyle}>
            <span style={{ display: "inline-flex", width: 14, height: 14, marginRight: 4 }}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden>
                <path d="M12 16l4-4h-3V4h-2v8H8l4 4z" />
                <path d="M5 20h14v2H5z" />
              </svg>
            </span>
            Download
          </button>
        </div>
      </div>

      {/* Global help box */}
      {showHelpGlobal && (
        <div style={helpBoxStyle}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Metric explanations (quick)</div>
          <div style={{ fontSize: 13, color: "#213" }}>
            <div style={{ marginBottom: 8 }}>
              <strong>Tissue specificity:</strong> {CARD_EXPLANATIONS.tissue}
            </div>
            <div style={{ marginBottom: 8 }}>
              <strong>Safety / Essentiality:</strong> {CARD_EXPLANATIONS.safety}
            </div>
            <div style={{ marginBottom: 8 }}>
              <strong>Tractability / Drugs:</strong> {CARD_EXPLANATIONS.tract}
            </div>
            <div style={{ marginBottom: 8 }}>
              <strong>KPS (prioritization):</strong> {CARD_EXPLANATIONS.kps}
            </div>
            <div style={{ marginBottom: 8 }}>
              <strong>Mutation data (COSMIC):</strong> {CARD_EXPLANATIONS.cosmic}
            </div>
            <div style={{ marginTop: 6, fontSize: 12, color: "#556" }}>{SCORE_EXPLANATIONS.note?.text}</div>
          </div>
        </div>
      )}

      {/* Cards grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 16, overflowX: "auto", paddingBottom: 12 }}>
        {/* Tissue card */}
        <div style={cardContainer("#edf7ff")}>
          <CardHeader title="Tissue specificity" onExplain={() => toggleCard("tissue")} />
          {cardHelp.tissue && <div style={{ marginTop: 8 }}>{CARD_EXPLANATIONS.tissue}</div>}

          <MetricRow label="� (tau)" labelKey="tau" value={formatNumber(ts.tau, 3)} />
          <MetricRow label="Gini" labelKey="gini" value={formatNumber(ts.gini, 3)} />
          <MetricRow label="Entropy (norm)" labelKey="entropy_norm" value={formatNumber(ts.entropy_norm, 3)} />
          <MetricRow label="# tissues measured" labelKey={null} value={ts.n_tissues_measured ?? "-"} />

          <div style={{ marginTop: 8, fontSize: 13, fontWeight: 600 }}>Top tissues</div>
          <ul style={{ marginTop: 6 }}>
            {parseTopTissues(ts.top_tissues_by_expr).slice(0, 5).map((t) => (
              <li key={t.tissue}>
                {t.tissue} {t.value !== null ? `(${t.value.toFixed(2)})` : ""}
              </li>
            ))}
          </ul>

          <div style={{ marginTop: 10 }}>
            <button onClick={() => toggleScoreDetails("tissue")} style={{ ...smallButtonStyle, fontSize: 12 }}>
              {scoreDetails.tissue ? "Hide explanations" : "Score details"}
            </button>
          </div>

          {scoreDetails.tissue && (
            <div style={{ marginTop: 10 }}>
              {renderScoreDetails(["tau", "gini", "entropy_norm"])}
              {(hasRawTau || hasRawGini || hasRawEntropy) && (
                <div style={{ marginTop: 8, padding: 8, background: "#fbfbff", borderRadius: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Raw/source values (if available)</div>
                  {hasRawTau && <div>tau_raw: {String(result.tissue_specificity.tau_raw)}</div>}
                  {hasRawGini && <div>gini_raw: {String(result.tissue_specificity.gini_raw)}</div>}
                  {hasRawEntropy && <div>entropy_raw: {String(result.tissue_specificity.entropy_raw)}</div>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Safety */}
        <div style={cardContainer("#fff3ea")}>
          <CardHeader title="Safety / Essentiality" onExplain={() => toggleCard("safety")} />
          {cardHelp.safety && <div style={{ marginTop: 8 }}>{CARD_EXPLANATIONS.safety}</div>}

          <MetricRow label="LOEUF" labelKey="loeuf" value={formatNumber(safety.loeuf, 3)} />
          <MetricRow label="DepMap mean" labelKey="depmap_mean" value={formatNumber(safety.depmap_mean, 3)} />
          <MetricRow label="% Dependent cell lines" labelKey="depmap_pct_cells_dependent" value={safety.depmap_pct_cells_dependent ?? "-"} />
          <MetricRow label="# DepMap samples" labelKey={null} value={safety.n_depmap_samples ?? "-"} />

          <div style={{ marginTop: 8 }}>
            <div style={{ display: "inline-block", padding: "6px 10px", borderRadius: 18, background: "#f0cfa2", fontSize: 12, fontWeight: 800, color: "#7a4518" }}>
              {safety.safety_label || "-"}
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={() => toggleScoreDetails("safety")} style={{ ...smallButtonStyle, fontSize: 12 }}>
              {scoreDetails.safety ? "Hide explanations" : "Score details"}
            </button>
          </div>

          {scoreDetails.safety && <div style={{ marginTop: 8 }}>{renderScoreDetails(["loeuf", "depmap_mean", "depmap_pct_cells_dependent"])}</div>}
        </div>

        {/* Tractability */}
        <div style={cardContainer("#eefdf1")}>
          <CardHeader title="Tractability / Drugs" onExplain={() => toggleCard("tract")} />
          {cardHelp.tract && <div style={{ marginTop: 8 }}>{CARD_EXPLANATIONS.tract}</div>}

          <MetricRow label="Tractability class" labelKey="tractability_class" value={tract.tractability_class || "-"} />
          <MetricRow label="Max phase" labelKey="max_phase" value={tract.max_phase_label || tract.max_phase || "-"} />
          <MetricRow label="# drugs" labelKey="n_drugs" value={tract.n_drugs ?? "-"} />

          <div style={{ marginTop: 6, fontSize: 13 }}>
            <strong>Best pocket score:</strong>{" "}
            {tract.best_pocket_score != null ? formatNumber(tract.best_pocket_score, 3) : "-"}{" "}
            {tract.best_pocket_druggability != null && <span style={{ fontSize: 12 }}>(druggable: {formatNumber(tract.best_pocket_druggability, 3)})</span>}
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={() => toggleScoreDetails("tract")} style={{ ...smallButtonStyle, fontSize: 12 }}>
              {scoreDetails.tract ? "Hide explanations" : "Score details"}
            </button>
          </div>

          {scoreDetails.tract && <div style={{ marginTop: 8 }}>{renderScoreDetails(["tractability_class", "max_phase", "n_drugs", "best_pocket_score", "best_pocket_druggability"])}</div>}
        </div>

        {/* KPS */}
        <div style={cardContainer("#f6f0ff")}>
          <CardHeader title="KPS (prioritization)" onExplain={() => toggleCard("kps")} />
          {cardHelp.kps && <div style={{ marginTop: 8 }}>{CARD_EXPLANATIONS.kps}</div>}

          <div style={{ fontSize: 26, fontWeight: 800, color: "#4b2b8a", marginTop: 4 }}>{kps.overall == null ? "-" : formatNumber(kps.overall, 3)}</div>
          <div style={{ fontSize: 12, marginTop: 4, color: "#555" }}>Tier: {kps.tier || "-"}</div>
          <div style={{ fontSize: 12, marginTop: 6 }}># diseases contributing: {kps.n_diseases_contributing ?? "-"}</div>
          <div style={{ fontSize: 12, marginTop: 2 }}>Best disease: {kps.best_disease || "-"}</div>

          <div style={{ marginTop: 12, fontWeight: 700 }}>Component breakdown</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8, marginTop: 8 }}>
            {compEntries.length === 0 && <div style={{ color: "#6b6b6b" }}>Component breakdown not available</div>}

            {compEntries.map(([k, v]) => {
              const open = !!openComp[k];
              const tooltipText = SCORE_EXPLANATIONS?.kps_components?.text || COMPONENT_TOOLTIPS[k] || "";
              return (
                <div key={k} style={{ display: "flex", flexDirection: "row", gap: 8, alignItems: "flex-start", padding: "6px 4px", borderRadius: 6 }}>
                  <div style={{ width: 48, fontSize: 12, fontWeight: 700, color: "#2b2b2b", marginTop: 4 }}>{k}</div>

                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div
                        style={{
                          padding: "6px 10px",
                          borderRadius: 999,
                          background: scoreToColor(v),
                          minWidth: 48,
                          textAlign: "center",
                          fontWeight: 700,
                          fontSize: 12,
                          boxShadow: "0 1px 0 rgba(0,0,0,0.03)",
                        }}
                        title={tooltipText || ""}
                      >
                        {v == null ? "-" : formatNumber(v, 3)}
                      </div>
                    </div>

                    <div>
                      <button onClick={() => toggleComp(k)} style={{ border: "none", background: "transparent", color: "#2a6db0", cursor: "pointer", padding: 0, fontSize: 12 }} title={tooltipText || "Explain"}>
                        Explain
                      </button>
                    </div>

                    {open && (
                      <div style={{ marginTop: 4, fontSize: 12, color: "#333", lineHeight: 1.2 }}>
                        <div style={{ fontWeight: 700 }}>{k}</div>
                        <div style={{ marginTop: 4 }}>{COMPONENT_TOOLTIPS[k] || SCORE_EXPLANATIONS?.kps_components?.text || "No details available."}</div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={() => toggleScoreDetails("kps")} style={{ ...smallButtonStyle, fontSize: 12 }}>
              {scoreDetails.kps ? "Hide explanations" : "Score details"}
            </button>
          </div>

          {scoreDetails.kps && <div style={{ marginTop: 8 }}>{renderScoreDetails(["kps_overall", "kps_components"])}</div>}
        </div>

        {/* COSMIC */}
        <div style={cardContainer("#fff7d9")}>
          <CardHeader title="Mutation data (COSMIC)" onExplain={() => toggleCard("cosmic")} />
          {cardHelp.cosmic && <div style={{ marginTop: 8 }}>{CARD_EXPLANATIONS.cosmic}</div>}

          <MetricRow label="Total mutations" labelKey="cosmic_total_mutation_count" value={cosmic.total_mutation_count ?? "-"} />
          <MetricRow label="# mutated residues" labelKey="cosmic_n_mutated_residues" value={cosmic.n_mutated_residues ?? "-"} />
          <MetricRow
            label="Max at single residue"
            labelKey="cosmic_max_residue_mutation_count"
            value={cosmic.max_residue_mutation_count != null ? `${cosmic.max_residue_mutation_count} (res ${cosmic.max_residue_index})` : "-"}
          />
          <MetricRow label="Max hotspot score" labelKey="cosmic_max_hotspot_score" value={cosmic.max_hotspot_score ?? "-"} />

          {/* Top mutated residues: clearer multi-line view + info pill tooltip */}
          <div style={{ marginTop: 8 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              <div style={{ flex: 1 }}>
                <strong>Top mutated residues:</strong>
                <div style={{ marginTop: 6, fontSize: 13, color: "#333", background: "#fffef6", padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(0,0,0,0.03)", wordBreak: "break-word" }}>
                  {/* show parsed bullets if available, otherwise show raw string but wrapped */}
                  {topMutations.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {topMutations.map((m) => (
                        <li key={m.position} style={{ marginBottom: 4 }}>
                          <strong>{m.position}</strong>: {m.count !== null ? `${m.count} mutations` : m.raw}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div style={{ whiteSpace: "pre-wrap" }}>{cosmic.top_mutated_residues || "-"}</div>
                  )}
                </div>
              </div>

              {/* non-clickable info pill that shows explanation in tooltip (uses config if present) */}
              <div style={{ marginTop: 2 }}>
                <InfoPill keyName="cosmic_top_mutated_residues" ariaLabel="Explanation for top mutated residues" />
              </div>
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={() => toggleScoreDetails("cosmic")} style={{ ...smallButtonStyle, fontSize: 12 }}>
              {scoreDetails.cosmic ? "Hide explanations" : "Score details"}
            </button>
          </div>

          {scoreDetails.cosmic && (
            <div style={{ marginTop: 8 }}>
              {renderScoreDetails([
                "cosmic_total_mutation_count",
                "cosmic_n_mutated_residues",
                "cosmic_max_residue_mutation_count",
                "cosmic_max_hotspot_score",
                "cosmic_top_mutated_residues",
              ])}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

