// Frontend/src/Kinase_Disease.jsx
import React, { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
// import Navbar from "./Navbar";
import "./Kinase_Disease.css";
import { LINKS } from "./utils/externalLinks";

// Base URL for disease APIs:
// - If VITE_API_HOST is set, use it (e.g. "https://kinasedb.raylab.iiitd.edu.in:5002")
// - Otherwise, fall back to a relative "/api" path so Vite/dev-proxy or nginx can forward it
const API_HOST = import.meta.env.VITE_API_HOST;
const DISEASE_API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

// ---------- helpers: CSV + SVG download ----------

function downloadCsv(filename, rows) {
  if (!rows || rows.length === 0) return;

  const headers = [
    "index",
    "uniprot",
    "gene",
    "disease_id",
    "disease_name",
    "association_level",
    "score",
    "expr_log2fc",
    "expr_direction",
    "expr_n_support",
    "n_drugs",
    "n_approved",
    "has_approved_drug",
    "drug_names",
  ];

  const lines = [];
  lines.push(headers.join(","));

  rows.forEach((k, idx) => {
    const row = [
      idx + 1,
      (k.uniprot || "").replace(/,/g, ";"),
      (k.gene || "").replace(/,/g, ";"),
      (k.disease_id || "").replace(/,/g, ";"),
      (k.disease_name || "").replace(/,/g, ";"),
      (k.association_level || "").replace(/,/g, ";"),
      typeof k.score === "number" && !Number.isNaN(k.score)
        ? k.score.toFixed(3)
        : "",
      k.expr_log2fc != null ? k.expr_log2fc.toFixed(2) : "",
      k.expr_direction || "",
      k.expr_n_support != null ? k.expr_n_support : "",
      k.n_drugs ?? "",
      k.n_approved ?? "",
      k.has_approved_drug ? "yes" : "no",
      (Array.isArray(k.drug_details) && k.drug_details.length > 0
        ? k.drug_details.map((d) => d.name).join("|")
        : k.drug_names || ""
      )
        .toString()
        .replace(/,/g, ";"),
    ];
    lines.push(row.join(","));
  });

  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadDrugDetailsCsv(filename, rows) {
  const flattened = [];

  (rows || []).forEach((k) => {
    if (!Array.isArray(k.drug_details) || k.drug_details.length === 0) return;

    k.drug_details.forEach((d) => {
      let statusLabel = "Investigational";
      if (d.hasBeenWithdrawn) statusLabel = "Withdrawn";
      else if (d.isApproved) statusLabel = "Approved";

      flattened.push({
        disease_id: k.disease_id || "",
        disease_name: k.disease_name || "",
        uniprot: k.uniprot || "",
        gene: k.gene || "",
        score:
          typeof k.score === "number" && !Number.isNaN(k.score)
            ? k.score.toFixed(3)
            : "",
        drug_name: d.name || "",
        status: statusLabel,
        phase: d.phase ?? "",
        isApproved: d.isApproved ? "yes" : "no",
        hasBeenWithdrawn: d.hasBeenWithdrawn ? "yes" : "no",
        blackBoxWarning: d.blackBoxWarning ? "yes" : "no",
        actionType: d.actionType || "",
        mechanismOfAction: d.mechanismOfAction || "",
      });
    });
  });

  if (flattened.length === 0) return;

  const headers = [
    "disease_id",
    "disease_name",
    "uniprot",
    "gene",
    "score",
    "drug_name",
    "status",
    "phase",
    "isApproved",
    "hasBeenWithdrawn",
    "blackBoxWarning",
    "actionType",
    "mechanismOfAction",
  ];

  const lines = [];
  lines.push(headers.join(","));

  flattened.forEach((r) => {
    const row = headers.map((h) => String(r[h] ?? "").replace(/,/g, ";"));
    lines.push(row.join(","));
  });

  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Download the D3 tree as SVG
function downloadTreeSvg(svgRef, filename) {
  const container = svgRef.current;
  if (!container) return;
  const svgEl = container.querySelector("svg");
  if (!svgEl) return;

  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgEl);
  if (!source.match(/^<svg[^>]+xmlns="http:\/\/www.w3.org\/2000\/svg"/)) {
    source = source.replace(
      /^<svg/,
      '<svg xmlns="http://www.w3.org/2000/svg"'
    );
  }

  const blob = new Blob([source], {
    type: "image/svg+xml;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// -------------------------------------------------

const Kinase_Disease = () => {
  const svgRef = useRef();

  const [diseases, setDiseases] = useState([]);
  const [selectedDisease, setSelectedDisease] = useState("");

  const [baseKinases, setBaseKinases] = useState([]);
  const [globalMinScore, setGlobalMinScore] = useState(0.0);
  const [globalMaxScore, setGlobalMaxScore] = useState(1.0);

  const [minScore, setMinScore] = useState(0.0);
  const [maxScore, setMaxScore] = useState(1.0);
  const [maxToShow, setMaxToShow] = useState(50);

  const [selectedDiseaseMeta, setSelectedDiseaseMeta] = useState(null);

  // fetch diseases
  useEffect(() => {
    fetch(`${DISEASE_API_BASE}/diseases_v2`)
      .then((res) => res.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setDiseases(list);

        if (list.length > 0) {
          setSelectedDisease(list[0].disease_id);
          setSelectedDiseaseMeta(list[0]);
        }
      })
      .catch((err) => {
        console.error("Failed to fetch diseases_v2:", err);
        setDiseases([]);
      });
  }, []);

  // fetch kinases for selected disease
  useEffect(() => {
    if (!selectedDisease) {
      setBaseKinases([]);
      return;
    }

    const meta =
      diseases.find((d) => d.disease_id === selectedDisease) || null;
    setSelectedDiseaseMeta(meta);

    fetch(
      `${DISEASE_API_BASE}/disease/${encodeURIComponent(
        selectedDisease
      )}/kinases`
    )
      .then((res) => res.json())
      .then((rows) => {
        const arr = Array.isArray(rows) ? rows : [];

        const mapped = arr
          .map((r) => {
            const scoreRaw =
              r.max_score !== undefined
                ? r.max_score
                : r.Score !== undefined
                ? r.Score
                : r.score !== undefined
                ? r.score
                : null;

            let score = NaN;
            if (scoreRaw !== null && scoreRaw !== undefined && scoreRaw !== "") {
              const parsed = parseFloat(scoreRaw);
              score = Number.isNaN(parsed) ? NaN : parsed;
            }

            return {
              disease_id: r.disease_id || r.Disease_ID || selectedDisease,
              disease_name:
                r.disease_name ||
                r.Disease_Name ||
                meta?.disease_name ||
                "",
              uniprot: r.uniprot_id || r.UniProt || "",
              gene: r.approvedSymbol || r.Gene_Name || "",
              association_level: r.association_level || "",
              score,
              datasource: r.datasource_scores || r.Datasource_Scores || "",
              ensembl: r.Ensembl || r.ensembl || "",

              n_drugs: r.n_drugs ? parseInt(r.n_drugs, 10) || 0 : 0,
              n_approved: r.n_approved ? parseInt(r.n_approved, 10) || 0 : 0,
              has_approved_drug:
                String(r.has_approved_drug || "").toLowerCase().trim() ===
                "true",
              drug_names: r.drug_names || r.drug_list || "",
              drug_details: Array.isArray(r.drug_details)
                ? r.drug_details
                : [],

              expr_log2fc:
                r.expr_log2fc !== undefined && r.expr_log2fc !== null
                  ? parseFloat(r.expr_log2fc)
                  : r.expr_mean_log2fc !== undefined &&
                    r.expr_mean_log2fc !== null
                  ? parseFloat(r.expr_mean_log2fc)
                  : null,
              expr_direction:
                r.expr_direction || r.expr_direction_majority || null,
              expr_n_support:
                r.expr_n_support !== undefined && r.expr_n_support !== null
                  ? parseInt(r.expr_n_support, 10) || null
                  : r.expr_n_evidence !== undefined &&
                    r.expr_n_evidence !== null
                  ? parseInt(r.expr_n_evidence, 10) || null
                  : null,
            };
          })
          .filter((k) => k.uniprot);

        setBaseKinases(mapped);

        const scores = mapped
          .map((k) => k.score)
          .filter((s) => typeof s === "number" && !Number.isNaN(s));

        if (scores.length > 0) {
          const sMin = Math.min(...scores);
          const sMax = Math.max(...scores);
          setGlobalMinScore(sMin);
          setGlobalMaxScore(sMax);
          setMinScore(sMin);
          setMaxScore(sMax);
          setMaxToShow(Math.min(50, mapped.length));
        } else {
          setGlobalMinScore(0);
          setGlobalMaxScore(1);
          setMinScore(0);
          setMaxScore(1);
          setMaxToShow(0);
        }
      })
      .catch((err) => {
        console.error("Failed to fetch disease kinases:", err);
        setBaseKinases([]);
      });
  }, [selectedDisease, diseases]);

  // derived data
  const filteredKinases = baseKinases
    .filter((k) => {
      if (typeof k.score !== "number" || Number.isNaN(k.score)) return false;
      return k.score >= minScore && k.score <= maxScore;
    })
    .sort((a, b) => b.score - a.score);

  const totalFiltered = filteredKinases.length;
  const maxSliderUpper = totalFiltered === 0 ? 1 : totalFiltered;

  const effectiveMaxToShow =
    totalFiltered === 0
      ? 0
      : Math.min(maxToShow || maxSliderUpper, maxSliderUpper);

  const visibleKinases =
    totalFiltered === 0 ? [] : filteredKinases.slice(0, effectiveMaxToShow);

  let displayMinScore = globalMinScore;
  let displayMaxScore = globalMaxScore;

  if (filteredKinases.length > 0) {
    const val = filteredKinases.map((k) => k.score);
    displayMinScore = Math.min(...val);
    displayMaxScore = Math.max(...val);
  }

  const span = displayMaxScore - displayMinScore || 1;

  const getScoreLevel = (score) => {
    if (typeof score !== "number" || Number.isNaN(score)) return "low";
    const norm = (score - displayMinScore) / span;
    if (norm >= 2 / 3) return "high";
    if (norm >= 1 / 3) return "medium";
    return "low";
  };

  const colorMap = {
    low: "#4c1d95",
    medium: "#ec4899",
    high: "#facc15",
  };

  const counts = visibleKinases.reduce(
    (acc, k) => {
      const lvl = getScoreLevel(k.score);
      acc[lvl] += 1;
      return acc;
    },
    { low: 0, medium: 0, high: 0 }
  );

  // D3 rendering
  useEffect(() => {
    const container = d3.select(svgRef.current);
    container.selectAll("*").remove();

    if (!selectedDiseaseMeta && visibleKinases.length === 0) return;

    const margin = { top: 50, right: 40, bottom: 40, left: 40 };
    const svgWidth = 900;
    const nodeHeight = 45;
    const innerHeight =
      Math.max(300, (visibleKinases.length + 1) * nodeHeight) -
      margin.top -
      margin.bottom;

    const svg = container
      .append("svg")
      .attr("width", svgWidth)
      .attr("height", innerHeight + margin.top + margin.bottom)
      .attr("class", "kinase-svg");

    const g = svg
      .append("g")
      .attr("transform", `translate(${margin.left},${margin.top})`);

    const rootNode = {
      name: selectedDiseaseMeta?.disease_name || "Disease",
      disease_id: selectedDiseaseMeta?.disease_id || selectedDisease,
      therapeutic_areas: selectedDiseaseMeta?.therapeutic_areas_names || "",
      children: visibleKinases.map((k) => ({
        name: k.gene || k.uniprot || "NA",
        gene: k.gene,
        uniprot: k.uniprot,
        score: k.score,
        association_level: k.association_level,
        n_drugs: k.n_drugs,
        n_approved: k.n_approved,
        has_approved_drug: k.has_approved_drug,
        drug_names: k.drug_names,
        expr_log2fc: k.expr_log2fc,
        expr_direction: k.expr_direction,
      })),
    };

    const hierarchy = d3.hierarchy(rootNode);
    const treeLayout = d3
      .tree()
      .size([innerHeight, svgWidth * 0.7])
      .separation((a, b) => (a.parent === b.parent ? 1 : 1.2));

    treeLayout(hierarchy);

    // links
    g.selectAll(".link")
      .data(hierarchy.links())
      .enter()
      .append("path")
      .attr("class", "link")
      .attr(
        "d",
        d3
          .linkHorizontal()
          .x((d) => d.y)
          .y((d) => d.x)
      )
      .style("stroke", (d) => {
        if (d.target.depth === 1) {
          const lvl = getScoreLevel(d.target.data.score);
          return colorMap[lvl] || "#9ca3af";
        }
        return "#9ca3af";
      })
      .style("stroke-width", 3);

    // nodes
    const node = g
      .selectAll(".node")
      .data(hierarchy.descendants())
      .enter()
      .append("g")
      .attr("class", "node")
      .attr("transform", (d) => `translate(${d.y},${d.x})`);

    node
      .append("circle")
      .attr("class", "node-circle")
      .attr("r", (d) => (d.depth === 0 ? 18 : 11))
      .style("fill", (d) => {
        if (d.depth === 0) return "#2563eb";
        const lvl = getScoreLevel(d.data.score);
        return colorMap[lvl] || "#9ca3af";
      })
      .style("cursor", (d) => (d.depth === 0 ? "pointer" : "default"))
      .on("mouseover", function (event, d) {
        d3.select(this)
          .transition()
          .duration(150)
          .attr("r", d.depth === 0 ? 22 : 14);

        const tooltip = d3.select("body").append("div").attr("class", "tooltip");

        if (d.depth === 0) {
          tooltip
            .html(`
              <strong>${d.data.name}</strong><br/>
              <span class="tooltip-ensembl">Disease ID: ${
                d.data.disease_id || "NA"
              }</span><br/>
              <span>Therapeutic areas:</span><br/>
              <span class="tooltip-source">${
                d.data.therapeutic_areas || "NA"
              }</span>
            `)
            .style("left", event.pageX + 15 + "px")
            .style("top", event.pageY - 15 + "px");
        } else {
          const scoreStr =
            typeof d.data.score === "number" && !Number.isNaN(d.data.score)
              ? d.data.score.toFixed(3)
              : "NA";
          const drugLabel =
            d.data.n_drugs && d.data.n_drugs > 0
              ? `${d.data.n_drugs} drug(s)${
                  d.data.has_approved_drug
                    ? `, ${d.data.n_approved || 0} approved`
                    : " (no approved yet)"
                }`
              : "No drugs in Open Targets";

          const drugNames =
            d.data.drug_names && String(d.data.drug_names).trim().length > 0
              ? String(d.data.drug_names)
              : null;
          const exprPart =
            d.data.expr_log2fc != null && d.data.expr_direction
              ? `<br/><span class="tooltip-score">Expression: ${
                  d.data.expr_direction === "up" ? "↑" : "↓"
                } ${d.data.expr_log2fc.toFixed(2)}</span>`
              : "";

          tooltip
            .html(`
             <strong>Gene: ${d.data.gene || d.data.name}</strong><br/>
             <span class="tooltip-ensembl">Uniprot: ${
               d.data.uniprot || "NA"
             }</span><br/>
             <span class="tooltip-score">Score: ${scoreStr}</span><br/>
             <span class="tooltip-source">Score level: ${getScoreLevel(
               d.data.score
             )}</span><br/>
             <span class="tooltip-source">Drugs: ${drugLabel}</span>
             ${
               drugNames
                 ? `<br/><span class="tooltip-source">Drug names: ${drugNames}</span>`
                 : ""
             }
             ${exprPart}
           `)
            .style("left", event.pageX + 15 + "px")
            .style("top", event.pageY - 15 + "px");
        }
      })
      .on("mouseout", function () {
        d3.select(this)
          .transition()
          .duration(150)
          .attr("r", (d) => (d.depth === 0 ? 18 : 11));

        d3.selectAll(".tooltip").remove();
      })
      .on("click", function (event, d) {
        if (d.depth === 0) {
          window.open(LINKS.efo(d.data.disease_id), "_blank", "noopener,noreferrer");
        } else if (d.depth === 1 && d.data.uniprot) {
          const url = `/results?uniprot_id=${encodeURIComponent(
            d.data.uniprot
          )}`;
          window.open(url, "_blank", "noopener,noreferrer");
        }
      });

    // labels
    // labels
    node
      .append("text")
      .attr("class", "node-label")
      // CHANGE 1: Set x to 0 for root so it is centered horizontally
      .attr("x", (d) => (d.depth === 0 ? 0 : 24))
      // CHANGE 2: Set y to 35 (below the radius 18 circle) for root, 4 for children
      .attr("y", (d) => (d.depth === 0 ? 35 : 4))
      // CHANGE 3: Center align root text, left align children
      .attr("text-anchor", (d) => (d.depth === 0 ? "middle" : "start"))
      .each(function (d) {
        const text = d3.select(this);

        if (d.depth === 0) {
          const words = (d.data.name || "").split(" ");
          const maxChars = 28;
          let line = [];
          let lineLen = 0;
          let lineIndex = 0;

          words.forEach((w) => {
            if (lineLen + w.length + 1 > maxChars) {
              text
                .append("tspan")
                .attr("class", "node-main-text")
                // CHANGE 4: Update tspan x to 0 to match parent
                .attr("x", 0)
                .attr("dy", lineIndex === 0 ? 0 : "1.2em")
                .text(line.join(" "));
              line = [w];
              lineLen = w.length;
              lineIndex += 1;
            } else {
              line.push(w);
              lineLen += w.length + 1;
            }
          });

          if (line.length) {
            text
              .append("tspan")
              .attr("class", "node-main-text")
              // CHANGE 5: Update tspan x to 0 to match parent
              .attr("x", 0)
              .attr("dy", lineIndex === 0 ? 0 : "1.2em")
              .text(line.join(" "));
          }
        } else {
          const main = d.data.gene || d.data.name || "NA";
          const scoreStr =
            typeof d.data.score === "number" && !Number.isNaN(d.data.score)
              ? d.data.score.toFixed(3)
              : "NA";

          text.append("tspan").attr("class", "node-main-text").text(main);

          text
            .append("tspan")
            .attr("class", "node-score-text")
            .text(`  (${scoreStr})`);
        }
      });

    svg
      .append("text")
      .attr("class", "chart-title")
      .attr("x", svgWidth / 2)
      .attr("y", 28)
      .attr("text-anchor", "middle")
      .text(
        `${selectedDiseaseMeta?.disease_name || "Disease/phenotype"} → Kinase associations`
      );
  }, [
    selectedDisease,
    selectedDiseaseMeta,
    visibleKinases,
    globalMinScore,
    globalMaxScore,
  ]);

  // render JSX
  return (
    <>
      {/* <Navbar /> */}
      <div className="kd-container container">
        <div className="kd-topbar">
          <div className="kd-select-row">
            <label className="kd-label">Select Disease/Phenotype:</label>
            <select
              value={selectedDisease}
              onChange={(e) => setSelectedDisease(e.target.value)}
              className="kd-select form-select form-select-sm"
              disabled={!Array.isArray(diseases) || diseases.length === 0}
            >
              {Array.isArray(diseases) && diseases.length > 0 ? (
                diseases.map((d) => (
                  <option key={d.disease_id} value={d.disease_id}>
                    {d.disease_name}
                  </option>
                ))
              ) : (
                <option value="">No disease/phenotype terms found</option>
              )}
            </select>
          </div>

          <div className="kd-slider-row">
            <span className="kd-slider-label">
              <strong>Min score:</strong> {minScore.toFixed(2)}
            </span>
            <input
              type="range"
              min={globalMinScore}
              max={globalMaxScore}
              step="0.01"
              value={minScore}
              onChange={(e) =>
                setMinScore(parseFloat(e.target.value || "0"))
              }
              className="form-range"
            />
          </div>

          <div className="kd-slider-row">
            <span className="kd-slider-label">
              <strong>Max score:</strong> {maxScore.toFixed(2)}
            </span>
            <input
              type="range"
              min={globalMinScore}
              max={globalMaxScore}
              step="0.01"
              value={maxScore}
              onChange={(e) =>
                setMaxScore(parseFloat(e.target.value || "1"))
              }
              className="form-range"
            />
          </div>

          <div className="kd-slider-row">
            <span className="kd-slider-label">
              <strong>Max kinases displayed:</strong>{" "}
              {totalFiltered === 0
                ? "0 / 0"
                : `${effectiveMaxToShow} / ${totalFiltered}${
                    effectiveMaxToShow === totalFiltered ? " (all)" : ""
                  }`}
            </span>
            <input
              type="range"
              min="1"
              max={maxSliderUpper}
              step="1"
              value={totalFiltered === 0 ? 1 : effectiveMaxToShow}
              onChange={(e) =>
                setMaxToShow(parseInt(e.target.value || "1", 10))
              }
              className="form-range"
            />
          </div>

          <div className="kd-summary-text">
            <div>
              <strong>Therapeutic areas:</strong>{" "}
              {selectedDiseaseMeta?.therapeutic_areas_names || "NA"}
            </div>
            <div>
              <strong>Kinases (within score range):</strong> {totalFiltered}{" "}
              (High: {counts.high}, Medium: {counts.medium}, Low: {counts.low})
              — displaying top {effectiveMaxToShow} by score
            </div>
          </div>
        </div>

	<p className="small text-muted" style={{ margin: "8px 0 14px" }}>
          Associations are derived from Open Targets and the Experimental Factor Ontology (EFO);
          terms may include diseases, phenotypes, traits and measurement-related endpoints.
        </p>


        {/* Graph + legend + tree download */}
        <div className="kd-chart-area">
          <div className="kd-chart-box">
            <div className="kd-chart-header">
              <button
                className="kd-export-button btn btn-outline-primary btn-sm"
                onClick={() =>
                  downloadTreeSvg(
                    svgRef,
                    `disease_${selectedDisease || "NA"}_tree.svg`
                  )
                }
              >
                Download tree (SVG)
              </button>
            </div>

            <div ref={svgRef} className="kd-svg-container" />
            <div className="kd-legend-column">
              <h4 className="kd-legend-title">Association Strength</h4>
              <div className="kd-legend-items">
                <div className="legend-row">
                  <div className="legend-color legend-low" />
                  <span className="legend-label">
                    Low (bottom third of scores)
                  </span>
                </div>
                <div className="legend-row">
                  <div className="legend-color legend-medium" />
                  <span className="legend-label">Medium (middle third)</span>
                </div>
                <div className="legend-row">
                  <div className="legend-color legend-high" />
                  <span className="legend-label">High (top third)</span>
                </div>
              </div>
              <div className="kd-legend-tip">
                <strong>Tip:</strong> move score sliders to focus on weaker /
                stronger kinases; hover disease node for metadata; hover kinase
                nodes for score &amp; IDs; click kinase to open your kinase
                entry page.
              </div>
            </div>
          </div>
        </div>

        {/* Table view using visibleKinases */}
        <div className="kd-table-wrapper">
          <div className="kd-table-title-row">
            <h3 className="kd-table-title">Kinase associations for selected disease/phenotype (table view)</h3>

            {visibleKinases.length > 0 && (
              <>
                <button
                  className="kd-export-button btn btn-outline-primary btn-sm"
                  onClick={() =>
                    downloadCsv(
                      `disease_${selectedDisease || "NA"}_kinase_table.csv`,
                      visibleKinases
                    )
                  }
                >
                  Download table (CSV)
                </button>
                <button
                  className="kd-export-button btn btn-outline-primary btn-sm"
                  onClick={() =>
                    downloadDrugDetailsCsv(
                      `disease_${selectedDisease || "NA"}_drug_details.csv`,
                      visibleKinases
                    )
                  }
                  style={{ marginLeft: 8 }}
                >
                  Download drug details (CSV)
                </button>
              </>
            )}
          </div>

          <p className="small text-muted" style={{ margin: "4px 0 10px" }}>
            Table entries may include EFO disease, phenotype, trait or measurement-related terms.
          </p>

          <div className="kd-drug-legend">
            <span className="kd-drug-pill kd-drug-approved">Approved</span>
            <span className="kd-legend-text">Marketed / Phase 4</span>

            <span className="kd-drug-pill kd-drug-investigational">
              Investigational
            </span>
            <span className="kd-legend-text">Phase 1–3 / Experimental</span>

            <span className="kd-drug-pill kd-drug-withdrawn">Withdrawn</span>
            <span className="kd-legend-text">Removed from use</span>

            <div className="kd-legend-help">
              Hover pills to see: phase, black-box warnings, action type &amp;
              mechanism.
            </div>
          </div>

          {visibleKinases.length === 0 ? (
            <div className="kd-table-empty">
              No kinases within this score range / max-count. Try changing the
              score sliders or increasing &quot;max kinases displayed&quot;.
            </div>
          ) : (
            <table className="kd-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Gene</th>
                  <th>UniProt</th>
                  <th>Association</th>
                  <th>Score</th>
                  <th>Expression</th>
                  <th>Drugs</th>
                  <th>Approved</th>
                  <th>Has approved?</th>
                  <th>Drug names</th>
                  <th>Data sources</th>
                </tr>
              </thead>
              <tbody>
                {visibleKinases.map((k, idx) => {
                  const level = k.association_level || "";
                  let levelClass = "";
                  if (level === "high") levelClass = "kd-badge-high";
                  else if (level === "medium") levelClass = "kd-badge-med";
                  else if (level === "low") levelClass = "kd-badge-low";

                  const gene =
                    k.gene || k.approvedSymbol || k.uniprot || "NA";

                  const scoreStr =
                    typeof k.score === "number" && !Number.isNaN(k.score)
                      ? k.score.toFixed(3)
                      : "NA";

                  return (
                    <tr key={`${k.uniprot}-${idx}`} className="kd-table-row">
                      <td>{idx + 1}</td>
                      <td>{gene}</td>
                      <td>
                        {k.uniprot ? (
                          <button
                            className="kd-link-button"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.open(
                                `/results?uniprot_id=${encodeURIComponent(
                                  k.uniprot
                                )}`,
                                "_blank",
                                "noopener,noreferrer"
                              );
                            }}
                          >
                            {k.uniprot}
                          </button>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td>
                        {level ? (
                          <span className={`kd-badge ${levelClass}`}>
                            {level}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="kd-table-score">{scoreStr}</td>

                      <td className="kd-table-expression">
                        {k.expr_log2fc != null && k.expr_direction ? (
                          <span
                            className={
                              "kd-exp-badge " +
                              (k.expr_direction === "up"
                                ? "kd-exp-up"
                                : k.expr_direction === "down"
                                ? "kd-exp-down"
                                : "")
                            }
                            title={
                              `log2FC: ${k.expr_log2fc.toFixed(
                                2
                              )} (${k.expr_direction})` +
                              (k.expr_n_support
                                ? `, n=${k.expr_n_support}`
                                : "")
                            }
                          >
                            {k.expr_direction === "up"
                              ? "↑"
                              : k.expr_direction === "down"
                              ? "↓"
                              : "±"}{" "}
                            {k.expr_log2fc.toFixed(2)}
                          </span>
                        ) : (
                          <span className="kd-exp-none">
                            No DE evidence
                          </span>
                        )}
                      </td>

                      <td>{k.n_drugs ?? 0}</td>
                      <td>{k.n_approved ?? 0}</td>
                      <td>{k.has_approved_drug ? "yes" : "no"}</td>

                      <td className="kd-table-drugnames">
                        {Array.isArray(k.drug_details) &&
                        k.drug_details.length > 0 ? (
                          <div className="kd-drug-pill-container">
                            {k.drug_details.map((d, i) => {
                              let cls =
                                "kd-drug-pill kd-drug-investigational";
                              let statusLabel = "Investigational";

                              if (d.hasBeenWithdrawn) {
                                cls = "kd-drug-pill kd-drug-withdrawn";
                                statusLabel = "Withdrawn";
                              } else if (d.isApproved) {
                                cls = "kd-drug-pill kd-drug-approved";
                                statusLabel = "Approved";
                              } else if (d.phase != null) {
                                statusLabel = `Phase ${d.phase}`;
                              }

                              const tooltip = [
                                `Name: ${d.name}`,
                                `Status: ${statusLabel}`,
                                d.phase != null
                                  ? `Max phase: ${d.phase}`
                                  : null,
                                `Black-box warning: ${
                                  d.blackBoxWarning ? "yes" : "no"
                                }`,
                                d.actionType
                                  ? `Action: ${d.actionType}`
                                  : null,
                                d.mechanismOfAction
                                  ? `MoA: ${d.mechanismOfAction}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join("\n");

                              return (
                                <a
                                  key={d.name + i}
                                  href={d.chembl_id ? LINKS.chembl(d.chembl_id) : LINKS.pubchem(d.name)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`${cls} text-decoration-none`}
                                  title={tooltip}
                                >
                                  {d.name}
                                </a>
                              );
                            })}
                          </div>
                        ) : k.drug_names &&
                          String(k.drug_names).trim().length > 0 ? (
                          k.drug_names
                        ) : (
                          "—"
                        )}
                      </td>

                      <td className="kd-table-sources">
                        {k.datasource || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
};

export default Kinase_Disease;
