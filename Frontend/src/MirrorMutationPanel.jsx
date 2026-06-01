// src/MirrorMutationPanel.jsx
import React, { useEffect, useState } from "react";
import Plot from "react-plotly.js";

const API_HOST = window.location.hostname || "localhost";
const API_BASE = `http://${API_HOST}:5002/api`;

export default function MirrorMutationPanel({ uniprot }) {
  const [mspResidues, setMspResidues] = useState([]);
  const [mspSummary, setMspSummary] = useState(null);
  const [cosmicResidues, setCosmicResidues] = useState([]);
  const [cosmicSummary, setCosmicSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [mutatedOnly, setMutatedOnly] = useState(true);

  useEffect(() => {
    if (!uniprot) return;
    setLoading(true);
    const e = encodeURIComponent(uniprot);

    Promise.allSettled([
      fetch(`${API_BASE}/msp/${e}/residues`),
      fetch(`${API_BASE}/msp/${e}/summary`),
      fetch(`${API_BASE}/cosmic/${e}/residues`),
      fetch(`${API_BASE}/cosmic/${e}/summary`)
    ]).then(async (results) => {
      try {
        // MSP residues
        if (results[0].status === "fulfilled" && results[0].value.ok) {
          const json = await results[0].value.json();
          setMspResidues(Array.isArray(json.residues) ? json.residues : json);
        }
        if (results[1].status === "fulfilled" && results[1].value.ok) {
          const json = await results[1].value.json();
          setMspSummary(json.summary || json);
        }
        if (results[2].status === "fulfilled" && results[2].value.ok) {
          const json = await results[2].value.json();
          setCosmicResidues(Array.isArray(json.residues) ? json.residues : json);
        }
        if (results[3].status === "fulfilled" && results[3].value.ok) {
          const json = await results[3].value.json();
          setCosmicSummary(json.summary || json);
        }
      } catch (err) {
        console.error("parse error", err);
      } finally {
        setLoading(false);
      }
    });
  }, [uniprot]);

  // prepare unified set of residues (as strings for x-axis)
  const buildData = () => {
    const msp = (mspResidues || []).map((r) => ({
      resnum: r.resnum ? r.resnum : null,
      mis: r.MIS_residue != null ? +r.MIS_residue : 0,
      total_mutation_count: r.total_mutation_count != null ? +r.total_mutation_count : 0,
      inPocket: !!r.in_best_pocket,
      hotspot: r.hotspot_score_within_kinase ? +r.hotspot_score_within_kinase : 0
    }));

    const cos = (cosmicResidues || []).map((r) => ({
      resnum: r.resnum ? r.resnum : null,
      mutcount: r.total_mutation_count != null ? +r.total_mutation_count : 0,
      inPocket: !!r.in_best_pocket,
      hotspot: r.hotspot_score_within_kinase ? +r.hotspot_score_within_kinase : 0
    }));

    // union of residue numbers
    const resSet = new Set();
    msp.forEach((r) => r.resnum && resSet.add(r.resnum));
    cos.forEach((r) => r.resnum && resSet.add(r.resnum));
    let resList = Array.from(resSet).map((v) => +v).sort((a, b) => a - b).map(String);

    // if mutatedOnly, filter to residues with either MIS present or mutcount > 0
    if (mutatedOnly) {
      resList = resList.filter((rs) => {
        const m = msp.find((r) => r.resnum === rs);
        const c = cos.find((r) => r.resnum === rs);
        return (m && m.mis && m.mis > 0) || (c && c.mutcount && c.mutcount > 0);
      });
    }

    // map to arrays for plotly
    const x = resList;
    const misY = x.map((rs) => {
      const m = msp.find((r) => r.resnum === rs);
      return m ? m.mis : 0;
    });
    const misMarkerColors = x.map((rs) => {
      const m = msp.find((r) => r.resnum === rs);
      const c = cos.find((r) => r.resnum === rs);
      const inPocket = (m && m.inPocket) || (c && c.inPocket);
      return inPocket ? "#e67e22" : "#1565a5";
    });

    const mutCounts = x.map((rs) => {
      const c = cos.find((r) => r.resnum === rs);
      const m = msp.find((r) => r.resnum === rs);
      return c ? c.mutcount : m ? m.total_mutation_count || 0 : 0;
    });
    const mutColors = x.map((rs) => {
      const c = cos.find((r) => r.resnum === rs);
      const m = msp.find((r) => r.resnum === rs);
      const inPocket = (c && c.inPocket) || (m && m.inPocket);
      return inPocket ? "#e67e22" : "#1565a5";
    });

    const hotspot = x.map((rs) => {
      const c = cos.find((r) => r.resnum === rs);
      const m = msp.find((r) => r.resnum === rs);
      return (m && m.hotspot) || (c && c.hotspot) || 0;
    });

    return { x, misY, misMarkerColors, mutCounts, mutColors, hotspot };
  };

  const { x, misY, misMarkerColors, mutCounts, mutColors, hotspot } = buildData();

  // Plotly traces
  const traces = [
    // MIS: scatter with vertical lines simulated by 'lines' between baseline and point
    {
      x,
      y: misY,
      type: "scatter",
      mode: "markers+lines",
      name: "MIS_residue",
      marker: {
        color: misMarkerColors,
        size: 8,
        line: { width: 0.5, color: "white" }
      },
      line: {
        color: "#b0c4de",
        width: 1.2,
        shape: "hv"
      },
      xaxis: "x",
      yaxis: "y",
      hovertemplate:
        "<b>Residue %{x}</b><br>MIS: %{y:.3f}<br>Hotspot: %{customdata[0]:.3f}<br>Total mutations: %{customdata[1]}<extra></extra>",
      customdata: hotspot.map((h, i) => [h, mutCounts[i]])
    },

    // COSMIC: bar trace on yaxis2 (bottom). we put bars on yaxis2 which uses domain lower part and reversed autorange
    {
      x,
      y: mutCounts,
      type: "bar",
      name: "COSMIC mutations",
      marker: {
        color: mutColors,
        line: { width: 0 }
      },
      xaxis: "x",
      yaxis: "y2",
      hovertemplate:
        "<b>Residue %{x}</b><br>Total mutations: %{y}<br>Hotspot: %{customdata:.3f}<extra></extra>",
      customdata: hotspot
    }
  ];

  // Layout: two stacked panels, shared x axis; top = MIS, bottom = COSMIC (y2)
  const layout = {
    height: 420,
    margin: { t: 30, r: 20, l: 70, b: 120 },
    showlegend: false,
    // top y axis for MIS
    yaxis: {
      title: "MIS_residue",
      domain: [0.58, 1],
      rangemode: "tozero",
      tickfont: { size: 10 }
    },
    // bottom y axis for COSMIC counts — put it lower and reversed so bars feel "mirrored" downward
    yaxis2: {
      title: "Total COSMIC mutation count",
      domain: [0, 0.38],
      anchor: "x",
      autorange: "reversed", // flips direction so bars grow downward
      tickfont: { size: 10 }
    },
    xaxis: {
      domain: [0, 1],
      tickangle: -45,
      tickfont: { size: 9 },
      automargin: true,
      // show ticks only at reasonable intervals automatically
    },
    // small annotations for top/bottom
    annotations: [
      { text: "MIS (selection pressure)", xref: "paper", x: 0, yref: "paper", y: 1.02, showarrow: false, align: "left", font: { size: 12, color: "#1565a5", family: "inherit" } },
      { text: "COSMIC mutation counts", xref: "paper", x: 0, yref: "paper", y: 0.56, showarrow: false, align: "left", font: { size: 12, color: "#e65a00", family: "inherit" } }
    ]
  };

  const config = {
    displayModeBar: true,
    responsive: true,
    scrollZoom: true
  };

  return (
    <div style={{ marginTop: 20 }}>
      <h2 style={{ color: "#1565a5", fontSize: 20 }}>Mutation / MSP (mirror plot)</h2>
      <div style={{ display: "flex", gap: 12, margin: "8px 0", alignItems: "center" }}>
        <button onClick={() => setMutatedOnly((s) => !s)} style={{ padding: "6px 10px", cursor: "pointer" }}>
          {mutatedOnly ? "Showing mutated residues only" : "Showing all residues"}
        </button>
        {loading && <div style={{ color: "#2366a8" }}>Loading…</div>}
      </div>

      <Plot data={traces} layout={layout} config={config} style={{ width: "100%" }} />

      <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
        {mspSummary && (
          <div style={{ background: "#f4faff", padding: 10, borderRadius: 8, border: "1px solid #e3eaf1" }}>
            <div style={{ fontWeight: 700, color: "#1565a5" }}>MSP Summary</div>
            <div>Total mutated residues: {mspSummary.n_mutated_residues}</div>
            <div>Mean MIS: {mspSummary.mean_MIS_residue != null ? (+mspSummary.mean_MIS_residue).toFixed(3) : "–"}</div>
          </div>
        )}
        {cosmicSummary && (
          <div style={{ background: "#fff9f1", padding: 10, borderRadius: 8, border: "1px solid #f1e6d6" }}>
            <div style={{ fontWeight: 700, color: "#e65a00" }}>COSMIC Summary</div>
            <div>Total mutations: {cosmicSummary.total_mutation_count}</div>
            <div># mutated residues: {cosmicSummary.n_mutated_residues}</div>
          </div>
        )}
      </div>
    </div>
  );
}

