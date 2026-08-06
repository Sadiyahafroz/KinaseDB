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
  const [rawPlotData,     setRawPlotData]     = useState(null);
  const [loading,         setLoading]         = useState(false);
  const [loadingMeta,     setLoadingMeta]     = useState(true);
  const [error,           setError]           = useState(null);
  const [insight,         setInsight]         = useState(null);
  const [kinaseMeta,      setKinaseMeta]      = useState({});
  const [cancerAnno,      setCancerAnno]      = useState({});
  const [signaling,       setSignaling]       = useState({});
  const [tblSort,         setTblSort]         = useState({ col: "pct", asc: false });
  const [showScatter,     setShowScatter]     = useState(true);

  const barRef     = useRef(null);
  const heatmapRef = useRef(null);
  const scatterRef = useRef(null);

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
          if (g) m[g] = { group: r.group || "", family: r.family || "", tier: r.tier_number || r.tier || "", uniprot: r.uniprot_id || "", kinaseType: r.kinase_type || "" };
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

  /* -- Reactome signaling context (pathways), keyed by UniProt accession -- */
  useEffect(() => {
    fetch("/signaling_context.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((j) => setSignaling(j || {}))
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

  /* -- 3. fetch plot data --------------------------------------------------
     Overfetch: request up to 3x the display count (capped at 200) so that,
     after excluding genes with no KPS classification (see plotData memo
     below), there are still enough classified kinases left to show exactly
     topN -- rather than silently showing fewer whenever some of the raw
     top-N-by-expression genes happen to be unclassified. --------------- */
  useEffect(() => {
    if (!selectedTissue || !selectedCellType || loadingMeta) return;
    const go = async () => {
      setLoading(true); setRawPlotData(null); setError(null);
      try {
        const fetchLimit = Math.min(topN * 3, 200);
        const url =
          `${base_url}${extension_urls}tissue_plot` +
          `?tissue=${encodeURIComponent(selectedTissue)}` +
          `&cell_type=${encodeURIComponent(selectedCellType)}` +
          `&limit=${encodeURIComponent(fetchLimit)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Server error ${res.status}`);
        const json = await res.json();
        setRawPlotData(json);
      } catch (e) {
        setError("Failed to load plot: " + e.message);
      } finally {
        setLoading(false);
      }
    };
    go();
  }, [selectedTissue, selectedCellType, loadingMeta, topN]);

  /* Filter the overfetched result down to the first topN genes that have a
     KPS classification, preserving the server's expression-rank order. */
  const plotData = (() => {
    if (!rawPlotData) return null;
    const barTrace = rawPlotData.bar?.data?.[0];
    const heatTrace = rawPlotData.heatmap?.data?.[0];
    if (!barTrace) return rawPlotData;

    const genes = barTrace.x || [];
    const keepIdx = [];
    for (let i = 0; i < genes.length && keepIdx.length < topN; i++) {
      const meta = kinaseMeta[String(genes[i]).toUpperCase()];
      if (meta && meta.tier) keepIdx.push(i);
    }

    const filteredBar = {
      ...rawPlotData.bar,
      data: [{
        ...barTrace,
        x: keepIdx.map((i) => barTrace.x[i]),
        y: keepIdx.map((i) => barTrace.y[i]),
        marker: { ...barTrace.marker, color: keepIdx.map((i) => barTrace.marker.color[i]) },
      }],
    };
    const filteredHeatmap = heatTrace ? {
      ...rawPlotData.heatmap,
      data: [{
        ...heatTrace,
        y: keepIdx.map((i) => heatTrace.y[i]),
        z: keepIdx.map((i) => heatTrace.z[i]),
      }],
    } : rawPlotData.heatmap;

    return { bar: filteredBar, heatmap: filteredHeatmap };
  })();

  useEffect(() => {
    if (plotData?.bar) setInsight(buildInsight(plotData.bar, selectedCellType, selectedTissue));
  }, [plotData, selectedCellType, selectedTissue]);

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
    const ref = type === "bar" ? barRef : type === "scatter" ? scatterRef : heatmapRef;
    if (!ref.current?.el) return;
    const dims = { bar: [1400, 700], scatter: [1200, 800], heatmap: [1200, 900] }[type] || [1200, 800];
    await Plotly.downloadImage(ref.current.el, {
      format: "png",
      width: dims[0],
      height: dims[1],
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
      title: { text: "Kinase", font: { size: 13 } },
    },
    yaxis: { ...(base?.yaxis || {}), title: { text: "Cells expressing (%)", font: { size: 13 } } },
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
    // Server encodes: x = gene names, y = % expressing cells, marker.color = mean expression.
    // Fall back gracefully if the numeric axis ever lands on x instead of y.
    const xIsNum = xArr.length > 0 && typeof xArr[0] === "number";
    const names = xIsNum ? yArr : xArr;
    const pctArr = xIsNum ? xArr : yArr;
    const meanArr = Array.isArray(t.marker?.color) ? t.marker.color : [];
    const rows = names.map((n, i) => {
      const g = String(n);
      const meta = kinaseMeta[g.toUpperCase()] || {};
      const ca = cancerAnno[g.toUpperCase()] || {};
      const sig = (meta.uniprot && signaling[meta.uniprot]) || {};
      // signaling_context.json exists in two schemas; support both:
      //  - flat:   { pathways: "37", top_pathways: "A; B; C" }
      //  - nested: { pathways: { count: 37, top: [{ id, name }] } }
      let nPath = 0, pathList = [];
      if (sig.pathways && typeof sig.pathways === "object") {
        nPath = parseInt(sig.pathways.count, 10) || 0;
        pathList = (sig.pathways.top || []).map((p) => p.name).filter(Boolean);
      } else {
        nPath = parseInt(sig.pathways, 10) || 0;
        const topP = String(sig.top_pathways || "").trim();
        pathList = topP ? topP.split(";").map((s) => s.trim()).filter(Boolean) : [];
      }
      // Functional pathway category (Reviewer 3.5b): the Reactome top-level system this kinase
      // participates in most -- e.g. Metabolism, Cell Cycle, Signal Transduction. Same "systems"
      // data already shown as "Pathway position" on the entry page, just surfaced here for
      // grouping/filtering; not a new or fabricated categorisation.
      const systems = (sig.pathways && typeof sig.pathways === "object" && sig.pathways.systems) || [];
      const topSystem = systems.length
        ? [...systems].sort((a, b) => (b.n || 0) - (a.n || 0))[0].name
        : "";
      return {
        gene: g,
        expr: meanArr.length ? parseFloat(meanArr[i]) : NaN,
        pct: parseFloat(pctArr[i]),
        group: meta.group || "", family: meta.family || "", tier: meta.tier || "", kinaseType: meta.kinaseType || "",
        driver: ca.intogen !== undefined ? ca.intogen : CANCER_DRIVERS.has(g.toUpperCase()),
        hot: ca.cosmic_hotspot || 0,
        nPath,
        pathways: pathList,
        pathwayCategory: topSystem,
      };
    });
    // Genes with no KPS classification are already excluded upstream (see the
    // plotData memo, which overfetches and trims to topN classified genes),
    // so every row here is guaranteed to have a real tier.
    const dir = tblSort.asc ? 1 : -1;
    rows.sort((a, b) => {
      const av = a[tblSort.col], bv = b[tblSort.col];
      if (typeof av === "string" || typeof bv === "string") return dir * String(av).localeCompare(String(bv));
      return dir * ((av || 0) - (bv || 0));
    });
    return rows;
  })();

  /* -- 2D scatter (Reviewer 3.5c): breadth (% expressing) vs magnitude (mean expr) --
     One point per kinase, coloured by KPS priority tier so reviewers can see, e.g.,
     kinases expressed in many cells but at low level vs. few cells at high level.   */
  const scatterData = (() => {
    if (!topKinases.length) return null;
    // topKinases already excludes genes with no KPS tier (see filter above),
    // so only bands 1-3 are ever populated here.
    const tierStyle = {
      "1": { name: "Higher priority",      color: "#d1495b" },
      "2": { name: "Intermediate priority", color: "#e8842c" },
      "3": { name: "Lower priority",        color: "#2e86ab" },
    };
    // label only the most notable points (top 6 by mean expression) to avoid clutter
    const labelSet = new Set(
      [...topKinases].filter((k) => !isNaN(k.expr)).sort((a, b) => b.expr - a.expr).slice(0, 6).map((k) => k.gene)
    );
    const groups = {};
    topKinases.forEach((k) => {
      if (isNaN(k.expr) || isNaN(k.pct)) return;
      const key = ["1", "2", "3"].includes(String(k.tier)) ? String(k.tier) : "";
      (groups[key] ||= []).push(k);
    });
    return ["1", "2", "3"].filter((key) => groups[key]?.length).map((key) => {
      const pts = groups[key];
      return {
        type: "scatter",
        mode: "markers+text",
        name: tierStyle[key].name,
        x: pts.map((k) => k.expr),
        y: pts.map((k) => k.pct),
        text: pts.map((k) => (labelSet.has(k.gene) ? k.gene : "")),
        textposition: "top center",
        textfont: { size: 10, color: "#334" },
        customdata: pts.map((k) => [k.gene, k.tier ? `Tier ${k.tier}` : "Unclassified"]),
        hovertemplate:
          "<b>%{customdata[0]}</b><br>Mean expr: %{x:.2f}<br>%% expressing: %{y:.1f}%%<br>%{customdata[1]}<extra></extra>",
        marker: { size: 10, color: tierStyle[key].color, opacity: 0.82, line: { width: 0.5, color: "#fff" } },
      };
    });
  })();

  const scatterLayout = {
    autosize: true,
    height: 560,
    margin: { t: 120, b: 70, l: 80, r: 40 },
    title: {
      text: `<b>Expression breadth vs. magnitude</b><br><span style="font-size:13px;color:#64748b">${selectedCellType} • ${prettyTissue} • each point is one kinase</span>`,
      x: 0.5, xanchor: "center", y: 0.97, yanchor: "top",
      font: { size: 16, color: "#1e3a5f" },
    },
    xaxis: { title: { text: "Mean expression (log2, non-zero cells)", font: { size: 13 } }, zeroline: false, gridcolor: "#e6eef3" },
    yaxis: { title: { text: "% of cells expressing", font: { size: 13 } }, zeroline: false, gridcolor: "#e6eef3" },
    legend: { orientation: "h", y: -0.18, x: 0.5, xanchor: "center" },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#f8fbfe",
    hovermode: "closest",
  };

  const thTd = { textAlign: "left", padding: "8px 12px", borderBottom: "1px solid #e6eef3", borderRight: "1px solid #eef3f6" };
  // clickable sortable header; string columns default A->Z, numeric default high->low
  const sortableTh = (col, label, extra, tip) => (
    <th
      title={tip}
      onClick={() => setTblSort((s) => ({ col, asc: s.col === col ? !s.asc : ["gene", "kinaseType", "pathwayCategory", "group", "family"].includes(col) }))}
      style={{ ...thTd, cursor: "pointer", userSelect: "none", ...(extra || {}) }}
    >
      {label}{tblSort.col === col ? (tblSort.asc ? " ▲" : " ▼") : " ⇅"}
    </th>
  );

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

            {/* 2D scatter: breadth vs magnitude (Reviewer 3.5c) */}
            {scatterData && scatterData.length > 0 && (
              <section className="kt-plot-section">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <h3 className="kt-plot-heading" style={{ margin: 0 }}>Expression scatter &mdash; breadth vs. magnitude</h3>
                  <div style={{ display: "flex", gap: 8 }}>
                    {showScatter && (
                      <button className="kt-download-btn" onClick={() => downloadPlot("scatter")}>
                        Download scatter (PNG)
                      </button>
                    )}
                    <button className="kt-download-btn" onClick={() => setShowScatter((v) => !v)}>
                      {showScatter ? "Hide scatter" : "Show scatter"}
                    </button>
                  </div>
                </div>
                <p className="kt-plot-subheading">
                  Each point is one of the top kinases, plotted by how <em>broadly</em> it is expressed
                  (% of cells, y-axis) against how <em>strongly</em> it is expressed where detected
                  (mean expression, x-axis). Points are coloured by KPS priority tier. Kinases in the
                  upper-right are both widely and highly expressed in this cell type; the top six by mean
                  expression are labelled.
                </p>
                {showScatter && (
                  <div className="kt-plot-wrapper">
                    <Plot
                      ref={scatterRef}
                      data={scatterData}
                      layout={scatterLayout}
                      config={{ responsive: true, displayModeBar: true, displaylogo: false }}
                      style={{ width: "100%", minHeight: 520 }}
                      useResizeHandler
                    />
                  </div>
                )}
              </section>
            )}

            {/* Classification & cancer-target table (Reviewer 3.5) */}
            {topKinases.length > 0 && (
              <section className="kt-plot-section">
                <h3 className="kt-plot-heading">Top kinases &mdash; classification &amp; cancer targets</h3>
                <p className="kt-plot-subheading">
                  Manning classification, KPS priority tier, and cancer evidence from two independent sources
                  (IntOGen 2024 driver status and COSMIC somatic-mutation hotspots) for the most-expressed
                  kinases in this context. <em>Click any column header to sort — e.g. by Group or Family to
                  cluster related kinases together.</em>
                </p>
                <div
                  style={{
                    background: "#f7fbfd",
                    border: "1px solid #dbe6ec",
                    borderRadius: 8,
                    padding: "10px 14px",
                    margin: "6px 0 12px",
                    fontSize: "0.8rem",
                    color: "#3a4b52",
                  }}
                >
                  <strong style={{ color: "#0b4a63" }}>What each column means:</strong>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18, columns: "2 260px", columnGap: 24 }}>
                    <li><strong>% expr.</strong> — percentage of cells of this type that detectably express the kinase.</li>
                    <li><strong>Mean expr.</strong> — mean expression (log2) among cells that express the kinase.</li>
                    <li><strong>Kinase type</strong> — Tyrosine / Serine-Threonine / Lipid kinase, from the UniProt recommended name and Manning classification.</li>
                    <li><strong>Pathway category</strong> — the Reactome top-level system (e.g. Metabolism, Cell Cycle, Signal Transduction) this kinase participates in most.</li>
                    <li><strong>Group</strong> — Manning kinase group (e.g. TK, CMGC, CAMK).</li>
                    <li><strong>Family</strong> — Manning kinase family within that group.</li>
                    <li><strong>KPS Tier</strong> — percentile-based priority band (Higher priority = top 10%, Intermediate = 50th–90th percentile, Lower priority = below median).</li>
                    <li><strong>Related pathways</strong> — number of Reactome pathways this kinase participates in; hover a cell for the top pathways.</li>
                    <li><strong>IntOGen driver</strong> — whether the kinase is a cancer driver in the IntOGen 2024 compendium.</li>
                    <li><strong>COSMIC hotspot</strong> — somatic mutation count at the single most-mutated residue in COSMIC (e.g. BRAF V600).</li>
                  </ul>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.9rem", border: "1px solid #cfe0e7" }}>
                    <thead>
                      <tr style={{ background: "#cfeefb", color: "#052934", fontWeight: 700 }}>
                        <th style={thTd}>#</th>
                        {sortableTh("gene", "Gene")}
                        {sortableTh("pct", "% expr.", { textAlign: "right" }, "Percentage of cells of this type that detectably express the kinase")}
                        {sortableTh("expr", "Mean expr.", { textAlign: "right" }, "Mean expression (log2) among cells that express the kinase")}
                        {sortableTh("kinaseType", "Kinase type", null, "Tyrosine / Serine-Threonine / Lipid kinase, from the UniProt recommended name and Manning classification — click to group by")}
                        {sortableTh("pathwayCategory", "Pathway category", null, "The Reactome top-level system this kinase participates in most (e.g. Metabolism, Cell Cycle, Signal Transduction) — click to group by")}
                        {sortableTh("group", "Group", null, "Manning kinase group — click to group by")}
                        {sortableTh("family", "Family", null, "Kinase family — click to group by")}
                        {sortableTh("tier", "KPS Tier", null, "KPS priority tier")}
                        {sortableTh("nPath", "Related pathways", { textAlign: "left" }, "Number of Reactome pathways this kinase participates in; hover a cell for the top pathways")}
                        {sortableTh("driver", "IntOGen driver", null, "Cancer driver in the IntOGen 2024 compendium")}
                        {sortableTh("hot", "COSMIC hotspot", { textAlign: "right" }, "Somatic mutations at the single most-mutated residue in COSMIC (e.g. BRAF V600)")}
                      </tr>
                    </thead>
                    <tbody>
                      {topKinases.map((k, i) => {
                        const driver = k.driver;
                        const hot = k.hot;
                        return (
                          <tr key={k.gene} style={{ background: i % 2 ? "#f7fbfd" : "#fff" }}>
                            <td style={thTd}>{i + 1}</td>
                            <td style={{ ...thTd, fontWeight: 600 }}>
                              <a href={`/results?gene_name=${encodeURIComponent(k.gene)}`} style={{ textDecoration: "none" }}>{k.gene}</a>
                            </td>
                            <td style={{ ...thTd, textAlign: "right" }}>{isNaN(k.pct) ? "-" : `${k.pct.toFixed(1)}%`}</td>
                            <td style={{ ...thTd, textAlign: "right" }}>{isNaN(k.expr) ? "-" : k.expr.toFixed(2)}</td>
                            <td style={thTd}>{k.kinaseType || "-"}</td>
                            <td style={thTd}>{k.pathwayCategory || "-"}</td>
                            <td style={thTd}>{k.group || "-"}</td>
                            <td style={thTd}>{k.family || "-"}</td>
                            <td style={thTd}>{k.tier ? `Tier ${k.tier}` : "-"}</td>
                            <td style={{ ...thTd, maxWidth: 280 }}>
                              {k.nPath > 0 ? (
                                <span title={k.pathways.join("\n")}>
                                  <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "#0b5563", background: "#d7f0f7", padding: "1px 7px", borderRadius: 10, marginRight: 6 }}>{k.nPath}</span>
                                  <span style={{ color: "#456", fontSize: "0.82rem" }}>
                                    {k.pathways.slice(0, 2).join("; ")}
                                    {k.pathways.length > 2 ? ` +${k.pathways.length - 2} more` : ""}
                                  </span>
                                </span>
                              ) : (
                                <span style={{ color: "#9aa" }}>&mdash;</span>
                              )}
                            </td>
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
                  Group / Family follow the Manning kinase classification. KPS Tier: Higher priority (top 10%) / Intermediate priority (50th-90th percentile) / Lower priority (below median).
                  Related pathways = number of Reactome pathways the kinase participates in (hover to see the top pathways).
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
