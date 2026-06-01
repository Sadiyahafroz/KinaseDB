/**
 * MspPlotPanel.jsx
 *
 * Lollipop plot of Mutation Impact Score (MIS) per residue.
 * Residues inside the predicted best binding pocket are highlighted.
 *
 * Props:
 *   uniprot  {string}  UniProt accession
 *
 * API consumed:
 *   GET /api/msp/:uniprot/summary
 *     ? { ok, summary: { n_mutated_residues, n_mutated_residues_in_best_pocket,
 *                         mean_MIS_residue, max_MIS_residue, protein_length } }
 *   GET /api/msp/:uniprot/residues
 *     ? { ok, residues: [ { resnum, MIS_residue, in_best_pocket, ... } ] }
 *
 * NOTE: the backend (mspLoader.js) sends the field as MIS_residue � not MIS.
 * This component reads both to stay compatible with either naming.
 */

import React, { useEffect, useState } from "react";
import Plot from "react-plotly.js";

const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

const smallButtonStyle = {
  fontSize:12, padding:"4px 8px", borderRadius:6,
  border:"1px solid #d0d7de", background:"#fff", cursor:"pointer",
  display:"inline-flex", alignItems:"center", gap:4,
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
  const blob   = new Blob([header + "\n" + body], { type:"text/csv" });
  const a      = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
}

function lollipopTraces(data, color, name) {
  return [
    {
      x: data.flatMap((d) => [d.x, d.x, null]),
      y: data.flatMap((d) => [0,   d.y, null]),
      mode:"lines", line:{ color, width:1.2 },
      hoverinfo:"skip", showlegend:false,
    },
    {
      x: data.map((d) => d.x), y: data.map((d) => d.y),
      mode:"markers", marker:{ color, size:6 }, name,
      hovertemplate:`<b>Residue %{x}</b><br>MIS: %{y:.3f}<extra>${name}</extra>`,
    },
  ];
}

export default function MspPlotPanel({ uniprot, onResidueClick }) {
  const [summary,  setSummary]  = useState(null);
  const [residues, setResidues] = useState([]);
  const [error,    setError]    = useState(null);

  useEffect(() => {
    if (!uniprot) return;
    setError(null); setSummary(null); setResidues([]);
    Promise.all([
      fetch(`${API_BASE}/msp/${uniprot}/summary`),
      fetch(`${API_BASE}/msp/${uniprot}/residues`),
    ])
      .then(async ([s, r]) => {
        if (!s.ok) throw new Error(`Summary fetch failed: ${s.status}`);
        if (!r.ok) throw new Error(`Residues fetch failed: ${r.status}`);
        const [sJson, rJson] = await Promise.all([s.json(), r.json()]);
        setSummary(sJson.summary  ?? null);
        setResidues(rJson.residues ?? []);
      })
      .catch((err) => setError(err.message));
  }, [uniprot]);

  if (error)                        return <div style={{ color:"red", padding:12 }}>MSP error: {error}</div>;
  if (!summary || !residues.length) {
  return (
    <div style={{ marginTop:28 }}>
      <h2 style={{ color:"#1565a5", fontWeight:700 }}>Mutation / MSP</h2>
      <div class="text-danger fw-bold">No data found for the specified gene name.</div>
    </div>
  );
}

  // mspLoader.js sends the field as MIS_residue; accept both names for safety
  const cleaned = residues
    .filter((r) => (r.MIS_residue ?? r.MIS) != null)
    .map((r) => ({
      x:        +r.resnum,
      y:        +(r.MIS_residue ?? r.MIS),
      inPocket: r.in_best_pocket === true || r.in_best_pocket === 1 || r.in_best_pocket === "true",
    }));

  const inPocket  = cleaned.filter((d) =>  d.inPocket);
  const outPocket = cleaned.filter((d) => !d.inPocket);

  // protein_length from backend ? same canonical length as COSMIC plot ? aligned axes
  const proteinLength = summary.protein_length ?? Math.max(...cleaned.map((d) => d.x));
  const xAxisMax      = proteinLength + Math.ceil(proteinLength * 0.02);

  return (
    <div style={{ marginTop:28 }}>
      <h2 style={{ color:"#1565a5", fontWeight:700 }}>Mutation / MSP</h2>
      <div style={{ fontSize:13, color:"#444", maxWidth:900, marginBottom:8 }}>
        This plot shows the <b>Mutation Impact Score (MIS)</b> for each residue.
        Higher MIS values indicate residues where mutations are more likely to affect
        protein structure or function. Orange dots lie inside the predicted best binding pocket.
      </div>
      {summary && (
        <div style={{
          border:"1px solid #e3eaf1", borderRadius:10,
          padding:12, marginBottom:8, width:"fit-content",
        }}>
          <div><b>Total mutated residues:</b> {summary.n_mutated_residues}</div>
          <div><b>Mutated in best pocket:</b> {summary.n_mutated_residues_in_best_pocket}</div>
          <div><b>Mean MIS:</b> {summary.mean_MIS_residue?.toFixed(3)}</div>
          <div><b>Max MIS:</b>  {summary.max_MIS_residue?.toFixed(3)}</div>
          {summary.protein_length && (
            <div><b>Protein length:</b> {summary.protein_length} aa</div>
          )}
        </div>
      )}
      <div style={{ fontSize:13, marginBottom:4 }}>
        <span style={{ marginLeft:10, fontStyle:"italic", color:"#666" }}>
          (click legend items to show / hide residue groups)
        </span>
      </div>
      <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginBottom:4 }}>
        <button onClick={() => downloadCSV(cleaned, `msp_${uniprot}.csv`)} style={smallButtonStyle} title="Download CSV"><DownloadIcon /> CSV</button>
        <button onClick={() => window.Plotly.downloadImage("msp_plot", { format:"svg" })} style={smallButtonStyle} title="Download SVG"><DownloadIcon /> SVG</button>
        <button onClick={() => window.Plotly.downloadImage("msp_plot", { format:"png" })} style={smallButtonStyle} title="Download PNG"><DownloadIcon /> PNG</button>
      </div>
      <Plot
        divId="msp_plot"
        data={[
          ...lollipopTraces(outPocket, "#1565a5", "Not in best pocket"),
          ...lollipopTraces(inPocket,  "#e67e22", "In best pocket"),
        ]}
        layout={{
          autosize:true, height:380,
          xaxis: { title:{ text:"Residue position", standoff:15 }, range:[0, xAxisMax], zeroline:false },
          yaxis: { title:{ text:"MIS score", standoff:15 }, rangemode:"tozero" },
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
