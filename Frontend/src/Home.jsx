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

      window.open(
        `/results?uniprot_id=${encodeURIComponent(resolvedUniprot)}`,
        "_blank"
      );
    } catch {
      setError("No data found for the provided input.");
    }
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

