import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

import "./Home.css";
import { base_url, extension_urls, search_kinase } from "../config/urls";

function Home() {
  const [uniprotId, setUniprotId] = useState("");
  const [geneName, setGeneName] = useState("");
  const [blastSequence, setBlastSequence] = useState("");
  const [batchInput, setBatchInput] = useState("");
  const [error, setError] = useState("");
  const [searchType, setSearchType] = useState("normal"); // 'normal', 'blast', 'batch'

  const navigate = useNavigate();

  /* ---------- Search handler (kept for backward compatibility) ---------- */
  const handleSearch = async (e) => {
    e.preventDefault();
    setError("");

    if (!uniprotId && !geneName) {
      setError("Please enter UniProt ID or Gene Name.");
      return;
    }

    try {
      const params = new URLSearchParams();
      if (uniprotId) params.append("uniprot_id", uniprotId);
      if (geneName) params.append("gene_name", geneName);

      const res = await fetch(
        `${base_url}${extension_urls}${search_kinase}?${params.toString()}`
      );
      if (!res.ok) throw new Error("Not found");

      const data = await res.json();
      const resolvedUniprot = data.uniprot_id || uniprotId;
      if (!resolvedUniprot) throw new Error("No UniProt ID in response");

      navigate(`/results?uniprot_id=${encodeURIComponent(resolvedUniprot)}`);
    } catch {
      setError("No data found for the provided input.");
    }
  };

  /* ---------- BLAST search ---------- */
  const handleBlastSearch = (e) => {
    e.preventDefault();
    setError("");
    if (!blastSequence || !blastSequence.trim()) {
      setError("Please enter a protein sequence for BLAST.");
      return;
    }
    navigate("/blast-results", { state: { sequence: blastSequence.trim() } });
  };

  /* ---------- Batch search ---------- */
  const handleBatchSearch = (e) => {
    e.preventDefault();
    setError("");
    if (!batchInput || !batchInput.trim()) {
      setError("Please enter one or more IDs for batch search.");
      return;
    }
    const normalized = batchInput
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(",");
    const params = new URLSearchParams();
    params.append("input", normalized);
    params.append("type", "auto");
    navigate(`/batch-results?${params.toString()}`);
  };

  return (
    <div
      className="home-bg"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-start",
      }}
    >
        <div className="home-container">
          <h1
            style={{
              marginBottom: 16,
              color: "var(--main-text)",
              fontWeight: 700,
            }}
          >
            Human Kinase Structural Database
          </h1>

          <p
            style={{
              fontSize: "1.1rem",
              color: "var(--main-text)",
              marginBottom: 0,
              fontWeight: 500,
            }}
          >
            Explore a comprehensive resource for human kinase structures,
            sequences, and annotations. Search by UniProt ID, gene name, or
            protein sequence (BLAST), or perform batch queries. Visualize,
            analyze, and download curated kinase data for research and
            discovery.
          </p>

          <form
            onSubmit={handleSearch}
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              justifyContent: "center",
              marginTop: 24,
              width: "100%",
              maxWidth: 760,
              marginLeft: "auto",
              marginRight: "auto",
            }}
          >
            <input
              value={uniprotId}
              onChange={(e) => setUniprotId(e.target.value)}
              placeholder="UniProt ID (e.g. P54646)"
              aria-label="UniProt ID"
              style={{ flex: "1 1 220px", minWidth: 200, padding: "13px 16px", fontSize: "1.05rem", border: "1px solid #b9cfdb", borderRadius: 8 }}
            />
            <input
              value={geneName}
              onChange={(e) => setGeneName(e.target.value)}
              placeholder="or Gene name (e.g. KIT)"
              aria-label="Gene name"
              style={{ flex: "1 1 220px", minWidth: 200, padding: "13px 16px", fontSize: "1.05rem", border: "1px solid #b9cfdb", borderRadius: 8 }}
            />
            <button
              type="submit"
              style={{ padding: "13px 30px", fontSize: "1.05rem", fontWeight: 600, background: "#0b4a63", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer" }}
            >
              Search
            </button>
          </form>
          {error && (
            <div style={{ color: "#c0392b", marginTop: 10, fontWeight: 500 }}>{error}</div>
          )}

          <div style={{ marginTop: 10, fontSize: "0.92rem", color: "var(--main-text)" }}>
            Try an example:{" "}
            <a
              href="/results?uniprot_id=P10721"
              onClick={(e) => { e.preventDefault(); navigate("/results?uniprot_id=P10721"); }}
              style={{ color: "#0b4a63", fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}
            >
              KIT (P10721)
            </a>
            {" "}or{" "}
            <a
              href="/results?uniprot_id=P54646"
              onClick={(e) => { e.preventDefault(); navigate("/results?uniprot_id=P54646"); }}
              style={{ color: "#0b4a63", fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}
            >
              PRKAA2 (P54646)
            </a>
          </div>

          <div
            style={{
              display: "flex",
              gap: 16,
              flexWrap: "wrap",
              marginTop: 22,
              width: "100%",
              maxWidth: 760,
              marginLeft: "auto",
              marginRight: "auto",
            }}
          >
            <form
              onSubmit={handleBlastSearch}
              style={{ flex: "1 1 340px", background: "rgba(255,255,255,0.92)", borderRadius: 10, padding: 16, textAlign: "left", border: "1px solid #cfe0e7" }}
            >
              <div style={{ fontWeight: 600, marginBottom: 8, color: "#0b4a63" }}>
                Sequence search by protein sequence
              </div>
              <textarea
                value={blastSequence}
                onChange={(e) => setBlastSequence(e.target.value)}
                rows={3}
                placeholder="Paste a protein sequence (single-letter amino acids)"
                aria-label="Protein sequence for BLAST"
                style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #b9cfdb", fontFamily: "monospace", fontSize: "0.9rem", boxSizing: "border-box", resize: "vertical" }}
              />
              <button type="submit" style={{ marginTop: 10, padding: "10px 24px", fontWeight: 600, background: "#0b4a63", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer" }}>
                Run sequence search
              </button>
            </form>

            <form
              onSubmit={handleBatchSearch}
              style={{ flex: "1 1 340px", background: "rgba(255,255,255,0.92)", borderRadius: 10, padding: 16, textAlign: "left", border: "1px solid #cfe0e7" }}
            >
              <div style={{ fontWeight: 600, marginBottom: 8, color: "#0b4a63" }}>
                Batch — search multiple IDs
              </div>
              <textarea
                value={batchInput}
                onChange={(e) => setBatchInput(e.target.value)}
                rows={3}
                placeholder="e.g. P22455, O00141, P54646 (comma, space or newline separated)"
                aria-label="Identifiers for batch search"
                style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #b9cfdb", fontSize: "0.9rem", boxSizing: "border-box", resize: "vertical" }}
              />
              <button type="submit" style={{ marginTop: 10, padding: "10px 24px", fontWeight: 600, background: "#0b4a63", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer" }}>
                Run Batch Search
              </button>
            </form>
          </div>
        </div>

        {/* Feature cards summarizing site capabilities */}
        <div className="features-section" style={{ width: "100%" }}>
          <div className="features-inner" style={{ maxWidth: 1100 }}>
            <div className="cards-grid">
              {[
                {
                  title: "Search Kinases",
                  desc: "Search by UniProt ID or gene name to view kinase details, structures and annotations.",
                  link: "/results",
                },
                {
                  title: "BLAST Sequence Search",
                  desc: "Query with a protein sequence to find similar kinases using BLAST.",
                  link: "/blast",
                },
                {
                  title: "Batch Queries",
                  desc: "Upload or paste lists of identifiers for bulk analysis and results export.",
                  link: "/batch",
                },
                {
                  title: "Kinase-Disease Links",
                  desc: "Explore curated associations between kinases and diseases with visualizations.",
                  link: "/Kinase_Disease",
                },
                {
                  title: "Tissue-centric Plots",
                  desc: "Explore tissue-specific kinase expression and tissue-centric SVG plots and heatmaps.",
                  link: "/kinase_tissue",
                },
                {
                  title: "Global KPS",
                  desc: "View global kinase pocket scores (KPS) across datasets and download summary tables.",
                  link: "/global-kps",
                },
              ].map((f) => (
                <div className="card" key={f.title}>
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                  <button
                    type="button"
                    className="card-btn"
                    onClick={() => {
                      // For Search, BLAST and Batch open the search dropdown in Navbar
                      if (f.link === '/blast') {
                        window.dispatchEvent(new CustomEvent('openSearch', { detail: { type: 'blast' } }));
                        return;
                      }
                      if (f.link === '/batch') {
                        window.dispatchEvent(new CustomEvent('openSearch', { detail: { type: 'batch' } }));
                        return;
                      }
                      if (f.link === '/results') {
                        window.dispatchEvent(new CustomEvent('openSearch', { detail: { type: 'normal' } }));
                        return;
                      }

                      navigate(f.link);
                    }}
                  >
                    Explore
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

      <footer className="home-footer" />
    </div>
  );
}

export default Home;

