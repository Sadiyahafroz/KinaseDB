import React from "react";
import "./Download.css";
import { base_url } from "../config/urls";

function Download() {
  const datasets = [
    {
      dataset: "All 559 kinase annotations",
      format: "CSV / JSON",
      size: "1.2 MB",
      route: "/api/download/kinases",
      contents: "UniProt ID, gene, group, family, PDB, KPS, all metadata"
    },
    {
      dataset: "KPS scores (all kinases)",
      format: "CSV / TSV",
      size: "165 KB",
      route: "/api/download/kps",
      contents: "Global KPS + 8 component scores, tier, best disease"
    },
    {
      dataset: "Kinase–substrate interactions",
      format: "CSV",
      size: "58 MB",
      route: "/api/download/substrates",
      contents: "33,649 validated phosphorylation relationships"
    },
    {
      dataset: "Disease associations",
      format: "CSV",
      size: "680 KB",
      route: "/api/download/disease",
      contents: "127,090 kinase-disease pairs with evidence scores"
    },
    {
      dataset: "Drug tractability",
      format: "CSV",
      size: "19 KB",
      route: "/api/download/drugs",
      contents: "502 kinases with ChEMBL drug annotations"
    },
    {
      dataset: "COSMIC somatic mutations",
      format: "TSV",
      size: "2.5 MB",
      route: "/api/download/cosmic",
      contents: "Per-residue mutation counts, hotspot scores"
    },
    {
      dataset: "Population variants (1000G)",
      format: "CSV",
      size: "444 KB",
      route: "/api/download/variants",
      contents: "7,846 germline variants across 5 populations"
    },
    {
      dataset: "Tissue expression profiles",
      format: "CSV",
      size: "68 KB",
      route: "/api/download/expression",
      contents: "snRNA-seq expression across 625 tissue-cell combos"
    },
    {
      dataset: "Binding pocket descriptors",
      format: "CSV",
      size: "3.2 MB",
      route: "/api/download/pockets",
      contents: "fpocket scores and druggability for all kinases"
    },
    {
      dataset: "All PDB structure files",
      format: "ZIP",
      size: "Large",
      route: "/api/download/pdb-files",
      contents: "Bulk archive of AlphaFold, Modeller, and UniProt PDB structures"
    }
  ];

  const handleDownload = (route) => {
    // Ensure we don't accidentally create protocol-relative URLs like '//api/...'
    const cleanBase = base_url.endsWith('/') ? base_url.slice(0, -1) : base_url;
    const url = cleanBase ? `${cleanBase}${route}` : route;
    window.open(url, "_blank");
  };

  return (
    <div className="download-page-container">
      <div className="download-header">
        <h1>Download Datasets</h1>
        <p>Access our comprehensive, meticulously curated datasets for offline analysis and integration.</p>
      </div>

      <div className="download-table-wrapper">
        <table className="download-table">
          <thead>
            <tr>
              <th>Dataset</th>
              <th>Format</th>
              <th>Contents</th>
              <th className="download-action-col">Action</th>
            </tr>
          </thead>
          <tbody>
            {datasets.map((item, index) => (
              <tr key={index}>
                <td className="dataset-name">{item.dataset}</td>
                <td>
                  <span className="format-badge">{item.format}</span>
                </td>
                <td className="dataset-contents">{item.contents}</td>
                <td className="download-action-col">
                  <button
                    className="download-btn"
                    onClick={() => handleDownload(item.route)}
                    title={`Download from ${item.route}`}
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ marginRight: "6px" }}
                    >
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Download
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default Download;
