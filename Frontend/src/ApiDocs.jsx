import React from "react";

/*
  REST API documentation page (added in revision — Reviewer 3.3).
  Lists the public endpoints (Supplementary Table S5). No authentication required.
*/
const BASE = "https://kinasedb.raylab.iiitd.ac.in/api";

const GROUPS = [
  {
    title: "Search and retrieval",
    rows: [
      ["GET", "/search?uniprot_id={id}", "Full kinase entry by UniProt accession"],
      ["GET", "/search?gene_name={symbol}", "Full kinase entry by gene symbol"],
      ["GET", "/kinase?uniprot={id}", "Full kinase entry (compatibility endpoint)"],
      ["POST", "/batch-search", "Batch retrieval by UniProt accession and/or gene symbol"],
      ["POST", "/blast-search", "Smith–Waterman sequence similarity search"],
    ],
  },
  {
    title: "Kinase prioritisation (KPS)",
    rows: [
      ["GET", "/kps-summary", "Global KPS summary table (all kinases)"],
      ["GET", "/global-kps", "Global KPS records with component-level scores"],
    ],
  },
  {
    title: "Disease associations",
    rows: [
      ["GET", "/diseases_v2", "Searchable disease list with kinase associations"],
      ["GET", "/disease/{efo_id}", "Disease metadata by EFO identifier"],
      ["GET", "/disease/{efo_id}/kinases", "Kinases associated with a disease"],
      ["GET", "/kinase/{uniprot_id}/diseases", "Diseases associated with a kinase"],
    ],
  },
  {
    title: "Kinase–substrate interactions",
    rows: [
      ["GET", "/kinase/{uniprot_id}/substrates", "Kinase–substrate records for a kinase"],
      ["GET", "/substrate/{uniprot_id}/kinases", "Kinases targeting a substrate"],
      ["GET", "/kinase-substrates", "Query interactions by kinase or substrate"],
    ],
  },
  {
    title: "Mutations and variants",
    rows: [
      ["GET", "/cosmic/{uniprot_id}", "COSMIC mutation summary and residue-level profile"],
      ["GET", "/cosmic/{uniprot_id}/summary", "COSMIC mutation summary"],
      ["GET", "/cosmic/{uniprot_id}/residues", "COSMIC residue-level mutation counts"],
      ["GET", "/msp/{uniprot_id}/summary", "Mutation-impact summary with pocket annotations"],
      ["GET", "/msp/{uniprot_id}/residues", "Residue-level mutation-impact and pocket membership"],
      ["GET", "/1000genome/by-gene", "Germline variant and population burden data by gene"],
    ],
  },
  {
    title: "Bulk download",
    rows: [["GET", "/download/{dataset}", "Download selected source datasets (CSV/TSV/JSON)"]],
  },
];

export default function ApiDocs() {
  const wrap = { maxWidth: 1000, margin: "24px auto", padding: "0 16px", color: "#0b3a4a" };
  const th = { textAlign: "left", padding: "10px 12px", background: "#cfeefb", color: "#052934", borderBottom: "1px solid #9fb8c2" };
  const td = { padding: "9px 12px", borderBottom: "1px solid #e6eef3", verticalAlign: "top" };
  const method = (m) => ({
    fontWeight: 700,
    fontSize: "0.8rem",
    color: m === "GET" ? "#0b6e4f" : "#8a4b00",
    background: m === "GET" ? "#e2f6ee" : "#fbeede",
    padding: "2px 8px",
    borderRadius: 4,
  });

  return (
    <div style={wrap}>
      <h2 style={{ color: "#0b4a63" }}>REST API</h2>
      <p style={{ lineHeight: 1.6 }}>
        KinaseDB provides a public REST API for programmatic access. All endpoints below are open (no
        authentication required) and return JSON unless otherwise noted. Prefix each path with the base URL:
      </p>
      <div style={{ background: "#0b2540", color: "#dbeeff", padding: "10px 14px", borderRadius: 6, fontFamily: "monospace", fontSize: "0.95rem", marginBottom: 8 }}>
        {BASE}
      </div>
      <p style={{ lineHeight: 1.6, fontSize: "0.9rem", color: "#456" }}>
        Example: <code style={{ background: "#eef4fb", padding: "2px 6px", borderRadius: 4 }}>{`${BASE}/search?uniprot_id=P00533`}</code>
      </p>

      {GROUPS.map((g) => (
        <div key={g.title} style={{ marginTop: 24 }}>
          <h3 style={{ color: "#0b4a63", marginBottom: 8 }}>{g.title}</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem", border: "1px solid #cfe0e7" }}>
              <thead>
                <tr>
                  <th style={{ ...th, width: 70 }}>Method</th>
                  <th style={{ ...th, width: 320 }}>Endpoint</th>
                  <th style={th}>Description</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r[1]}>
                    <td style={td}><span style={method(r[0])}>{r[0]}</span></td>
                    <td style={{ ...td, fontFamily: "monospace", fontSize: "0.88rem" }}>{r[1]}</td>
                    <td style={td}>{r[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <p style={{ marginTop: 24, fontSize: "0.9rem", color: "#678", lineHeight: 1.6 }}>
        Bulk downloads of all data layers (kinase annotations, KPS scores, kinase–substrate interactions,
        disease associations, mutation profiles and structural files) are also available from the{" "}
        <a href="/download">Download</a> page.
      </p>
    </div>
  );
}
