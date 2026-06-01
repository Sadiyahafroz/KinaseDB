// Frontend/src/C/KinaseTree.jsx
import React, { useEffect, useRef, useState, useMemo } from "react";
import * as d3 from "d3";
import {
  base_url,
  extension_urls,
  kinase_disease_lookup_uniprot,
} from "../config/urls";
import { LINKS } from "./utils/externalLinks";

// helper to map Score → category
function categorizeScore(score) {
  const s = parseFloat(score);
  if (Number.isNaN(s)) return "unknown";
  if (s >= 0.7) return "high";
  if (s >= 0.4) return "medium";
  return "low";
}

function toSentenceCase(str) {
  if (!str) return "";
  const lower = String(str).toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

// Props: kinaseId (string), geneName (optional string)
const KinaseTree = ({ kinaseId, geneName }) => {
  const ref = useRef();
  const [diseaseData, setDiseaseData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // filters & root label toggle
  const [scoreFilter, setScoreFilter] = useState({
    high: true,
    medium: true,
    low: true,
  });
  const [showGeneOnRoot, setShowGeneOnRoot] = useState(false);

  // Layout constants
  const legendWidth = 260; // width reserved for legend INSIDE the SVG
  const isHorizontal = true;
  const margin = { top: 40, right: 20, bottom: 40, left: 40 };
  const width = isHorizontal ? 1200 : 1000;
  const initialTreeWidth = Math.max(800, width - legendWidth);
  const defaultHeight = 700;

  // ---------- fetch data ----------
  useEffect(() => {
    if (!kinaseId) return;
    setLoading(true);
    setError(null);

    fetch(
      `${base_url}${extension_urls}${kinase_disease_lookup_uniprot}${encodeURIComponent(
        kinaseId
      )}`
    )
      .then((res) => res.json())
      .then((data) => {
        if (data && data.results && Array.isArray(data.results[0]?.rows)) {
          const sortedRows = [...data.results[0].rows].sort(
            (a, b) => parseFloat(b.Score) - parseFloat(a.Score)
          );
          setDiseaseData(sortedRows);
        } else {
          setDiseaseData([]);
        }
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to fetch disease associations");
        setDiseaseData([]);
        setLoading(false);
      });
  }, [kinaseId]);

  // stats by category
  const levelCounts = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0, total: 0 };
    diseaseData.forEach((d) => {
      const cat = categorizeScore(d.Score);
      if (cat === "high") counts.high += 1;
      else if (cat === "medium") counts.medium += 1;
      else if (cat === "low") counts.low += 1;
      counts.total += 1;
    });
    return counts;
  }, [diseaseData]);

  // ---------- EXPORT HELPERS (SVG/PNG) ----------
  const downloadTreeSvg = () => {
    const container = ref.current;
    if (!container) return;
    const svg = container.querySelector("svg");
    if (!svg) return;

    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svg);

    if (!source.match(/^<svg[^>]+xmlns=/)) {
      source = source.replace(
        "<svg",
        '<svg xmlns="http://www.w3.org/2000/svg"'
      );
    }

    const blob = new Blob([source], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kinase_${kinaseId || "NA"}_disease_tree.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadTreePng = () => {
    const container = ref.current;
    if (!container) return;
    const svg = container.querySelector("svg");
    if (!svg) return;

    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svg);

    if (!source.match(/^<svg[^>]+xmlns=/)) {
      source = source.replace(
        "<svg",
        '<svg xmlns="http://www.w3.org/2000/svg"'
      );
    }

    const svgBlob = new Blob([source], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);

      canvas.toBlob((blob) => {
        if (!blob) return;
        const pngUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `kinase_${kinaseId || "NA"}_disease_tree.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(pngUrl);
      });
    };

    img.src = url;
  };

  // ---------- D3 rendering ----------
  useEffect(() => {
    d3.select(ref.current).selectAll("*").remove();
    if (!kinaseId || diseaseData.length === 0) return;

    // Helper for wrapping lines
    const wrapLines = (text = "", maxChars = 18) => {
      if (!text) return [""];
      const words = String(text).split(/\s+/);
      const lines = [];
      let line = [];
      let len = 0;
      for (const w of words) {
        if (len + w.length + (line.length > 0 ? 1 : 0) > maxChars) {
          if (line.length) lines.push(line.join(" "));
          line = [w];
          len = w.length;
        } else {
          line.push(w);
          len += (line.length > 1 ? 1 : 0) + w.length;
        }
      }
      if (line.length) lines.push(line.join(" "));
      return lines;
    };

    // Build children with category + filtering
    const allChildren = diseaseData.map((d) => {
      const score = parseFloat(d.Score);
      const category = categorizeScore(score);

      const rawName = d.Disease_Name || d.Disease || "Unknown Disease Name";
      const displayName = toSentenceCase(rawName); // sentence case

      return {
        id: d.Disease_ID || "Unknown Disease",
        name: displayName,          // used for the label
        diseaseName: rawName,       // keep original for tooltip
        score,
        category,
        datasource: d.Datasource_Scores,
      };
    });

    const filteredChildren = allChildren.filter((child) => {
      if (child.category === "high") return scoreFilter.high;
      if (child.category === "medium") return scoreFilter.medium;
      if (child.category === "low") return scoreFilter.low;
      // keep unknowns always
      return true;
    });

    const root = {
      name:
        showGeneOnRoot && geneName ? `${geneName} (${kinaseId})` : kinaseId,
      children: filteredChildren,
    };

    // container / layout computations
    const parentNode = ref.current && ref.current.parentNode;
    const containerAvailable =
      parentNode && parentNode.clientWidth
        ? parentNode.clientWidth
        : window.innerWidth;
    const maxTreeAllowed = Math.max(
      600,
      containerAvailable - legendWidth - 80
    );
    let treeWidth = Math.min(initialTreeWidth, maxTreeAllowed);

    const treeAreaFraction = 0.68;
    let treeAreaWidth = Math.floor(treeWidth * treeAreaFraction);
    let labelAreaWidth =
      treeWidth - treeAreaWidth - margin.left - margin.right;

    const approxPxPerChar = 8;
    const maxLabelCharsObserved = (root.children || []).reduce((m, c) => {
      const longestLineLen = wrapLines(c.name, 40).reduce(
        (a, b) => Math.max(a, b.length),
        0
      );
      return Math.max(m, longestLineLen);
    }, 0);
    const estimatedLabelNeeded = Math.max(
      120,
      Math.ceil(maxLabelCharsObserved * approxPxPerChar) + 24
    );

    if (labelAreaWidth < estimatedLabelNeeded) {
      const extraNeeded = estimatedLabelNeeded - labelAreaWidth;
      treeWidth = Math.min(treeWidth + extraNeeded, maxTreeAllowed);
      treeAreaWidth = Math.floor(treeWidth * treeAreaFraction);
      labelAreaWidth =
        treeWidth - treeAreaWidth - margin.left - margin.right;
    }

    const labelPaddingPx = 18;
    const availableLabelPx = Math.max(80, labelAreaWidth - labelPaddingPx);
    const computedLeafMaxChars = Math.max(
      8,
      Math.floor(availableLabelPx / approxPxPerChar)
    );

    const leafLinePx = 18;
    const minGap = 36;
    const spacingFactor = 1.4;
    const extraBottomPadding = 80;

    const tempLeaves = (root.children || []).map((c) => {
      const lines = wrapLines(c.name, computedLeafMaxChars);
      return { linesCount: Math.max(1, lines.length), text: c.name };
    });

    const perLeafHeight = tempLeaves.map((l) => {
      const base = Math.max(minGap, l.linesCount * leafLinePx + 12);
      return base * spacingFactor;
    });
    const totalLeafHeight = perLeafHeight.reduce((a, b) => a + b, 0) || 1;

    let svgHeight = defaultHeight;
    const availableHeight = defaultHeight - margin.top - margin.bottom;
    if (totalLeafHeight + 60 > availableHeight) {
      svgHeight =
        margin.top + margin.bottom + totalLeafHeight + extraBottomPadding;
    }
    svgHeight = Math.max(svgHeight, 520);
    svgHeight = Math.min(svgHeight, 3000);

    // total SVG width = tree width + legend width
    const totalSvgWidth = treeWidth + legendWidth;

    const treeLayout = d3
      .tree()
      .size(
        isHorizontal
          ? [svgHeight - margin.top - margin.bottom, treeAreaWidth]
          : [treeAreaWidth, svgHeight - margin.top - margin.bottom]
      )
      .separation((a, b) => (a.parent === b.parent ? 1 : 1.2));

    const hierarchy = d3.hierarchy(root);
    treeLayout(hierarchy);

    const leaves = hierarchy.leaves();
    const leafHeights = leaves.map((leaf, i) => {
      const name = leaf.data.name || "";
      const lc = tempLeaves.find((t) => t.text === name);
      const lines = lc ? lc.linesCount : 1;
      const base = Math.max(minGap, lines * leafLinePx + 12);
      return base * spacingFactor;
    });

    let centers = [];
    let cur = 0;
    for (let i = 0; i < leafHeights.length; i++) {
      cur += leafHeights[i] / 2;
      centers.push(cur);
      cur += leafHeights[i] / 2;
    }
    const totalNeeded = cur || 1;
    const verticalScale =
      (svgHeight - margin.top - margin.bottom) / totalNeeded;
    const leafCenters = centers.map((v) => v * verticalScale);

    leaves.forEach((leaf, i) => {
      leaf.x = leafCenters[i];
    });
    hierarchy.descendants().forEach((node) => {
      if (!node.children || node.children.length === 0) return;
      const meanX = d3.mean(node.leaves(), (l) => l.x);
      node.x = meanX;
    });

    const svg = d3
      .select(ref.current)
      .append("svg")
      .attr("width", totalSvgWidth)
      .attr("height", svgHeight)
      .style("background", "white");

    const g = svg
      .append("g")
      .attr("transform", `translate(${margin.left}, ${margin.top})`);

    // LINKS
    g.selectAll(".link")
      .data(hierarchy.links())
      .enter()
      .append("path")
      .attr("class", "link")
      .attr(
        "d",
        isHorizontal
          ? d3.linkHorizontal().x((d) => d.y).y((d) => d.x)
          : d3.linkVertical().x((d) => d.x).y((d) => d.y)
      )
      .style("fill", "none")
      .style("stroke", (d) =>
        d.target.data.score
          ? d3.interpolateViridis(d.target.data.score)
          : "#999"
      )
      .style("stroke-width", (d) =>
        d.target.data.score ? 2 + d.target.data.score * 6 : 2
      )
      .style("opacity", 0.9);

    // NODES
    const node = g
      .selectAll(".node")
      .data(hierarchy.descendants())
      .enter()
      .append("g")
      .attr("class", "node")
      .attr("transform", (d) =>
        isHorizontal
          ? `translate(${d.y}, ${d.x})`
          : `translate(${d.x}, ${d.y})`
      );

    node
      .append("circle")
      .attr("r", (d) => (d.data.score ? 8 + d.data.score * 12 : 14))
      .style("fill", (d) =>
        d.data.score ? d3.interpolateViridis(d.data.score) : "steelblue"
      )
      .style("stroke", "white")
      .style("stroke-width", 3)
      .style("filter", "drop-shadow(0px 2px 4px rgba(0,0,0,0.25))")
      .style("cursor", (d) => (d.depth === 0 ? "pointer" : "default"))
      .on("mouseover", function (event, d) {
        if (d.data.score) {
          d3.select(this)
            .transition()
            .duration(180)
            .attr("r", d.data.score ? 12 + d.data.score * 16 : 20);
          const tooltip = d3
            .select("body")
            .append("div")
            .attr("class", "tooltip")
            .style("position", "absolute")
            .style("background", "rgba(0,0,0,0.9)")
            .style("color", "white")
            .style("padding", "10px")
            .style("border-radius", "6px")
            .style("font-size", "13px")
            .style("pointer-events", "none")
            .style("z-index", "1000");

          tooltip
            .html(
              `
            <strong>Disease Name: ${d.data.diseaseName}</strong><br/>
            <span style="color: #ffd700;">Score: ${d.data.score?.toFixed(
              3
            )}</span><br/>
            <span style="color: #e0e0e0;">Disease ID: ${
              d.data.id
            }</span><br/>
            <span style="color: #e0e0e0;">Data Sources: ${
              d.data.datasource
            }</span>
          `
            )
            .style("left", event.pageX + 12 + "px")
            .style("top", event.pageY - 12 + "px");
        }
      })
      .on("mouseout", function () {
        d3.select(this)
          .transition()
          .duration(180)
          .attr("r", (d) => (d.data.score ? 8 + d.data.score * 12 : 14));
        d3.selectAll(".tooltip").remove();
      })
      .on("click", function (event, d) {
        if (d.depth === 0 && kinaseId) {
          const url = `https://www.uniprot.org/uniprotkb/${kinaseId}`;
          window.open(url, "_blank", "noopener,noreferrer");
        } else if (d.depth > 0) {
          window.open(LINKS.efo(d.data.id), "_blank", "noopener,noreferrer");
        }
      });

    node
      .append("text")
      .attr("x", (d) => (d.children ? -30 : isHorizontal ? 25 : 0))
	// Merge Conflict
      .attr("y", (d) => (d.children ? 40 : isHorizontal ? 0 : 0))
      .attr("text-anchor", (d) =>
        d.children ? "start" : isHorizontal ? "start" : "middle"
      )
      .style("font-size", (d) => (d.children ? "18px" : "15px"))
      .style("font-weight", (d) => (d.children ? "700" : "600"))
      .style("fill", (d) => (d.children ? "#2c3e50" : "#34495e"))
      .style("paint-order", "stroke")
      .style("stroke", "white")
      .style("stroke-width", "3px")
      .style("cursor", (d) => (d.depth === 0 ? "pointer" : "default"))
      .on("click", function (event, d) {
        if (d.depth === 0 && kinaseId) {
          const url = `https://www.uniprot.org/uniprotkb/${kinaseId}`;
          window.open(url, "_blank", "noopener,noreferrer");
        } else if (d.depth > 0) {
          window.open(LINKS.efo(d.data.id), "_blank", "noopener,noreferrer");
        }
      })
      .each(function (d) {
        d3.select(this).selectAll("tspan").remove();
        if (d.children) {
          const lines = wrapLines(d.data.name, 28);
          lines.forEach((l, i) => {
            d3.select(this)
              .append("tspan")
              .attr("x", -30)
              .attr("dy", i === 0 ? "0" : "1.2em")
              .style("font-size", "18px")
              .text(l);
          });
        } else {
          const nameText = d.data.name || "";
	  const lines = wrapLines(d.data.name, computedLeafMaxChars);
	  const textSel = d3.select(this); 
          lines.forEach((l, i) => {
            textSel
              .append("tspan")
              .attr("x", isHorizontal ? 25 : 0)
              .attr("dy", i === 0 ? "0" : "1.25em")
              .style("font-size", "15px")
              .text(l);
          });
	  // small grey score line under the name
          const s = d.data.score;
          if (typeof s === "number" && !Number.isNaN(s)) {
            const scoreStr = s.toFixed(3);
            textSel
              .append("tspan")
              .attr("x", isHorizontal ? 25 : 0)
              .attr("dy", "1.2em")
              .style("font-size", "11px")
              .style("fill", "#6b7280") // grey
              .text(`Score: ${scoreStr}`);
           }
        }
      }) ;

    // TITLE
    svg
      .append("text")
      .attr("x", treeWidth / 2)
      .attr("y", 22)
      .attr("text-anchor", "middle")
      .style("font-size", "18px")
      .style("font-weight", "bold")
      .style("fill", "#2c3e50")
      .text(`${kinaseId} → Disease & Phenotype Associations`);

    // LEGEND INSIDE SVG (so it gets exported)
    const legendItems = [
      { label: "High (≥0.7)", color: d3.interpolateViridis(0.85) },
      { label: "Medium (0.4–0.7)", color: d3.interpolateViridis(0.55) },
      { label: "Low (<0.4)", color: d3.interpolateViridis(0.25) },
    ];

    const legendX = treeWidth - 10; // start of legend area
    const legendY = margin.top + 10;

    const legendGroup = svg
      .append("g")
      .attr("transform", `translate(${legendX}, ${legendY})`);

    legendGroup
      .append("text")
      .text("Association Strength")
      .attr("x", 0)
      .attr("y", 0)
      .attr("text-anchor", "start")
      .style("font-size", "14px")
      .style("font-weight", "600")
      .style("fill", "#2c3e50");

    const legendEntry = legendGroup
      .selectAll(".legend-item")
      .data(legendItems)
      .enter()
      .append("g")
      .attr("class", "legend-item")
      .attr("transform", (_d, i) => `translate(0, ${20 + i * 26})`);

    legendEntry
      .append("circle")
      .attr("r", 7)
      .attr("cx", 0)
      .attr("cy", 0)
      .style("fill", (d) => d.color)
      .style("stroke", "white")
      .style("stroke-width", 2);

    legendEntry
      .append("text")
      .attr("x", 16)
      .attr("y", 4)
      .text((d) => d.label)
      .style("font-size", "12px")
      .style("fill", "#34495e");


    // ensure parent wide enough
    try {
      const container = ref.current;
      if (container && container.style && parentNode) {
        const desired = Math.min(
          totalSvgWidth + 40,
          parentNode.clientWidth
        );
        parentNode.style.minWidth = `${desired}px`;
      }
    } catch (e) {
      // ignore
    }
  }, [kinaseId, diseaseData, scoreFilter, showGeneOnRoot, geneName]);

  // ---------- RENDER ----------
  if (!kinaseId) return null;

  const exportBtnStyle = {
    padding: "4px 10px",
    fontSize: 12,
    borderRadius: 6,
    border: "1px solid #2366a8",
    background: "white",
    color: "#2366a8",
    cursor: "pointer",
    fontWeight: 600,
  };

  return (
    <div style={{ marginTop: 24 }}>
      {/* Stats + filters row */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          marginBottom: 8,
        }}
      >
        <div style={{ fontSize: 14, color: "#2c3e50" }}>
          <strong>Association counts:</strong>{" "}
          <span style={{ marginLeft: 8 }}>
            High: <b>{levelCounts.high}</b> · Medium:{" "}
            <b>{levelCounts.medium}</b> · Low: <b>{levelCounts.low}</b> · Total:{" "}
            <b>{levelCounts.total}</b>
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 12,
          }}
        >
          <label style={{ fontSize: 13 }}>
            <input
              type="checkbox"
              checked={scoreFilter.high}
              onChange={(e) =>
                setScoreFilter((prev) => ({
                  ...prev,
                  high: e.target.checked,
                }))
              }
              style={{ marginRight: 4 }}
            />
            High (≥0.7)
          </label>

          <label style={{ fontSize: 13 }}>
            <input
              type="checkbox"
              checked={scoreFilter.medium}
              onChange={(e) =>
                setScoreFilter((prev) => ({
                  ...prev,
                  medium: e.target.checked,
                }))
              }
              style={{ marginRight: 4 }}
            />
            Medium (0.4–0.7)
          </label>

          <label style={{ fontSize: 13 }}>
            <input
              type="checkbox"
              checked={scoreFilter.low}
              onChange={(e) =>
                setScoreFilter((prev) => ({
                  ...prev,
                  low: e.target.checked,
                }))
              }
              style={{ marginRight: 4 }}
            />
            Low (&lt;0.4)
          </label>

          {/* Root node label toggle */}
          <button
            type="button"
            onClick={() => setShowGeneOnRoot((s) => !s)}
            style={{
              marginLeft: 8,
              padding: "4px 10px",
              fontSize: 12,
              borderRadius: 6,
              border: "1px solid #2366a8",
              background: showGeneOnRoot ? "#2366a8" : "white",
              color: showGeneOnRoot ? "white" : "#2366a8",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            Root label: {showGeneOnRoot ? "Gene + UniProt" : "UniProt only"}
          </button>

          {/* Download buttons */}
          <button
            type="button"
            onClick={downloadTreeSvg}
            style={{ ...exportBtnStyle, marginLeft: 8 }}
          >
            Download tree (SVG)
          </button>
          <button
            type="button"
            onClick={downloadTreePng}
            style={exportBtnStyle}
          >
            Download tree (PNG)
          </button>
        </div>
      </div>

      {/* Single container: SVG (tree + legend) is drawn inside here */}
      <div
        ref={ref}
        style={{
          width: "100%",
          maxWidth: "100%",
          overflowX: "auto",
          marginTop: 8,
          borderRadius: 12,
        }}
      />
    </div>
  );
};

export default KinaseTree;

