import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";

import "./Home.css";
import "./navbar.css";

import {
  base_url,
  extension_urls,
  search,
  download_csv,
} from "../config/urls";

/* Public asset (place dna_navbar.jpg inside public/) */
const navbarBg = "/dna_navbar.jpg";

function Navbar() {
  /* Prevent horizontal scroll */
  useEffect(() => {
    document.documentElement.style.overflowX = "hidden";
    document.body.style.overflowX = "hidden";

    return () => {
      document.documentElement.style.overflowX = "";
      document.body.style.overflowX = "";
    };
  }, []);

  /* External data sources */
  const dataSources = [
    { name: "SugiyamaDB", url: "https://esbl.nhlbi.nih.gov/Databases/Kinase_Logos/" },
    { name: "KincoreDB", url: "http://dunbrack.fccc.edu/kincore/download" },
    { name: "HKPocketDB", url: "http://zhaoserver.com.cn/HKPocket/HKPocket.html" },
    { name: "Phosphormer", url: "https://github.com/esbgkannan/phosformer/blob/main/data/reference_human_kinases.csv" },
    { name: "KinaseMD", url: "https://bioinfo.uth.edu/kmd/download.html" },
    { name: "Kinbase", url: "http://kinase.com/web/current/kinbase/genes/SpeciesID/9606/" },
    { name: "Kinhub", url: "http://kinhub.org/kinases.html" },
    { name: "KLIFS", url: "https://klifs.net/api/kinase_names?species=HUMAN" },
    { name: "Pkinfam", url: "https://www.uniprot.org/docs/pkinfam.txt" },
    { name: "Dunbrack MSA", url: "https://static-content.springer.com/esm/art%3A10.1038%2Fs41598-019-56499-4/MediaObjects/41598_2019_56499_MOESM4_ESM.txt" },
    { name: "Dunbrack Kincore", url: "http://dunbrack3.fccc.edu/kincore/static/downloads/text-files/Human_Allgroups_Allspatials_Alldihedrals_All.tab" },
    { name: "UniProt", url: "https://www.uniprot.org/uniprotkb?query=(reviewed:true)+AND+(organism_id:9606)+AND+(family:\"protein kinase superfamily\")" },
  ];

  /* ---------- state ---------- */
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [searchType, setSearchType] = useState("normal");
  const [navCollapsed, setNavCollapsed] = useState(true);

  const [uniprotId, setUniprotId] = useState("");
  const [geneName, setGeneName] = useState("");
  const [blastSequence, setBlastSequence] = useState("");
  const [pocketSequence, setPocketSequence] = useState("");
  const [batchInput, setBatchInput] = useState("");
  const [error, setError] = useState("");

  const dropdownRef = useRef(null);
  const searchDropdownRef = useRef(null);

  const navigate = useNavigate();

  /* ---------- BLAST Search ---------- */
  const handleBlastSearch = (e) => {
    e && e.preventDefault && e.preventDefault();
    setError('');
    if (!blastSequence || !blastSequence.trim()) {
      setError('Please enter a protein sequence for BLAST.');
      return;
    }
    // Prefer passing sequence via state, fallback to query param in BlastResults
    navigate('/blast-results', { state: { sequence: blastSequence.trim() } });
  };

  /* ---------- Batch Search ---------- */
  const handleBatchSearch = (e) => {
    e && e.preventDefault && e.preventDefault();
    setError('');
    if (!batchInput || !batchInput.trim()) {
      setError('Please enter one or more IDs for batch search.');
      return;
    }
    // Normalize separators: accept commas, spaces, newlines, semicolons
    const normalized = batchInput
      .split(/[,;\s]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .join(',');

    // Send as query param 'input'; set type to 'auto' so backend can infer
    const params = new URLSearchParams();
    params.append('input', normalized);
    params.append('type', 'auto');
    navigate(`/batch-results?${params.toString()}`);
  };

  /* Close dropdowns on outside click */
  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
      if (
        searchDropdownRef.current &&
        !searchDropdownRef.current.contains(e.target)
      ) {
        setSearchDropdownOpen(false);
      }
      
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  /* Listen for external requests to open the search dropdown (from Home cards) */
  useEffect(() => {
    function handleOpenSearch(e) {
      const t = e?.detail?.type || 'normal';
      setSearchType(t);
      setSearchDropdownOpen(true);
      // ensure navbar is expanded on small screens so the dropdown is visible
      setNavCollapsed(false);

      // after the dropdown renders, focus the appropriate input
      setTimeout(() => {
        try {
          if (t === 'normal') {
            const el = document.querySelector('input[placeholder="UniProt ID"]');
            if (el) el.focus();
          } else if (t === 'blast') {
            const el = document.querySelector('input[placeholder="Protein sequence"]');
            if (el) el.focus();
          } else if (t === 'batch') {
            const el = document.querySelector('textarea[placeholder="Comma or newline separated IDs"]');
            if (el) el.focus();
          }
        } catch (err) {
          // noop
        }
      }, 80);
    }

    window.addEventListener('openSearch', handleOpenSearch);
    return () => window.removeEventListener('openSearch', handleOpenSearch);
  }, []);

  /* ---------- Download CSV ---------- */
  const handleDownloadCSV = async () => {
    try {
      const res = await fetch(
        `${base_url}${extension_urls}${download_csv}`
      );
      if (!res.ok) throw new Error("Download failed");

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = "KinaseDB.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();

      window.URL.revokeObjectURL(url);
    } catch {
      alert("Failed to download CSV.");
    }
  };

  /* ---------- Normal Search ---------- */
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
        `${base_url}${extension_urls}${search}${params.toString()}`
      );
      if (!res.ok) throw new Error("Not found");

      const data = await res.json();
      const resolvedUniprot = data.uniprot_id || uniprotId;
      if (!resolvedUniprot) throw new Error("No UniProt ID in response");

      const paramsOut = new URLSearchParams();
      paramsOut.append("uniprot_id", resolvedUniprot);
      if (pocketSequence.trim()) {
        paramsOut.append("pocket", pocketSequence.trim());
      }

      window.open(`/results?${paramsOut.toString()}`, "_blank");
    } catch {
      setError("No data found for the provided input.");
    }
  };

  return (
    <nav
      className="navbar navbar-expand-lg navbar-dark"
      style={{ backgroundImage: `url(${navbarBg})`, backgroundSize: 'cover', backgroundRepeat: 'no-repeat' }}
    >
      <div className="container-fluid">
        <a className="navbar-brand" href="/">KinaseDB</a>
        <button
          className={`navbar-toggler ${navCollapsed ? 'collapsed' : ''}`}
          color="#000000"
          type="button"
          aria-controls="navbarSupportedContent"
          aria-expanded={!navCollapsed}
          aria-label="Toggle navigation"
          onClick={() => setNavCollapsed((c) => !c)}
        >
          <span className={`navbar-toggler-icon ${navCollapsed ? '' : 'open'}`} />
        </button>

        <div className={`collapse navbar-collapse ${navCollapsed ? '' : 'show'}`} id="navbarSupportedContent">
          <ul className="navbar-nav me-auto me-lg-0 ms-lg-auto mb-2 mb-lg-0 gap-2 gap-lg-5">
            <li className="nav-item">
              <a className="nav-link" href="/">Home</a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="/kinase_disease">Disease</a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="/kinase_tissue">Tissue</a>
            </li>
            <li className="nav-item position-relative" ref={dropdownRef}>
              <button
                className="nav-link btn btn-link"
                onClick={() => setDropdownOpen((o) => !o)}
                style={{ textDecoration: 'none' }}
              >
                KPS
              </button>
              {dropdownOpen && (
                <div className="card p-2 mt-2 kps-popup" style={{ minWidth: 180, zIndex: 1050 }}>
                  <a
                    className="nav-link"
                    href="/global-kps"
                    onClick={() => setDropdownOpen(false)}
                  >
                    Global KPS
                  </a>
                  <a
                    className="nav-link"
                    href="/kps-explorer"
                    onClick={() => setDropdownOpen(false)}
                  >
                    KPS Explorer
                  </a>
                </div>
              )}
            </li>
            <li className="nav-item">
              <a className="nav-link" href="/tutorial">Tutorial</a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="/download">Download</a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="/rest-api">API</a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="/contact">Contact</a>
            </li>

            <li className="nav-item position-relative" ref={searchDropdownRef}>
              <button
                className="nav-link btn btn-link"
                onClick={() => setSearchDropdownOpen((o) => !o)}
                style={{ textDecoration: 'none' }}
              >
                Search
              </button>

              {/* Floating dropdown content for Search when opened (moved inside li so outside-click detection works) */}
              {searchDropdownOpen && (
                <div className="card p-2 mt-2 search-popup" style={{ minWidth: 280, zIndex: 1050 }}>
                  <div className="btn-group w-100 mb-2" role="group">
                    {[{ type: 'normal', label: 'Normal' }, { type: 'blast', label: 'Sequence search' }, { type: 'batch', label: 'Batch' }].map((opt) => (
                      <button
                        key={opt.type}
                        type="button"
                        className={`btn ${searchType === opt.type ? 'btn-primary' : 'btn-outline-primary'}`}
                        onClick={() => { setSearchType(opt.type); setError(''); }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {searchType === 'normal' && (
                    <form onSubmit={handleSearch} className="">
                      <div className="mb-2 small text-muted">Example: <button type="button" className="btn btn-link p-0" onClick={() => { setUniprotId('P54646'); setGeneName(''); setPocketSequence(''); }}>P54646</button></div>
                      <div className="mb-2 d-grid gap-2">
                        <input value={uniprotId} onChange={(e) => setUniprotId(e.target.value)} placeholder="UniProt ID" className="form-control form-control-sm" />
                        <input value={geneName} onChange={(e) => setGeneName(e.target.value)} placeholder="Gene Name" className="form-control form-control-sm" />
                      </div>
                      <div className="d-grid">
                        <button type="submit" className="btn btn-primary btn-sm">Search</button>
                      </div>
                      {error && <div className="text-danger small mt-2">{error}</div>}
                    </form>
                  )}

                  {searchType === 'blast' && (
                    <form onSubmit={handleBlastSearch} className="">
                      <input value={blastSequence} onChange={(e) => setBlastSequence(e.target.value)} placeholder="Protein sequence" className="form-control form-control-sm mb-2" />
                      <div className="d-grid"><button type="submit" className="btn btn-primary btn-sm">Run sequence search</button></div>
                      {error && <div className="text-danger small mt-2">{error}</div>}
                    </form>
                  )}

                  {searchType === 'batch' && (
                    <form onSubmit={handleBatchSearch} className="">
                      <textarea rows={3} value={batchInput} onChange={(e) => setBatchInput(e.target.value)} placeholder="Comma or newline separated IDs" className="form-control form-control-sm mb-2" />
                      <div className="d-grid"><button type="submit" className="btn btn-primary btn-sm">Run Batch Search</button></div>
                      {error && <div className="text-danger small mt-2">{error}</div>}
                    </form>
                  )}
                </div>
              )}
            </li>
          </ul>

          {/* Place search and other controls to the right on larger screens */}
          <div className="d-flex align-items-center">
            {/* optional download button (kept commented out) */}
            {/* <button className="btn btn-outline-light me-2" onClick={handleDownloadCSV}>Download</button> */}
          </div>

          
        </div>
      </div>
    </nav>
  );
}

export default Navbar;

