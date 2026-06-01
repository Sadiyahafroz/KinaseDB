import React, { useEffect, useState, useRef } from "react";
import { base_url, extension_urls } from "../config/urls.js";
import Plot from "react-plotly.js";
import Plotly from "plotly.js-dist-min";

const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

/* ------------------------------------------------------------------ theme */
const T = {
  bg:          "#f4f7fb",
  panel:       "#ffffff",
  panelSoft:   "#eef3fa",
  panelBorder: "#c8d9ef",
  axis:        "#1e3a5f",
  grid:        "#d0e2f5",
  text:        "#15314f",
  title:       "#0f2b48",
  accent:      "#2563eb",
  accentDark:  "#1d4ed8",
  success:     "#059669",
};

/* ---------------------------------------------------- responsive font helper */
const clamp = (min, mid, max) => ({
  fontSize: `clamp(${min}px, ${mid}vw, ${max}px)`,
});

/* ----------------------------------------- insight-sentence builders */
function buildCentricInsight(data, geneName) {
  if (!data?.length) return null;
  const sorted = [...data].sort((a, b) => b.meanExpression - a.meanExpression);
  const top = sorted[0];
  const maxPct = Math.max(...data.map((d) => d.pctExpressing));
  const topPct = data.find((d) => d.pctExpressing === maxPct);
  return {
    headline: `${geneName} expression across ${data.length} tissue\u2013cell-type combinations.`,
    detail:
      `Highest mean expression: ${top.tissue} / ${top.cellType} ` +
      `(mean = ${top.meanExpression.toFixed(2)}). ` +
      `Highest proportion of expressing cells: ${topPct.tissue} / ${topPct.cellType} ` +
      `(${topPct.pctExpressing.toFixed(1)}%). ` +
      `Each dot represents one cell population; dot size scales with % of cells expressing the kinase.`,
  };
}

function buildHeatmapInsight(rawData, geneName) {
  if (!rawData?.length) return null;
  const top = [...rawData].sort(
    (a, b) => parseFloat(b.mean_expression) - parseFloat(a.mean_expression)
  )[0];
  const uniqueTissues  = new Set(rawData.map((d) => d.tissue)).size;
  const uniqueCellType = new Set(rawData.map((d) => d.cell_type)).size;
  return {
    headline: `${geneName} expression heatmap across ${uniqueTissues} tissues and ${uniqueCellType} cell types.`,
    detail:
      `Highest expression: ${top.tissue} / ${top.cell_type} ` +
      `(mean = ${parseFloat(top.mean_expression).toFixed(2)}). ` +
      `Darker squares indicate higher average transcript levels. ` +
      `Empty squares (zero) mean the kinase was not detected in that tissue\u2013cell-type combination.`,
  };
}

/* ================================================================ component */
const KinasePlot = ({ geneName }) => {
  const [rawData,    setRawData]    = useState([]);
  const [plotData,   setPlotData]   = useState({ centricPlot: null, expressionPlot: null });
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);
  const [centricInsight,  setCentricInsight]  = useState(null);
  const [heatmapInsight,  setHeatmapInsight]  = useState(null);

  /* per-plot download-data state */
  const [dlScatter,  setDlScatter]  = useState(false);
  const [dlHeatmap,  setDlHeatmap]  = useState(false);

  const scatterRef = useRef(null);
  const heatRef    = useRef(null);

  /* -------------------------------------------------------------- fetch */
  useEffect(() => {
    if (!geneName) { setLoading(false); return; }

    const fetchPlotData = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `${base_url}${extension_urls}kinase-profile-json/${geneName}`
        );
        if (!res.ok) throw new Error(`Failed to fetch: ${res.statusText}`);
        const json = await res.json();

        if (!json.data || !Array.isArray(json.data))
          throw new Error("Invalid data format from API");

        setRawData(json.data);

        /* ---- scatter (centric) ------------------------------------ */
        const bubbleData = json.data.map((d) => ({
          tissue:         d.tissue,
          cellType:       d.cell_type,
          meanExpression: parseFloat(d.mean_expression),
          pctExpressing:  parseFloat(d.pct_expressing),
        }));

        // Teal-to-indigo: science-friendly, colourblind-safe
        const scatterColorscale = [
          [0,   "#f0fdfa"],
          [0.2, "#99f6e4"],
          [0.5, "#2dd4bf"],
          [0.75,"#0d9488"],
          [1,   "#134e4a"],
        ];

        const centricPlot = {
          data: [{
            x:    bubbleData.map((d) => d.pctExpressing),
            y:    bubbleData.map((d) => d.meanExpression),
            mode: "markers",
            marker: {
              size:      bubbleData.map((d) => Math.max(10, d.pctExpressing / 1.5)),
              color:     bubbleData.map((d) => d.meanExpression),
              colorscale: scatterColorscale,
              showscale: true,
              colorbar: {
                title:    { text: "Mean\nExpression", font: { color: T.text, size: 11 } },
                tickfont: { color: T.text, size: 10 },
                len: 0.7, thickness: 14,
              },
              line: { width: 0.8, color: "rgba(255,255,255,0.6)" },
              opacity: 0.9,
            },
            text: bubbleData.map(
              (d) =>
                `<b>${d.tissue} | ${d.cellType}</b><br>` +
                `Mean expr: ${d.meanExpression.toFixed(2)}<br>` +
                `% expressing: ${d.pctExpressing.toFixed(1)}%`
            ),
            hovertemplate: "%{text}<extra></extra>",
          }],
          layout: {
            title: {
              text:
                `<b>Expression Profile for ${geneName}</b><br>` +
                `<span style="font-size:12px;color:#64748b">` +
                `Each dot = one tissue\u2013cell-type combination. ` +
                `Size = % expressing. Colour = mean expression.</span>`,
              x: 0.5, xanchor: "center",
              y: 0.97, yanchor: "top",
              font: { color: T.title, size: 16, family: "Inter, Segoe UI, sans-serif" },
            },
            font:          { family: "Inter, Segoe UI, sans-serif", color: T.text, size: 12 },
            paper_bgcolor: T.panel,
            plot_bgcolor:  T.bg,
            xaxis: {
              title: { text: "Percent Expressing (%)", font: { color: T.axis, size: 13 } },
              showgrid: true, gridcolor: T.grid,
              showline: true, linecolor: T.axis, linewidth: 1.5,
              zeroline: true, zerolinecolor: "#a3c4de",
              ticks: "outside", tickcolor: T.axis, tickfont: { color: T.axis, size: 11 },
            },
            yaxis: {
              title: { text: "Mean Expression Level", font: { color: T.axis, size: 13 } },
              showgrid: true, gridcolor: T.grid,
              showline: true, linecolor: T.axis, linewidth: 1.5,
              zeroline: true, zerolinecolor: "#a3c4de",
              ticks: "outside", tickcolor: T.axis, tickfont: { color: T.axis, size: 11 },
            },
            margin: { l: 80, r: 60, t: 130, b: 70 },
            height: 480,
            showlegend: false,
          },
        };

        /* ---- heatmap ---------------------------------------------- */
        const tissues   = [...new Set(json.data.map((d) => d.tissue))];
        const cellTypes = [...new Set(json.data.map((d) => d.cell_type))];
        const leftMargin = Math.min(
          300,
          Math.max(160, cellTypes.reduce((m, l) => Math.max(m, String(l).length), 0) * 7)
        );

        const heatZ = cellTypes.map((ct) =>
          tissues.map((t) => {
            const rec = json.data.find((d) => d.tissue === t && d.cell_type === ct);
            return rec ? parseFloat(rec.mean_expression) : 0;
          })
        );

        // Warm amber-to-crimson palette for heatmap
        const heatColorscale = [
          [0,   "#fff7ed"],
          [0.2, "#fed7aa"],
          [0.45,"#fb923c"],
          [0.7, "#dc2626"],
          [1,   "#7f1d1d"],
        ];

        const expressionPlot = {
          data: [{
            z: heatZ, x: tissues, y: cellTypes,
            type: "heatmap",
            colorscale: heatColorscale,
            hovertemplate:
              "Tissue: %{x}<br>Cell Type: %{y}<br>Mean Expression: %{z:.2f}<extra></extra>",
            xgap: 2, ygap: 2,
            colorbar: {
              title:    { text: "Mean\nExpression", font: { color: T.text, size: 11 } },
              tickfont: { color: T.text, size: 10 },
              len: 0.7, thickness: 14,
            },
          }],
          layout: {
            title: {
              text:
                `<b>Gene Expression Heatmap for ${geneName}</b><br>` +
                `<span style="font-size:12px;color:#64748b">` +
                `Mean expression by tissue (columns) and cell type (rows). Darker = higher expression.</span>`,
              x: 0.5, xanchor: "center",
              y: 0.97, yanchor: "top",
              font: { color: T.title, size: 16, family: "Inter, Segoe UI, sans-serif" },
            },
            font:          { family: "Inter, Segoe UI, sans-serif", color: T.text, size: 12 },
            paper_bgcolor: T.panel,
            plot_bgcolor:  T.bg,
            xaxis: {
              title: { text: "Tissue", font: { color: T.axis, size: 13 } },
              showgrid: true, gridcolor: T.grid,
              showline: true, linecolor: T.axis, linewidth: 1.5,
              ticks: "outside", tickcolor: T.axis, tickfont: { color: T.axis, size: 11 },
              tickangle: -35, automargin: true,
            },
            yaxis: {
              title: { text: "Cell Type", font: { color: T.axis, size: 13 } },
              showgrid: true, gridcolor: T.grid,
              showline: true, linecolor: T.axis, linewidth: 1.5,
              ticks: "outside", tickcolor: T.axis, tickfont: { color: T.axis, size: 11 },
              automargin: true,
            },
            margin: { l: leftMargin, r: 50, t: 130, b: 130 },
            height: Math.max(420, cellTypes.length * 28 + 230),
          },
        };

        setPlotData({ centricPlot, expressionPlot });
        setCentricInsight(buildCentricInsight(bubbleData, geneName));
        setHeatmapInsight(buildHeatmapInsight(json.data, geneName));
      } catch (err) {
        setError(err.message || "Failed to load plot data");
        setPlotData({ centricPlot: null, expressionPlot: null });
      } finally {
        setLoading(false);
      }
    };

    fetchPlotData();
  }, [geneName]);

  /* ------------------------------------------------- download helpers */
  function getFilenameFromResponse(response, fallback) {
    const d = response.headers.get("content-disposition") || "";
    const m = d.match(/filename\*?=(?:UTF-8'')?([^;"\\n]+)/i);
    try { return m ? decodeURIComponent(m[1].replace(/"/g, "")) : fallback; }
    catch { return fallback; }
  }

  async function downloadGraphFile(kind) {
    const ep  = kind === "expression" ? "kinase-expression" : "kinase-centric";
    const url = `${API_BASE}/download/${ep}/${encodeURIComponent(geneName)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    const blob = await res.blob();
    const a    = document.createElement("a");
    a.href     = URL.createObjectURL(blob);
    a.download = getFilenameFromResponse(res, `${geneName}_${kind}.json`);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
  }

  /** Download data for one specific plot kind ("centric" | "expression") */
  async function handleDownloadData(kind) {
    const setter = kind === "centric" ? setDlScatter : setDlHeatmap;
    setter(true);
    try {
      await downloadGraphFile(kind);
    } catch (err) {
      alert(err.message || "Download failed.");
    } finally {
      setter(false);
    }
  }

  /** Export a Plotly chart as PNG */
  async function downloadPlotAsPng(ref, filename) {
    if (!ref.current?.el) return;
    await Plotly.downloadImage(ref.current.el, {
      format: "png", width: 1400, height: 700, filename,
    });
  }

  /** Export a Plotly chart as SVG */
  async function downloadPlotAsSvg(ref, filename) {
    if (!ref.current?.el) return;
    await Plotly.downloadImage(ref.current.el, {
      format: "svg", filename,
    });
  }

  /* ------------------------------------------------- early returns */
  if (!geneName)
    return (
      <p style={{ textAlign: "center", color: "#666", padding: 32 }}>
        No gene name provided.
      </p>
    );

  if (loading)
    return (
      <p style={{ textAlign: "center", color: T.accent, padding: 32, ...clamp(14, 1.4, 18) }}>
        Loading plots for {geneName}\u2026
      </p>
    );

  if (error)
    return (
      <p style={{ textAlign: "center", color: "#dc2626", padding: 32, ...clamp(14, 1.4, 18) }}>
        {error}
      </p>
    );

  if (!plotData.centricPlot && !plotData.expressionPlot)
    return (
      <p style={{ textAlign: "center", color: "#666", padding: 32 }}>
        No plots available for {geneName}.
      </p>
    );

  /* ------------------------------------------------- sub-components */
  const card = {
    background:   T.panel,
    borderRadius: 14,
    padding:      "clamp(14px, 2vw, 24px)",
    border:       `1px solid ${T.panelBorder}`,
    boxShadow:    "0 2px 12px rgba(15,43,72,0.06)",
  };

  const InsightBanner = ({ data }) =>
    data ? (
      <div style={{
        display: "flex", alignItems: "flex-start", gap: 12,
        background: "linear-gradient(135deg, #ecfdf5, #eff6ff)",
        borderLeft: "5px solid #10b981", borderRadius: 10,
        padding: "12px 16px", marginBottom: 18,
      }}>
        {/* Lightning bolt — plain HTML entity, no emoji */}
        <span style={{ fontSize: 20, lineHeight: 1.3, flexShrink: 0, color: "#f59e0b" }}>
          &#9889;
        </span>
        <div>
          <strong style={{
            display: "block", color: "#065f46",
            ...clamp(13, 1.2, 15), marginBottom: 3,
          }}>
            {data.headline}
          </strong>
          <span style={{ color: "#334155", ...clamp(12, 1.1, 13.5), lineHeight: 1.55 }}>
            {data.detail}
          </span>
        </div>
      </div>
    ) : null;

  const SectionHead = ({ title, subtitle }) => (
    <div style={{ marginBottom: 12 }}>
      <h4 style={{ color: T.title, fontWeight: 700, margin: "0 0 4px", ...clamp(14, 1.5, 18) }}>
        {title}
      </h4>
      <p style={{ color: "#64748b", margin: 0, ...clamp(11, 1.1, 13), lineHeight: 1.55 }}>
        {subtitle}
      </p>
    </div>
  );

  const PlotBox = ({ children }) => (
    <div style={{
      border: `1px solid ${T.panelBorder}`, borderRadius: 10,
      overflow: "hidden", background: T.bg,
    }}>
      {children}
    </div>
  );

  /* ---- Download-button bar shown beside each plot ---- */
  const DownloadBar = ({ plotRef, baseName, kind, isDownloading, onDownloadData }) => (
    <div style={{
      display: "flex", justifyContent: "flex-end",
      gap: 8, marginBottom: 10, flexWrap: "wrap",
    }}>
      {/* PNG export */}
      <Btn
        onClick={() => downloadPlotAsPng(plotRef, baseName)}
        title="Download PNG"
      >
        &#8659; PNG
      </Btn>

      {/* SVG export */}
      <Btn
        onClick={() => downloadPlotAsSvg(plotRef, baseName)}
        title="Download SVG"
        accent="#7c3aed"
      >
        &#8659; SVG
      </Btn>

      {/* Raw data download */}
      <Btn
        onClick={onDownloadData}
        disabled={isDownloading}
        title={isDownloading ? "Downloading\u2026" : "Download data (JSON)"}
        accent={T.success}
      >
        {isDownloading ? "Downloading\u2026" : "\u21af Data (JSON)"}
      </Btn>
    </div>
  );

  /* ------------------------------------------------- render */
  return (
    <div style={{
      background: "linear-gradient(160deg, #f7fbff 0%, #edf4ff 55%, #f6fbff 100%)",
      borderRadius: 16,
      padding:     "clamp(16px, 2vw, 28px)",
      boxShadow:   "0 10px 32px rgba(15,43,72,0.09)",
      border:      `1px solid ${T.panelBorder}`,
      maxWidth:    "clamp(300px, 90vw, 1300px)",
      margin:      "0 auto",
    }}>
      {/* Page heading */}
      <h3 style={{
        color: T.title, fontWeight: 700, textAlign: "center",
        marginBottom: "clamp(10px, 2vw, 20px)", ...clamp(18, 2, 26),
      }}>
        Kinase Expression Analysis &mdash; {geneName}
      </h3>

      <div style={{ display: "flex", flexDirection: "column", gap: "clamp(20px, 3vw, 36px)" }}>

        {/* ------------ SCATTER PLOT ------------ */}
        {plotData.centricPlot && (
          <div style={card}>
            <SectionHead
              title="Kinase-centric Expression Profile"
              subtitle={
                "Each dot represents one tissue\u2013cell-type combination. " +
                "Dot size scales with the percentage of cells that express the kinase; " +
                "dot colour encodes mean expression level. " +
                "Use this to identify where the kinase is most broadly and most strongly expressed."
              }
            />
            <InsightBanner data={centricInsight} />
            <DownloadBar
              plotRef={scatterRef}
              baseName={`${geneName}_expression_profile`}
              kind="centric"
              isDownloading={dlScatter}
              onDownloadData={() => handleDownloadData("centric")}
            />
            <PlotBox>
              <Plot
                ref={scatterRef}
                data={plotData.centricPlot.data}
                layout={{ ...plotData.centricPlot.layout, autosize: true }}
                config={{ responsive: true, displayModeBar: true, displaylogo: false }}
                style={{ width: "100%" }}
                useResizeHandler
              />
            </PlotBox>
          </div>
        )}

        {/* ------------ HEATMAP ------------ */}
        {plotData.expressionPlot && (
          <div style={card}>
            <SectionHead
              title="Expression Analysis \u2014 Tissue & Cell-Type Heatmap"
              subtitle={
                "Rows = cell types, columns = tissues. " +
                "Colour intensity shows mean expression in cells that detectably express the kinase. " +
                "Blank cells mean no expression was detected in that combination. " +
                "Use this to spot tissue-enriched and cell-type-specific expression patterns."
              }
            />
            <InsightBanner data={heatmapInsight} />
            <DownloadBar
              plotRef={heatRef}
              baseName={`${geneName}_expression_heatmap`}
              kind="expression"
              isDownloading={dlHeatmap}
              onDownloadData={() => handleDownloadData("expression")}
            />
            <PlotBox>
              <Plot
                ref={heatRef}
                data={plotData.expressionPlot.data}
                layout={{ ...plotData.expressionPlot.layout, autosize: true }}
                config={{ responsive: true, displayModeBar: true, displaylogo: false }}
                style={{ width: "100%" }}
                useResizeHandler
              />
            </PlotBox>
          </div>
        )}
      </div>
    </div>
  );
};

/* ========================================================= Btn helper */
/**
 * A minimal reusable button that avoids the onMouseOver/onMouseOut
 * direct style mutation pattern (which was fragile on re-renders).
 * Uses a CSS-class-free approach with a :hover workaround via a
 * wrapping <style> tag injected once.
 */
const Btn = ({ children, onClick, disabled = false, title, accent }) => {
  const color = accent || "#2563eb";
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      title={title}
      style={{
        color:        disabled ? "#94a3b8" : color,
        background:   "#ffffff",
        fontWeight:   600,
        padding:      "7px 16px",
        border:       `1.5px solid ${disabled ? "#cbd5e1" : color}`,
        borderRadius: 8,
        cursor:       disabled ? "not-allowed" : "pointer",
        fontSize:     13,
        lineHeight:   1.4,
        transition:   "background 0.16s, color 0.16s, border-color 0.16s",
        // Hover is achieved with onPointerEnter / onPointerLeave
        // to avoid the broken onMouseOver pattern from the original.
      }}
      onPointerEnter={(e) => {
        if (disabled) return;
        e.currentTarget.style.background = color;
        e.currentTarget.style.color      = "#ffffff";
      }}
      onPointerLeave={(e) => {
        e.currentTarget.style.background = "#ffffff";
        e.currentTarget.style.color      = disabled ? "#94a3b8" : color;
      }}
    >
      {children}
    </button>
  );
};

export default KinasePlot;
