import React, { useEffect, useState } from "react";
import Plot from "react-plotly.js";

// Base URL for API calls:
// - If VITE_API_HOST is set, use it
// - Otherwise use relative /api so proxy can forward correctly
const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

const smallButtonStyle = {
  fontSize: 12,
  padding: "4px 8px",
  borderRadius: 6,
  border: "1px solid #d0d7de",
  background: "#fff",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 4
};

// Download icon (same style as MSP)
const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden>
    <path d="M12 16l4-4h-3V4h-2v8H8l4 4z" />
    <path d="M5 20h14v2H5z" />
  </svg>
);

function downloadCSV(rows, filename) {
  if (!rows.length) return;
  const header = Object.keys(rows[0]).join(",");
  const body = rows.map(r => Object.values(r).join(",")).join("\n");
  const blob = new Blob([header + "\n" + body], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

export default function CosmicLollipopPanel({ uniprot }) {
  const [summary, setSummary] = useState(null);
  const [residues, setResidues] = useState([]);

  useEffect(() => {
    if (!uniprot) return;
    Promise.all([
      fetch(`${API_BASE}/cosmic/${uniprot}/summary`),
      fetch(`${API_BASE}/cosmic/${uniprot}/residues`)
    ]).then(async ([s, r]) => {
      if (s.ok) setSummary((await s.json()).summary);
      if (r.ok) setResidues((await r.json()).residues || []);
    });
  }, [uniprot]);

  if (!summary || !residues.length) return null;

  const cleaned = residues
    .filter(r => +r.total_mutation_count > 0)
    .map(r => ({
      x: +r.resnum,
      y: +r.total_mutation_count
    }))
    .sort((a, b) => b.y - a.y);

  const top5 = cleaned.slice(0, 5);
  const least5 = cleaned.slice(-5);
  const rest = cleaned.slice(5, -5);

  const group = (data, color, name) => ([
    {
      x: data.flatMap(d => [d.x, d.x, null]),
      y: data.flatMap(d => [0, d.y, null]),
      mode: "lines",
      line: { color, width: 1.4 },
      hoverinfo: "skip",
      showlegend: false
    },
    {
      x: data.map(d => d.x),
      y: data.map(d => d.y),
      mode: "markers",
      marker: { color, size: 7 },
      name
    }
  ]);

  return (
    <div style={{ marginTop: 28 }}>
      <h2 style={{ color: "#1565a5", fontWeight: 700 }}>
        COSMIC mutation landscape
      </h2>

      {/* Description */}
      <div style={{ fontSize: 13, color: "#444", maxWidth: 900, marginBottom: 8 }}>
        This plot summarizes somatic mutations reported by the <b>COSMIC</b> database
        across the protein sequence. Each vertical stem represents a residue with
        at least one observed cancer-associated mutation, and the height corresponds
        to the total number of mutation events aggregated across tumor samples.
        Residues are grouped by mutation frequency.
      </div>

      {/* Summary box */}
      <div
        style={{
          background: "#fff7ec",
          border: "1px solid #f3e2c3",
          borderRadius: 10,
          padding: 12,
          marginBottom: 8
        }}
      >
        <b>Total mutations:</b> {summary.total_mutation_count}<br />
        <b># mutated residues:</b> {summary.n_mutated_residues}<br />
        <b>Max at residue:</b> {summary.max_residue_mutation_count} (res{" "}
        {summary.max_residue_index})
      </div>

      {/* Interaction hint ONLY */}
      <div style={{ fontSize: 13, marginBottom: 4 }}>
        <span style={{ marginLeft: 10, fontStyle: "italic", color: "#666" }}>
          (click legend items to show / hide residue groups)
        </span>
      </div>

      {/* Download buttons */}
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          gap: 8,
          marginBottom: 4
        }}
      >
        <button
          onClick={() => downloadCSV(cleaned, `cosmic_${uniprot}.csv`)}
          style={smallButtonStyle}
          title="Download CSV"
        >
          <DownloadIcon /> CSV
        </button>

        <button
          onClick={() =>
            window.Plotly.downloadImage("cosmic_plot", { format: "svg" })
          }
          style={smallButtonStyle}
          title="Download SVG"
        >
          <DownloadIcon /> SVG
        </button>

        <button
          onClick={() =>
            window.Plotly.downloadImage("cosmic_plot", { format: "png" })
          }
          style={smallButtonStyle}
          title="Download PNG"
        >
          <DownloadIcon /> PNG
        </button>
      </div>

      <Plot
        divId="cosmic_plot"
        data={[
          ...group(top5, "#ff006e", "Top 5"),
          ...group(rest, "#87c38f", "Rest"),
          ...group(least5, "#ffd60a", "Least 5")
        ]}
        layout={{
          autosize: true,
          height: 400,
          xaxis: {
            title: { text: "Residue position", standoff: 15 }
          },
          yaxis: {
            title: { text: "COSMIC mutation count", standoff: 15 }
          },
          legend: {
            orientation: "h",
            y: 1.1
          },
          margin: { l: 70, r: 30, t: 10, b: 70 }
        }}
        config={{ responsive: true, displaylogo: false }}
        style={{ width: "100%" }}
      />
    </div>
  );
}
