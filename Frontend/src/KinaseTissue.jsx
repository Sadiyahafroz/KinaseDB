import React, { useEffect, useState, useRef } from "react";
import Plot from "react-plotly.js";
import Plotly from "plotly.js-dist-min";
import "./KinaseTissue.css";
import { base_url, extension_urls } from "../config/urls";

/* IntOGen (2024) cancer-driver kinases — added in revision (Reviewer 3.5) */
const CANCER_DRIVERS = new Set([
  "FGFR4","ATM","EGFR","MET","TAF1L","RIPK1","JAK2","ABL1","GSK3B","TRIM24","BTK","ERBB2","ROS1",
  "DDR2","ERBB4","PTK6","BRAF","KIT","BCR","EPHA3","NTRK2","AKT1","CSF1R","FLT3","MAPK1","JAK1",
  "PIK3CA","RAF1","WNK2","ALK","EPHA2","MAP2K1","FGFR1","LATS2","SGK1","TRIM33","MAP2K4","CHEK2",
  "CDK4","KDR","PRKD1","TGFBR2","BMPR1A","ATR","PRKCB","ABL2","PIM1","ARAF","FGFR3","PDGFRB",
  "ACVR1","IRAK1","RPS6KA3","RET","PIK3CB","LYN","PDGFRA","AKT3","TEC","BRD4","NTRK1","MTOR",
  "MAP2K7","ACVR1B","JAK3","FLT4","CDK12","PRKCD","ERBB3","NTRK3","FGFR2","IKBKB","STK11","LATS1",
  "TGFBR1","EPHA7","PIK3R1","MAP3K1","BAZ1A","MARK2","ACVR2A","PRKD2","CIITA","TRRAP","ALPK1",
  "PI4KA","NRK",
]);

/* --- helper: build the insight text from the bar plot data ---------------- */
function buildInsight(barPlotData, cellType, tissue) {
  if (!barPlotData?.data?.[0]) return null;

  const trace = barPlotData.data[0];
  /* The bar plot has kinases on y-axis (horizontal bars), mean expression on x */
  const names  = trace.y || trace.x || [];
  const values = trace.x || trace.y || [];
  if (!names.length) return null;

  /* top kinase is last element when sorted ascending (Plotly default for h-bars) */
  const topIdx  = names.length - 1;
  const topName = names[topIdx] || names[0];
  const topVal  = parseFloat(values[topIdx] ?? values[0]);
  const count   = names.length;

  return {
    headline: `Showing top ${count} kinases in ${cellType} (${tissue}).`,
    detail:
      `The most expressed kinase overall is ${topName}` +
      (isNaN(topVal) ? "." : ` (mean = ${topVal.toFixed(2)}).`) +
      " These values reflect average transcript counts in cells where the gene " +
      'is detected ("non-zero cells"), giving a cell-type-specific expression profile.',
  };
}

/* --- KinaseTissue --------------------------------------------------------- */
const KinaseTissue = () => {
  const [tissueMap,       setTissueMap]       = useState({});
  const [tissues,         setTissues]         = useState([]);
  const [selectedTissue,  setSelectedTissue]  = useState("");
  const [selectedCellType,setSelectedCellType]= useState("");
  const [topNInput,       setTopNInput]       = useState("50");
  const [topN,            setTopN]            = useState(50);
  const [plotData,        setPlotData]        = useState(null);
  const [loading,         setLoading]         = useState(false);
  const [loadingMeta,     setLoadingMeta]     = useState(true);
  const [error,           setError]           = useState(null);
  const [insight,         setInsight]         = useState(null);
  const [kinaseMeta,      setKinaseMeta]      = useState({});
  const [cancerAnno,      setCancerAnno]      = useState({});

  const barRef     = useRef(null);
  const heatmapRef = useRef(null);

  /* -- kinase classification (group/family/tier) for the summary table ---- */
  useEffect(() => {
    const API = import.meta.env.VITE_API_HOST;
    const url = API ? `${API}/api/kps-summary` : "/api/kps-summary";
    fetch(url)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        const m = {};
        (Array.isArray(rows) ? rows : []).forEach((r) => {
          const g = String(r.gene_symbol || "").toUpperCase();
          if (g) m[g] = { group: r.group || "", family: r.family || "", tier: r.tier_number || r.tier || "" };
        });
        setKinaseMeta(m);
      })
      .catch(() => {});
  }, []);

  /* -- combined cancer annotations (IntOGen drivers + COSMIC hotspots) ---- */
  useEffect(() => {
    fetch("/cancer_annotations.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((j) => setCancerAnno(j || {}))
      .catch(() => {});
  }, []);

  /* -- 1. load tissue ? cell-type map ------------------------------------ */
  useEffect(() => {
    const load = async () => {
      try {
        setLoadingMeta(true);
        const res = await fetch("/tissues_celltypes.json");
        if (!res.ok) throw new Error("Failed to load tissues_celltypes.json");
        const raw = await res.json();

        const normCt = (ct) => {
          if (typeof ct === "string") return ct;
          if (ct && typeof ct === "object") return ct.label || ct.slug || JSON.stringify(ct);
          return String(ct);
        };

        let map = {};
        if (raw && Array.isArray(raw.tissues)) {
          raw.tissues.forEach((t) => {
            const slug = t.slug || t.name || t.label;
            if (slug) map[slug] = (t.cell_types || t.cellTypes || []).map(normCt);
          });
        } else if (Array.isArray(raw)) {
          raw.forEach((t) => {
            const slug = t.slug || t.name || t.label;
            if (slug) map[slug] = (t.cell_types || t.cellTypes || []).map(normCt);
          });
        } else if (raw && typeof raw === "object") {
          Object.entries(raw).forEach(([slug, ctArr]) => {
            if (Array.isArray(ctArr)) map[slug] = ctArr.map(normCt);
          });
        }

        if (!Object.keys(map).length) throw new Error("Unexpected structure in tissues_celltypes.json");

        setTissueMap(map);
        const names = Object.keys(map).sort();
        setTissues(names);
        if (names.length) {
          setSelectedTissue(names[0]);
          const cts = map[names[0]] || [];
          if (cts.length) setSelectedCellType(cts[0]);
        }
      } catch (e) {
        setError("Could not load tissue/cell-type mapping: " + e.message);
      } finally {
        setLoadingMeta(false);
      }
    };
    load();
  }, []);

  /* -- 2. keep cell-type in sync when tissue changes --------------------- */
  useEffect(() => {
    if (!selectedTissue || !tissueMap[selectedTissue]) return;
    const cts = tissueMap[selectedTissue];
    if (cts.length && !cts.includes(selectedCellType)) setSelectedCellType(cts[0]);
  }, [selectedTissue, tissueMap]);

  const availableCellTypes = selectedTissue ? tissueMap[selectedTissue] || [] : [];

  /* -- 3. fetch plot data ------------------------------------------------- */
  useEffect(() => {
    if (!selectedTissue || !selectedCellType || loadingMeta) return;
    const go = async () => {
      setLoading(true); setPlotData(null); setInsight(null); setError(null);
      try {
        const url =
          `${base_url}${extension_urls}tissue_plot` +
          `?tissue=${encodeURIComponent(selectedTissue)}` +
          `&cell_type=${encodeURIComponent(selectedCellType)}` +
          `&limit=${encodeURIComponent(topN)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Server error ${res.status}`);
        const json = await res.json();
        setPlotData(json);
        setInsight(buildInsight(json.bar, selectedCellType, selectedTissue));
      } catch (e) {
        setError("Failed to load plot: " + e.message);
      } finally {
        setLoading(false);
      }
    };
    go();
  }, [selectedTissue, selectedCellType, loadingMeta, topN]);

  /* -- 4. apply top-N ---------------------------------------------------- */
  const applyTopN = () => {
    let n = parseInt(topNInput, 10);
    if (isNaN(n) || n <= 0) n = 50;
    if (n > 200) n = 200;
    setTopNInput(String(n));
    setTopN(n);
  };

  /* -- 5. downloads ------------------------------------------------------ */
  const downloadPlot = async (type) => {
    const ref = type === "bar" ? barRef : heatmapRef;
    if (!ref.current?.el) return;
    await Plotly.downloadImage(ref.current.el, {
      format: "png",
      width: type === "bar" ? 1400 : 1200,
      height: type === "bar" ? 700 : 900,
      filename: `${type}_${selectedTissue}_${selectedCellType}`,
    });
  };

  const downloadData = () => {
    const url =
      `${base_url}${extension_urls}tissue_plot_csv` +
      `?tissue=${encodeURIComponent(selectedTissue)}` +
      `&cell_type=${encodeURIComponent(selectedCellType)}` +
      `&limit=${encodeURIComponent(topN)}`;
    window.open(url, "_blank");
  };

  /* -- 6. Plotly layout builders ----------------------------------------- */
  const barLayout = (base) => ({
    ...base,
    autosize: true,
    height: 640,
    /* Push title above the modebar by giving it plenty of top margin */
    margin: { t: 130, b: 80, l: 200, r: 80 },
    title: {
      text: `<b>Top ${topN} Most Expressed Kinases</b><br><span style="font-size:13px;color:#64748b">${selectedCellType} \u2022 ${selectedTissue} \u2022 mean expression in non-zero cells</span>`,
      x: 0.5,
      xanchor: "center",
      /* y near 1 = just under the top of the paper; far from modebar which lives at ~0.97 */
      y: 0.97,
      yanchor: "top",
      font: { size: 16, color: "#1e3a5f" },
    },
    xaxis: {
      ...(base?.xaxis || {}),
      title: { text: "Mean Expression (non-zero cells)", font: { size: 13 } },
    },
    yaxis: { ...(base?.yaxis || {}), title: { text: "Kinase", font: { size: 13 } } },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#f0f7ff",
  });

  const heatmapLayout = (base) => ({
    ...base,
    autosize: true,
    margin: {
      t: 130,
      b: base?.margin?.b ?? 80,
      l: base?.margin?.l ?? 160,
      r: base?.margin?.r ?? 80,
    },
    title: {
      text: `<b>Expression Heatmap \u2014 ${selectedTissue}</b><br><span style="font-size:13px;color:#64748b">Mean expression per kinase (row) \u00D7 cell type (column). Darker = higher.</span>`,
      x: 0.5,
      xanchor: "center",
      y: 0.97,
      yanchor: "top",
      font: { size: 16, color: "#1e3a5f" },
    },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#f0f7ff",
  });

  /* -- render ------------------------------------------------------------ */
  if (loadingMeta)
    return <div className="kt-loading">Loading tissue information&hellip;</div>;
  if (error)
    return <div className="kt-loading kt-error">{error}</div>;

  const hasBar     = Boolean(plotData?.bar?.data);
  const hasHeatmap = Boolean(plotData?.heatmap?.data);

  /* Pretty-print tissue name (capitalize, replace underscores) */
  const prettyTissue = selectedTissue
    ? selectedTissue.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : "";

  /* ranked kinases from the bar chart, for the classification table */
  const topKinases = (() => {
    const t = plotData?.bar?.data?.[0];
    if (!t) return [];
    const xArr = t.x || [];
    const yArr = t.y || [];
    // gene names are the non-numeric axis; expression values the numeric one
    const xIsNum = xArr.length > 0 && typeof xArr[0] === "number";
    const names = xIsNum ? yArr : xArr;
    const values = xIsNum ? xArr : yArr;
    const arr = names.map((n, i) => ({ gene: String(n), expr: parseFloat(values[i]) }));
    arr.sort((a, b) => (b.expr || 0) - (a.expr || 0));
    return arr;
  })();
  const thTd = { textAlign: "left", padding: "8px 12px", borderBottom: "1px solid #e6eef3", borderRight: "1px solid #eef3f6" };

  return (
    <div className="kt-container container">
      {/* -- Controls --------------------------------------------------- */}
      <div className="kt-topbar">
        <div className="kt-field">
          <label className="kt-label">Select Tissue</label>
          <select
            value={selectedTissue}
            onChange={(e) => setSelectedTissue(e.target.value)}
            className="kt-select"
          >
            {tissues.map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
              </option>
            ))}
          </select>
        </div>

        {availableCellTypes.length > 0 && (
          <div className="kt-field">
            <label className="kt-label">Select Cell Type</label>
            <select
              value={selectedCellType}
              onChange={(e) => setSelectedCellType(e.target.value)}
              className="kt-select"
            >
              {availableCellTypes.map((ct) => (
                <option key={ct} value={ct}>{ct}</option>
              ))}
            </select>
          </div>
        )}

        <div className="kt-field kt-topn-group">
          <label className="kt-label">Top kinases</label>
          <input
            type="number" min="1" max="200"
            value={topNInput}
            onChange={(e) => setTopNInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && applyTopN()}
            className="kt-topn-input"
          />
          <button type="button" className="kt-topn-btn" onClick={applyTopN}>
            Update
          </button>
        </div>
      </div>

      {/* -- Content ---------------------------------------------------- */}
      <div className="kt-content-area">
        {loading && (
          <div className="kt-loading">Loading interactive plots&hellip;</div>
        )}

        {!loading && (hasBar || hasHeatmap) && (
          <div className="kt-images-container">
            {/* Page heading */}
            <h2 className="kt-tissue-title">
              {prettyTissue} &mdash; {selectedCellType}
            </h2>

            {/* Insight banner */}
            {insight && (
              <div className="kt-insight-banner">
                <span className="kt-insight-icon" aria-hidden="true">&#128161;</span>
                <div>
                  <strong>{insight.headline}</strong>
                  <p>{insight.detail}</p>
                </div>
              </div>
            )}

            {/* Download controls */}
            <div className="kt-download-bar">
              <button
                className="kt-download-btn"
                onClick={() => downloadPlot("bar")}
                disabled={!hasBar}
              >
                Download bar chart (PNG)
              </button>
              <button
                className="kt-download-btn"
                onClick={() => downloadPlot("heatmap")}
                disabled={!hasHeatmap}
              >
                Download heatmap (PNG)
              </button>
              <button className="kt-download-btn" onClick={downloadData}>
                Download data (CSV)
              </button>
            </div>

            {/* Bar chart section */}
            {hasBar && (
              <section className="kt-plot-section">
                <h3 className="kt-plot-heading">
                  Kinase Expression Ranking
                </h3>
                <p className="kt-plot-subheading">
                  Bar length = mean expression among cells that detectably
                  express the kinase. Longer bars indicate higher average
                  transcript level in this cell type. Colour encodes the
                  percentage of cells that express each kinase.
                </p>
                <div className="kt-plot-wrapper">
                  <Plot
                    ref={barRef}
                    data={plotData.bar.data}
                    layout={barLayout(plotData.bar.layout || {})}
                    config={{ responsive: true, displayModeBar: true, displaylogo: false }}
                    style={{ width: "100%", minHeight: 500 }}
                    useResizeHandler
                  />
                </div>
              </section>
            )}

            {/* Heatmap section */}
            {hasHeatmap && (
              <section className="kt-plot-section">
                <h3 className="kt-plot-heading">
                  Expression Heatmap &mdash; All Cell Types in Tissue
                </h3>
                <p className="kt-plot-subheading">
                  Each cell shows mean expression of a kinase (row) in a
                  cell type (column). Darker colour = higher expression.
                  Use this to spot which kinases are enriched in specific
                  cell populations across the whole tissue.
                </p>
                <div className="kt-plot-wrapper">
                  <Plot
                    ref={heatmapRef}
                    data={plotData.heatmap.data}
                    layout={heatmapLayout(plotData.heatmap.layout || {})}
                    config={{ responsive: true, displayModeBar: true, displaylogo: false }}
                    style={{ width: "100%", minHeight: 500 }}
                    useResizeHandler
                  />
                </div>
              </section>
            )}

            {/* Classification & cancer-target table (Reviewer 3.5) */}
            {topKinases.length > 0 && (
              <section className="kt-plot-section">
                <h3 className="kt-plot-heading">Top kinases &mdash; classification &amp; cancer targets</h3>
                <p className="kt-plot-subheading">
                  Manning classification, KPS priority tier, and cancer evidence from two independent sources
                  (IntOGen 2024 driver status and COSMIC somatic-mutation hotspots) for the most-expressed
                  kinases in this context.
                </p>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.9rem", border: "1px solid #cfe0e7" }}>
                    <thead>
                      <tr style={{ background: "#cfeefb", color: "#052934", fontWeight: 700 }}>
                        <th style={thTd}>#</th>
                        <th style={thTd}>Gene</th>
                        <th style={{ ...thTd, textAlign: "right" }}>Mean expr.</th>
                        <th style={thTd} title="Manning kinase group">Group</th>
                        <th style={thTd}>Family</th>
                        <th style={thTd} title="KPS priority tier">KPS Tier</th>
                        <th style={thTd} title="Listed as a driver in the IntOGen 2024 cancer-driver compendium">IntOGen driver</th>
                        <th style={{ ...thTd, textAlign: "right" }} title="Somatic mutations at the single most-mutated residue in COSMIC (recurrent hotspot; e.g. BRAF V600)">COSMIC hotspot</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topKinases.map((k, i) => {
                        const meta = kinaseMeta[k.gene.toUpperCase()] || {};
                        const ca = cancerAnno[k.gene.toUpperCase()] || {};
                        const driver = ca.intogen !== undefined ? ca.intogen : CANCER_DRIVERS.has(k.gene.toUpperCase());
                        const hot = ca.cosmic_hotspot || 0;
                        return (
                          <tr key={k.gene} style={{ background: i % 2 ? "#f7fbfd" : "#fff" }}>
                            <td style={thTd}>{i + 1}</td>
                            <td style={{ ...thTd, fontWeight: 600 }}>
                              <a href={`/results?gene_name=${encodeURIComponent(k.gene)}`} style={{ textDecoration: "none" }}>{k.gene}</a>
                            </td>
                            <td style={{ ...thTd, textAlign: "right" }}>{isNaN(k.expr) ? "-" : k.expr.toFixed(2)}</td>
                            <td style={thTd}>{meta.group || "-"}</td>
                            <td style={thTd}>{meta.family || "-"}</td>
                            <td style={thTd}>{meta.tier ? `Tier ${meta.tier}` : "-"}</td>
                            <td style={thTd}>
                              {driver ? (
                                <span style={{ fontSize: "0.76rem", fontWeight: 600, color: "#a3272d", background: "#fbe4e4", padding: "2px 8px", borderRadius: 10 }}>Yes</span>
                              ) : (
                                <span style={{ color: "#9aa" }}>&mdash;</span>
                              )}
                            </td>
                            <td style={{ ...thTd, textAlign: "right" }}>
                              {hot >= 20 ? (
                                <span style={{ fontWeight: 600, color: hot >= 100 ? "#a3272d" : "#8a4b00" }}>{hot.toLocaleString()}</span>
                              ) : hot > 0 ? (
                                hot
                              ) : (
                                <span style={{ color: "#9aa" }}>&mdash;</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div style={{ fontSize: "0.78rem", color: "#5a6b72", marginTop: 6, lineHeight: 1.5 }}>
                  Group / Family follow the Manning kinase classification. KPS Tier: 1 (high priority) / 2 (emerging) / 3 (exploratory).
                  IntOGen driver = listed as a cancer driver in the IntOGen (2024) compendium.
                  COSMIC hotspot = number of somatic mutations at the single most-mutated residue in COSMIC (a recurrent hotspot, e.g. BRAF V600 ≈ 4,076); a dash means no strong recurrent hotspot. A dash in either column does not imply the kinase lacks a cancer role.
                </div>
              </section>
            )}
          </div>
        )}

        {!loading && !hasBar && !hasHeatmap && !error && (
          <div className="kt-loading">
            No expression data available for this tissue / cell type.
          </div>
        )}
      </div>
    </div>
  );
};

export default KinaseTissue;
