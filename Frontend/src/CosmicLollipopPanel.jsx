/**
 * CosmicLollipopPanel.jsx
 *
 * Lollipop plot of COSMIC somatic mutation counts per residue.
 *
 * Props:
 *   uniprot  {string}  UniProt accession (e.g. "P15056" for BRAF)
 *
 * API consumed:
 *   GET /api/cosmic/:uniprot/summary
 *     ? { ok, summary: { total_mutation_count, n_mutated_residues,
 *                         max_resnum, max_residue_index,
 *                         max_residue_mutation_count, protein_length } }
 *   GET /api/cosmic/:uniprot/residues
 *     ? { ok, residues: [ { resnum, total_mutation_count } ] }
 */

import React, { useEffect, useState } from "react";
import Plot from "react-plotly.js";

const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

const smallButtonStyle = {
  fontSize: 12, padding: "4px 8px", borderRadius: 6,
  border: "1px solid #d0d7de", background: "#fff", cursor: "pointer",
  display: "inline-flex", alignItems: "center", gap: 4,
};

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden>
    <path d="M12 16l4-4h-3V4h-2v8H8l4 4z" />
    <path d="M5 20h14v2H5z" />
  </svg>
);

function downloadCSV(rows, filename) {
  if (!rows || !rows.length) return;
  const header = Object.keys(rows[0]).join(",");
  const body   = rows.map((r) => Object.values(r).join(",")).join("\n");
  const blob   = new Blob([header + "\n" + body], { type: "text/csv" });
  const a      = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
}

function lollipopTraces(data, color, name) {
  return [
    {
      x: data.flatMap((d) => [d.x, d.x, null]),
      y: data.flatMap((d) => [0,   d.y, null]),
      mode: "lines", line: { color, width: 1.4 },
      hoverinfo: "skip", showlegend: false,
    },
    {
      x: data.map((d) => d.x),
      y: data.map((d) => d.y),
      customdata: data.map((d) =>
        d.aa
          ? d.aa.split(";").slice(0, 10).join("<br>")
          : "Mutation identities unavailable"
      ),
      mode: "markers",
      marker: { color, size: 7 },
      name,
      hovertemplate:
        `<b>Residue %{x}</b><br>` +
        `COSMIC events: %{y}<br>` +
        `%{customdata}<extra>${name}</extra>`,
    },
  ];
}

export default function CosmicLollipopPanel({ uniprot, onResidueClick }) {
  const [summary,  setSummary]  = useState(null);
  const [residues, setResidues] = useState([]);
  const [error,    setError]    = useState(null);

  useEffect(() => {
    if (!uniprot) return;
    setError(null); setSummary(null); setResidues([]);
    Promise.all([
      fetch(`${API_BASE}/cosmic/${uniprot}/summary`),
      fetch(`${API_BASE}/cosmic/${uniprot}/residues`),
    ])
      .then(async ([s, r]) => {
        if (!s.ok) throw new Error(`Summary fetch failed: ${s.status}`);
        if (!r.ok) throw new Error(`Residues fetch failed: ${r.status}`);
        const [sJson, rJson] = await Promise.all([s.json(), r.json()]);
        setSummary(sJson.summary ?? null);
        setResidues(rJson.residues ?? []);
      })
      .catch((err) => setError(err.message));
  }, [uniprot]);

  if (error)                        return <div style={{ color:"red", padding:12 }}>COSMIC error: {error}</div>;
  if (!summary || !residues.length) return null;

  const cleaned = residues
  .filter((r) => +r.total_mutation_count > 0)
  .map((r) => ({
    x: +r.resnum,
    y: +r.total_mutation_count,
    aa: r.aa_change_counts || "",
    hotspot: r.hotspot_score_within_kinase ?? null,
  }))
  .sort((a, b) => b.y - a.y);

  if (!cleaned.length) return null;

  const n      = cleaned.length;
  const top5   = cleaned.slice(0, Math.min(5, n));
  const least5 = n > 5  ? cleaned.slice(Math.max(5, n - 5)) : [];
  const rest   = n > 10 ? cleaned.slice(5, n - 5)           : [];

  // protein_length from backend ? canonical UniProt length ? same x-axis as MSP
  const proteinEnd = summary.protein_length
    ?? summary.max_resnum
    ?? Math.max(...cleaned.map((d) => d.x));
  const xAxisMax = proteinEnd + Math.ceil(proteinEnd * 0.02);

  return (
    <div style={{ marginTop: 28 }}>
      <h2 style={{ color: "#1565a5", fontWeight: 700 }}>COSMIC mutation landscape</h2>
      <div style={{ fontSize:13, color:"#444", maxWidth:900, marginBottom:8 }}>
        This plot summarises somatic mutations reported by the <b>COSMIC</b> database
        across the protein sequence. Each stem represents a residue with at least one
        cancer-associated mutation; height = total mutation events across tumour samples.
        Residues are grouped by frequency.
      </div>
      <div style={{
        background:"#fff7ec", border:"1px solid #f3e2c3",
        borderRadius:10, padding:12, marginBottom:8, width:"fit-content",
      }}>
        <b>Total mutations:</b> {summary.total_mutation_count}<br />
        <b># mutated residues:</b> {summary.n_mutated_residues}<br />
        <b>Max at residue:</b> {summary.max_residue_mutation_count} (res {summary.max_residue_index})
      </div>
      <div style={{ fontSize:13, marginBottom:4 }}>
        <span style={{ marginLeft:10, fontStyle:"italic", color:"#666" }}>
          (click legend items to show / hide residue groups)
        </span>
      </div>
      <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginBottom:4 }}>
        <button onClick={() => downloadCSV(cleaned, `cosmic_${uniprot}.csv`)} style={smallButtonStyle} title="Download CSV"><DownloadIcon /> CSV</button>
        <button onClick={() => window.Plotly.downloadImage("cosmic_plot", { format:"svg" })} style={smallButtonStyle} title="Download SVG"><DownloadIcon /> SVG</button>
        <button onClick={() => window.Plotly.downloadImage("cosmic_plot", { format:"png" })} style={smallButtonStyle} title="Download PNG"><DownloadIcon /> PNG</button>
      </div>
      <Plot
        divId="cosmic_plot"
        data={[
          ...lollipopTraces(top5,   "#ff006e", "Top 5"),
          ...(rest.length   ? lollipopTraces(rest,   "#87c38f", "Rest")    : []),
          ...(least5.length ? lollipopTraces(least5, "#ffd60a", "Least 5") : []),
        ]}
        layout={{
          autosize:true, height:400,
          xaxis: { title:{ text:"Residue position", standoff:15 }, range:[0, xAxisMax], zeroline:false },
          yaxis: { title:{ text:"COSMIC mutation count", standoff:15 }, rangemode:"tozero" },
          legend:{ orientation:"h", y:1.1 }, margin:{ l:70, r:30, t:10, b:70 }, hovermode:"closest",
        }}
        onClick={(e) => {
          if (onResidueClick && e.points && e.points.length > 0) {
            onResidueClick(e.points[0].x);
          }
        }}
        config={{ responsive:true, displaylogo:false }}
        style={{ width:"100%" }}
      />
    </div>
  );
}
