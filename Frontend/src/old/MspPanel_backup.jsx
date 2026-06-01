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

// shared download icon (SVG)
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

export default function MspPanel({ uniprot }) {
  const [summary, setSummary] = useState(null);
  const [residues, setResidues] = useState([]);

  useEffect(() => {
    if (!uniprot) return;
    Promise.all([
      fetch(`${API_BASE}/msp/${uniprot}/summary`),
      fetch(`${API_BASE}/msp/${uniprot}/residues`)
    ]).then(async ([s, r]) => {
      if (s.ok) setSummary((await s.json()).summary);
      if (r.ok) setResidues((await r.json()).residues || []);
    });
  }, [uniprot]);

  const cleaned = residues
    .filter(r => r.resnum && r.MIS_residue != null)
    .map(r => ({
      x: +r.resnum,
      y: +r.MIS_residue,
      inPocket: r.in_best_pocket === true
    }));

  const inPocket = cleaned.filter(d => d.inPocket);
  const outPocket = cleaned.filter(d => !d.inPocket);

  const stems = (data, color) => ({
    x: data.flatMap(d => [d.x, d.x, null]),
    y: data.flatMap(d => [0, d.y, null]),
    mode: "lines",
    line: { color, width: 1.3 },
    hoverinfo: "skip",
    showlegend: false
  });

  const dots = (data, color, name) => ({
    x: data.map(d => d.x),
    y: data.map(d => d.y),
    mode: "markers",
    marker: { color, size: 6 },
    name
  });

  return (
    <div style={{ marginTop: 24 }}>
      <h2 style={{ color: "#1565a5", fontWeight: 700 }}>Mutation / MSP</h2>

      {/* Short description */}
      <div style={{ fontSize: 13, color: "#444", maxWidth: 900, marginBottom: 8 }}>
        This plot shows the <b>Mutation Impact Score (MIS)</b> for each residue along the protein
        sequence. Higher MIS values indicate residues where mutations are more likely to affect
        protein structure or function. Vertical stems represent individual residues, and colors
        distinguish whether a residue lies inside the predicted best binding pocket.
      </div>

      {summary && (
        <div style={{
          background: "#f4faff",
          border: "1px solid #e3eaf1",
          borderRadius: 10,
          padding: 12,
          marginBottom: 8,
          width: "fit-content"
        }}>
          <div><b>Total mutated residues:</b> {summary.n_mutated_residues}</div>
          <div><b>Mutated in best pocket:</b> {summary.n_mutated_residues_in_best_pocket}</div>
          <div><b>Mean MIS:</b> {summary.mean_MIS_residue?.toFixed(3)}</div>
          <div><b>Max MIS:</b> {summary.max_MIS_residue?.toFixed(3)}</div>
        </div>
      )}

      {/* Clean colored-dot legend */}
      <div style={{ fontSize: 13, marginBottom: 4 }}>
        <span style={{ marginLeft: 10, fontStyle: "italic", color: "#666" }}>
          (click legend items to show / hide residue groups)
        </span>
      </div>

      {/* Download buttons */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginBottom: 4 }}>
        <button
          onClick={() => downloadCSV(cleaned, `msp_${uniprot}.csv`)}
          style={smallButtonStyle}
          title="Download CSV"
        >
          <DownloadIcon /> CSV
        </button>

        <button
          onClick={() => window.Plotly.downloadImage("msp_plot", { format: "svg" })}
          style={smallButtonStyle}
          title="Download SVG"
        >
          <DownloadIcon /> SVG
        </button>

        <button
          onClick={() => window.Plotly.downloadImage("msp_plot", { format: "png" })}
          style={smallButtonStyle}
          title="Download PNG"
        >
          <DownloadIcon /> PNG
        </button>
      </div>

      <Plot
        divId="msp_plot"
        data={[
          stems(outPocket, "#1565a5"),
          dots(outPocket, "#1565a5", "Not in best pocket"),
          stems(inPocket, "#e67e22"),
          dots(inPocket, "#e67e22", "In best pocket")
        ]}
        layout={{
          autosize: true,
          height: 380,
          xaxis: {
            title: { text: "Residue position", standoff: 15 }
          },
          yaxis: {
            title: { text: "MIS score", standoff: 15 }
          },
          legend: { orientation: "h", y: 1.1 },
	  margin: { l: 70, r: 30, t: 10, b: 70 }
        }}
        config={{ responsive: true, displaylogo: false }}
        style={{ width: "100%" }}
      />
    </div>
  );
}
