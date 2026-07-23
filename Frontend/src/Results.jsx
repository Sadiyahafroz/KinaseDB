// Results.jsx
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import "./Results.css";
import Navbar from "./Navbar";
import KinaseTree from "./KinaseTree";
import KinasePlot from "./KinasePlot";
import KinaseDiseaseSection from "./KinaseDiseaseSection";
import MspPanel from "./MspPanel_backup.jsx";
import KinaseAnnotationPanel from "./KinaseAnnotationPanel";
import CosmicLollipopPanel from "./CosmicLollipopPanel";
import { LINKS } from "./utils/externalLinks";

// Base URL configuration
const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

// Evidence class for a kinase-substrate interaction (added in revision - Reviewer 3.1)
function substrateEvidence(source, hasSite) {
  const s = String(source || "").toLowerCase();
  // OmniPath relationship records carry no phosphosite -> relationship-only.
  // All other site-resolved records (PhosphoSitePlus / Kinet / Phosformer-curated
  // reference set, which is experimentally curated) are experimental.
  if (s.includes("omnipath") && !hasSite) return { label: "Relationship-only", color: "#4a4a4a", bg: "#eceff1" };
  if (hasSite) return { label: "Experimental", color: "#0b6e4f", bg: "#e2f6ee" };
  return { label: "Relationship-only", color: "#4a4a4a", bg: "#eceff1" };
}

// Helper for paginating arrays
function paginate(array, page_size, page_number) {
  return array.slice((page_number - 1) * page_size, page_number * page_size);
}

function parseResultFromSearchParams(searchParams) {
  const fields = [
    "uniprot_id", "pdb", "sequence", "gene names (primary)", "protein names",
    "kinase name", "group", "length", "protein families", "data_sources",
    "EC_number", "All_Gene_Names", "substrates", "pocket", "pdb_pocket",
    "pocket_residues_y", "all_domains", "hgnc_id", "ensembl_gene_id", "ensembl_protein_id"
  ];
  const result = {};
  fields.forEach((f) => {
    if (searchParams.has(f)) {
      result[f] = searchParams.get(f);
    }
  });
  return Object.keys(result).length > 0 ? result : null;
}

function Results() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const resultRef = useRef(null);

  const [result, setResult] = useState(() => {
    if (location.state?.result) return location.state.result;
    return parseResultFromSearchParams(searchParams);
  });

  const uniprotId = result?.uniprot_id;

  // State Management
  const [substrateDetails, setSubstrateDetails] = useState(null);
  const [residueAnno, setResidueAnno] = useState(null);
  const [signalingAnno, setSignalingAnno] = useState(null);
  const [substratePage, setSubstratePage] = useState(1);
  const [substrateLoading, setSubstrateLoading] = useState(false);
  const [substrateError, setSubstrateError] = useState(null);
  const [kinaseMutations, setKinaseMutations] = useState(null);
  const [mutationPage, setMutationPage] = useState(1);
  const [mutationLoading, setMutationLoading] = useState(false);
  const [mutationError, setMutationError] = useState(null);
  const [showPocketHighlight, setShowPocketHighlight] = useState(false);
  const [showLigands, setShowLigands] = useState(false);
  const [showProteinSurface, setShowProteinSurface] = useState(false);
  const [showNGLModal, setShowNGLModal] = useState(false);
  const [availablePdbs, setAvailablePdbs] = useState([]);
  const [currentPdbPath, setCurrentPdbPath] = useState(null);
  const [showPdbMenu, setShowPdbMenu] = useState(false);
  const [ligandInfo, setLigandInfo] = useState([]);
  const [ligandLoading, setLigandLoading] = useState(false);
  const [ligandError, setLigandError] = useState(null);
  const [fallbackGeneName, setFallbackGeneName] = useState(null);

  const pdbToggleRef = useRef(null);
  const pdbMenuRef = useRef(null);
  const [uniprotPocketMap, setUniprotPocketMap] = useState(null);
  const [alphafoldPocketMap, setAlphafoldPocketMap] = useState(null);
  const [modellerPocketMap, setModellerPocketMap] = useState(null);
  const [pendingHighlight, setPendingHighlight] = useState(null);

  const resolvedGeneName =
    (result && String(result["gene names (primary)"] || "").trim()) ||
    fallbackGeneName ||
    null;

  const highlightRefs = useRef({ small: null, large: null });

  const highlightResidueInViewer = (resnum) => {
    const applyHighlight = (stage, type) => {
      if (!stage) return;
      const component = stage.compList[0];
      if (!component) return;

      if (highlightRefs.current[type]) {
        try {
          component.removeRepresentation(highlightRefs.current[type]);
        } catch (e) {
          // ignore if already removed
        }
        highlightRefs.current[type] = null;
      }

      const sel = `${resnum}`;
      const repr = component.addRepresentation("ball+stick", {
        sele: sel,
        color: "#FF4136",
        opacity: 0.9,
      });
      highlightRefs.current[type] = repr;
      component.autoView(sel, 1000);
    };

    applyHighlight(window.nglStage, 'small');
    applyHighlight(window.nglStageLarge, 'large');
  };

  const toggleDefaultLigandRepresentation = (component, visible) => {
    if (!component || !Array.isArray(component.reprList)) return;

    component.reprList.forEach((repr) => {
      try {
        const params = typeof repr.getParameters === "function" ? repr.getParameters() : null;
        const sele = params && typeof params.sele === "string" ? params.sele.trim().toLowerCase() : "";
        if (typeof repr.getType === "function" && repr.getType() === "ball+stick" && sele === "ligand") {
          repr.setVisibility(visible);
        }
      } catch (error) {
        console.warn("Error toggling ligand representation:", error);
      }
    });
  };

  const getProteinSurfaceParams = (component) => {
    const baseParams = {
      sele: "polymer",
      opacity: 0.22,
      surfaceType: "ms",
    };

    try {
      const polymerSelection = new window.NGL.Selection("polymer and /0");
      const chainCount = component?.structure?.getChainnameCount?.(polymerSelection);

      if (chainCount === 1) {
        return {
          ...baseParams,
          colorScheme: "residueindex",
          colorScale: "spectral",
          colorReverse: true,
        };
      }
    } catch (error) {
      console.warn("Error resolving protein surface colors:", error);
    }

    return {
      ...baseParams,
      colorScheme: "chainname",
    };
  };

  const handleResidueClick = (resnum) => {
    setShowNGLModal(true);
    if (showNGLModal && window.nglStageLarge && window.nglStageLarge.compList[0]) {
      highlightResidueInViewer(resnum);
    } else {
      setPendingHighlight(resnum);
      highlightResidueInViewer(resnum);
    }
  };

  // Sync state with URL/Navigation
  useEffect(() => {
    if (location.state?.result) {
      setResult(location.state.result);
    } else {
      setResult(parseResultFromSearchParams(searchParams));
    }
  }, [location.state, searchParams]);

  // Fetch full kinase info if needed
  useEffect(() => {
    if (!result || !result.uniprot_id) return;
    const hasDetails = result.sequence || result["gene names (primary)"] || result.pdb || result["protein names"];
    if (hasDetails) return;

    fetch(`${API_BASE}/kinase?uniprot=${encodeURIComponent(result.uniprot_id)}&_=${Date.now()}`, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!data) return;
        setResult((prev) => ({ ...(prev || {}), ...data }));
      })
      .catch((err) => console.error("Failed to fetch kinase info:", err));
  }, [result && result.uniprot_id]);

  // Fetch residue annotations + signaling context (Reviewer 3.1 / 3.2)
  useEffect(() => {
    if (!result || !result.uniprot_id) return;
    const uid = result.uniprot_id;
    fetch("/residue_annotations.json").then((r) => (r.ok ? r.json() : {})).then((j) => setResidueAnno(j[uid] || null)).catch(() => {});
    fetch("/signaling_context.json").then((r) => (r.ok ? r.json() : {})).then((j) => setSignalingAnno(j[uid] || null)).catch(() => {});
  }, [result && result.uniprot_id]);

  // Data Sources List
  const dataSources = [
    { name: "SugiyamaDB", url: "https://esbl.nhlbi.nih.gov/Databases/Kinase_Logos/" },
    { name: "KincoreDB", url: "http://dunbrack.fccc.edu/kincore/download" },
    { name: "HKPocketDB", url: "http://zhaoserver.com.cn/HKPocket/HKPocket.html" },
    { name: "phosformer", url: "https://github.com/esbgkannan/phosformer/blob/main/data/reference_human_kinases.csv" },
    { name: "KinaseMD", url: "https://bioinfo.uth.edu/kmd/download.html" },
    { name: "Kinbase", url: "http://kinase.com/web/current/kinbase/genes/SpeciesID/9606/" },
    { name: "Kinhub", url: "http://kinhub.org/kinases.html" },
    { name: "KLIFS", url: "https://klifs.net/api/kinase_names?species=HUMAN" },
    { name: "Pkinfam", url: "https://www.uniprot.org/docs/pkinfam.txt" },
    { name: "Duntrack MSA", url: "https://static-content.springer.com/esm/art%3A10.1038%2Fs41598-019-56499-4/MediaObjects/41598_2019_56499_MOESM4_ESM.txt" },
    { name: "dunbrack_kincore", url: "http://dunbrack3.fccc.edu/kincore/static/downloads/text-files/Human_Allgroups_Allspatials_Alldihedrals_All.tab" },
    { name: "UniProt", url: "https://www.uniprot.org/uniprotkb?query=%28reviewed%3Atrue%29+AND+%28organism_id%3A9606%29+AND+%28family%3A%22protein+kinase+superfamily%22%29" },
  ];

  // Fetch Substrate Details
  useEffect(() => {
    if (!result || !result.substrates || !result.uniprot_id) return;
    let substrates = result.substrates;
    if (typeof substrates === "string") {
      substrates = substrates.split(",").map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(substrates) || substrates.length === 0) return;

    setSubstrateLoading(true);
    setSubstrateError(null);

    fetch(`${API_BASE}/substrate-details`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ substrates, kinase_id: result.uniprot_id }),
    })
      .then((res) => res.json())
      .then((data) => {
        setSubstrateDetails(data.details || {});
        setSubstrateLoading(false);
      })
      .catch(() => {
        setSubstrateError("Failed to fetch substrate details");
        setSubstrateLoading(false);
      });
  }, [result]);

  // Fetch Kinase Mutations
  useEffect(() => {
    if (!result || !resolvedGeneName) return;

    const primaryGene = resolvedGeneName;

    let altGenes = [];
    if (result.All_Gene_Names) {
      altGenes = result.All_Gene_Names
        .split(/[;,]/)
        .map(g => g.trim())
        .filter(Boolean);
    }

    const geneList = [primaryGene, ...altGenes.filter(g => g !== primaryGene)];

    setMutationLoading(true);
    setMutationError(null);

    let index = 0;

    const tryNext = () => {
      const gene = geneList[index];

      fetch(`${API_BASE}/kinase_varient/${encodeURIComponent(gene)}`)
        .then((res) => res.json())
        .then((data) => {

          // ✅ SAME OLD SUCCESS LOGIC
          if (!data.error) {
            setKinaseMutations(data.data || []);
            setMutationLoading(false);
            return;
          }

          // ❌ if failed → try next
          index++;

          if (index < geneList.length) {
            tryNext();
          } else {
            // ✅ SAME OLD FAILURE LOGIC
            setMutationError(data.error || "Failed to fetch mutation data");
            setKinaseMutations(null);
            setMutationLoading(false);
          }

        })
        .catch(() => {
          index++;

          if (index < geneList.length) {
            tryNext();
          } else {
            setMutationError("Failed to fetch mutation data");
            setKinaseMutations(null);
            setMutationLoading(false);
          }
        });
    };

    tryNext();

  }, [result, resolvedGeneName]);

  useEffect(() => {
    if (!result || !result.uniprot_id) {
      setFallbackGeneName(null);
      return;
    }

    const primary = String(result["gene names (primary)"] || "").trim();
    if (primary) {
      setFallbackGeneName(null);
      return;
    }

    const allGenes = String(result.All_Gene_Names || "")
      .split(/[;,\s]+/)
      .map((g) => g.trim())
      .filter(Boolean);
    if (allGenes.length > 0) {
      setFallbackGeneName(allGenes[0]);
      return;
    }

    const uniprot = result.uniprot_id;
    fetch(`${API_BASE}/cosmic/${encodeURIComponent(uniprot)}/summary`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        const cosmicGene = String(payload?.summary?.GENE_NAME || "").trim();
        setFallbackGeneName(cosmicGene || null);
      })
      .catch(() => setFallbackGeneName(null));
  }, [result && result.uniprot_id, result && result["gene names (primary)"], result && result.All_Gene_Names]);

  // Helper: Parse Pocket Strings
  function parsePocketToNGLSelection(pocketString) {
    if (!pocketString) return null;
    const rawData = pocketString.toString();
    const parts = rawData.split(/[;,\s]+/).map((p) => p.trim()).filter(Boolean);
    const nglSelections = parts
      .map((part) => {
        if (part.includes(":")) {
          const [chain, res] = part.split(":");
          if (chain && res && /^\d+$/.test(res.trim())) {
            return `(:${chain.trim()} and ${res.trim()})`;
          }
        } else if (/^\d+(-\d+)?$/.test(part)) {
          return part;
        }
        return null;
      })
      .filter(Boolean);
    if (nglSelections.length === 0) return null;
    return nglSelections.join("or ");
  }

  // Download Pocket Features
  async function downloadPocketFeatures() {
    if (!result || !result.uniprot_id) {
      alert("No UniProt ID available to select pocket features.");
      return;
    }
    const uniprot = result.uniprot_id;
    const pdbPath = currentPdbPath || `/PDB/uniprot_pdbs/${uniprot}.pdb`;
    let csvRel = "/pocketData/residues_Uniprot.csv";
    if (pdbPath.includes("/alphafold_pdbs/")) csvRel = "/pocketData/residues_Alphafold.csv";
    else if (pdbPath.includes("/modeller_pdbs/")) csvRel = "/pocketData/residues_Modeller.csv";

    try {
      const res = await fetch(csvRel);
      if (!res.ok) throw new Error(`Failed to fetch ${csvRel}`);
      const txt = await res.text();
      const lines = txt.split(/\r?\n/).filter(Boolean);
      if (lines.length === 0) throw new Error("Empty pocket file");
      const header = lines[0];
      const rows = lines.slice(1);
      const filtered = rows.filter((r) => {
        const cols = r.split(',');
        return cols[0] && cols[0].toString().toLowerCase() === uniprot.toLowerCase();
      });
      const outCsv = (filtered.length > 0) ? [header, ...filtered].join('\n') : txt;
      const blob = new Blob([outCsv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${uniprot}_pocket_features.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error downloading pocket features:', err);
      alert('Failed to download pocket features.');
    }
  }

  function parseLigandsFromPdbText(pdbText) {
    if (!pdbText) return [];

    const excluded = new Set(["HOH", "WAT", "DOD"]);
    const ligandMap = new Map();

    pdbText.split(/\r?\n/).forEach((line) => {
      if (!line.startsWith("HETATM")) return;

      const code = line.slice(17, 20).trim();
      if (!code || excluded.has(code)) return;

      const chain = line.slice(21, 22).trim() || "-";
      const residueNumber = line.slice(22, 26).trim() || "-";
      const key = `${code}:${chain}:${residueNumber}`;

      if (!ligandMap.has(key)) {
        ligandMap.set(key, {
          code,
          name: code,
          source: "PDB",
          chains: [chain],
          count: 1,
        });
      }
    });

    return Array.from(ligandMap.values()).sort((a, b) => a.code.localeCompare(b.code));
  }

  // NGL Viewer (Small)
  useEffect(() => {
    if (!result) {
      navigate("/");
      return;
    }
    setTimeout(() => {
      if (resultRef.current) {
        resultRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 100);

    function loadNGL() {
      const nglDiv = document.getElementById("nglViewer");
      if (nglDiv) nglDiv.innerHTML = "";
      if (window.nglStage) {
        try { window.nglStage.removeAllComponents(); } catch (e) { /* ignore */ }
        window.nglStage = null;
      }
      if (result) {
        window.nglStage = new window.NGL.Stage("nglViewer", { backgroundColor: "white" });
        const pdbPath = currentPdbPath || `/PDB/uniprot_pdbs/${result.uniprot_id}.pdb`;
        window.nglStage.loadFile(pdbPath, { defaultRepresentation: true })
          .then((component) => {
            toggleDefaultLigandRepresentation(component, showLigands);
            if (showProteinSurface) {
              component.addRepresentation("surface", getProteinSurfaceParams(component));
            }
            const pocketString = resolvePocketString(pdbPath);
            if (pocketString && showPocketHighlight) {
              try {
                const selectionString = parsePocketToNGLSelection(pocketString);
                if (selectionString) {
                  component.addRepresentation("surface", {
                    sele: selectionString, color: "blue", opacity: 0.5, surfaceType: "mesh", wireframe: true,
                  });
                }
              } catch (error) {
                console.warn("Error parsing pocket residues:", error);
              }
            }
            window.nglStage.autoView();
          })
          .catch(() => {
            if (nglDiv) nglDiv.innerHTML = '<div class="text-danger p-3">PDB file not found.</div>';
          });
      } else {
        if (nglDiv) nglDiv.innerHTML = '<div class="text-danger p-3">PDB not found.</div>';
      }
    }

    if (!window.NGL) {
      const script = document.createElement("script");
      script.src = "/ngl.js";
      script.async = true;
      script.onload = () => loadNGL();
      document.body.appendChild(script);
    } else {
      loadNGL();
    }
    return () => {
      if (window.nglStage) {
        try { window.nglStage.removeAllComponents(); } catch (e) { /* ignore */ }
        window.nglStage = null;
      }
    };
  }, [result, navigate, showPocketHighlight, showLigands, showProteinSurface, currentPdbPath]);

  // Detect Available PDBs
  useEffect(() => {
    if (!result || !result.uniprot_id) return;
    const uniprot = result.uniprot_id;
    const candidateDirs = ["/PDB/alphafold_pdbs", "/PDB/modeller_pdbs", "/PDB/uniprot_pdbs"];
    const labelMap = { "/PDB/alphafold_pdbs": "AlphaFold", "/PDB/modeller_pdbs": `Modeller`, "/PDB/uniprot_pdbs": `RCSB PDB-${result.pdb}` };

    (async () => {
      try {
        const checks = await Promise.all(candidateDirs.map(async (dir) => {
          const path = `${dir}/${uniprot}.pdb`;
          try {
            const res = await fetch(path, { method: "GET" });
            if (!res.ok) return null;
            const txt = await res.text();
            const isHtml = /^\s*<!doctype|^\s*<html|<meta\s|<script\s|<div\s/i.test(txt);
            if (isHtml) return null;
            const hasPdbMarkers = /(^ATOM\s|^HETATM\s|^HEADER\s|^MODEL\s|^TER\s)/m.test(txt);
            return hasPdbMarkers ? path : null;
          } catch (e) { return null; }
        }));
        const items = candidateDirs.map((dir, i) => (checks[i] ? { path: checks[i], label: labelMap[dir] || dir.split("/").pop() } : null)).filter(Boolean);
        if (items.length === 0) {
          const fallback = `/PDB/uniprot_pdbs/${uniprot}.pdb`;
          setAvailablePdbs([{ path: fallback, label: "RCSB PDB" }]);
          setCurrentPdbPath((cur) => cur || fallback);
        } else {
          setAvailablePdbs(items);
          setCurrentPdbPath((cur) => cur || items[0].path);
        }
      } catch (err) {
        const fallback = `/PDB/uniprot_pdbs/${uniprot}.pdb`;
        setAvailablePdbs([{ path: fallback, label: "RCSB PDB" }]);
        setCurrentPdbPath((cur) => cur || fallback);
      }
    })();
  }, [result]);

  // Load Pocket Maps (UniProt / AlphaFold / Modeller)
  useEffect(() => {
    if (!result || !result.uniprot_id) return;
    const loadPocketCsvMap = async (csvPath) => {
      try {
        const res = await fetch(csvPath);
        if (!res.ok) return null;
        const txt = await res.text();
        const lines = txt.split(/\r?\n/).filter(Boolean);
        if (lines.length === 0) return null;
        const header = lines[0].split(',').map((h) => h.trim());
        const idxUniprot = header.findIndex((h) => /uniprot_id/i.test(h));
        const idxBest = header.findIndex((h) => /best_pocket_residues/i.test(h));
        const idxPdb = header.findIndex((h) => /pdb_id|pdb/i.test(h));
        if (idxUniprot < 0 || idxBest < 0) return null;

        const map = {};
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',');
          const uid = (cols[idxUniprot] || '').trim();
          if (!uid) continue;
          const up = uid.toLowerCase();
          const best = (cols[idxBest] || '').trim();
          const pdbid = idxPdb >= 0 ? (cols[idxPdb] || '').trim() : '';
          if (!map[up]) map[up] = { default: '', byPdb: {} };
          if (pdbid) {
            map[up].byPdb[pdbid.toLowerCase()] = best;
          } else if (best) {
            map[up].default = best;
          }
        }
        return map;
      } catch (e) {
        return null;
      }
    };

    (async () => {
      const [uMap, aMap, mMap] = await Promise.all([
        loadPocketCsvMap('/pocketData/residues_Uniprot.csv'),
        loadPocketCsvMap('/pocketData/residues_Alphafold.csv'),
        loadPocketCsvMap('/pocketData/residues_Modeller.csv')
      ]);
      setUniprotPocketMap(uMap);
      setAlphafoldPocketMap(aMap);
      setModellerPocketMap(mMap);
    })();
  }, [result && result.uniprot_id]);

  useEffect(() => {
    if (!result || !currentPdbPath) {
      setLigandInfo([]);
      setLigandError(null);
      setLigandLoading(false);
      return;
    }

    let cancelled = false;

    async function loadLigands() {
      setLigandLoading(true);
      setLigandError(null);

      try {
        if (currentPdbPath.includes('/PDB/uniprot_pdbs/') && result.pdb) {
          const pdbRes = await fetch(currentPdbPath, { method: "GET" });
          if (!pdbRes.ok) {
            if (!cancelled) setLigandInfo([]);
            return;
          }
          const pdbText = await pdbRes.text();
          const isHtml = /^\s*<!doctype|^\s*<html|<meta\s|<script\s|<div\s/i.test(pdbText);
          // const hasPdbMarkers = /(^ATOM\s|^HETATM\s|^HEADER\s|^MODEL\s|^TER\s)/m.test(pdbText);
          // if (isHtml || !hasPdbMarkers) {
          if (isHtml) {
            if (!cancelled) setLigandInfo([]);
            return;
          }
          const pdbId = String(result.pdb).trim().toUpperCase();
          const entryRes = await fetch(`https://data.rcsb.org/rest/v1/core/entry/${pdbId}`);
          if (!entryRes.ok) throw new Error(`RCSB entry fetch failed: ${entryRes.status}`);

          const entryData = await entryRes.json();
          const entityIds = entryData?.rcsb_entry_container_identifiers?.non_polymer_entity_ids || [];

          const ligandItems = await Promise.all(entityIds.map(async (entityId) => {
            try {
              const entityRes = await fetch(`https://data.rcsb.org/rest/v1/core/nonpolymer_entity/${pdbId}/${entityId}`);
              if (!entityRes.ok) return null;
              const entityData = await entityRes.json();

              const code = entityData?.rcsb_nonpolymer_entity_container_identifiers?.nonpolymer_comp_id || entityData?.pdbx_entity_nonpoly?.comp_id || String(entityId);
              const name = entityData?.rcsb_nonpolymer_entity?.pdbx_description || entityData?.pdbx_entity_nonpoly?.name || code;
              const chains = entityData?.rcsb_nonpolymer_entity_container_identifiers?.auth_asym_ids || entityData?.rcsb_nonpolymer_entity_container_identifiers?.asym_ids || [];
              const count = entityData?.rcsb_nonpolymer_entity?.pdbx_number_of_molecules || chains.length || 1;

              return {
                code,
                name,
                source: 'RCSB',
                chains,
                count,
              };
            } catch {
              return null;
            }
          }));

          if (!cancelled) {
            setLigandInfo(ligandItems.filter(Boolean).sort((a, b) => a.code.localeCompare(b.code)));
          }
        } else {
          setLigandInfo([]);
          //const pdbRes = await fetch(currentPdbPath);
          //if (!pdbRes.ok) throw new Error(`PDB fetch failed: ${pdbRes.status}`);
          //const pdbText = await pdbRes.text();
          //const ligands = parseLigandsFromPdbText(pdbText);
          //if (!cancelled) {
          //  setLigandInfo(ligands);
          //}
        }
      } catch (error) {
        if (!cancelled) {
          setLigandInfo([]);
          setLigandError(error instanceof Error ? error.message : 'Failed to load ligands');
        }
      } finally {
        if (!cancelled) {
          setLigandLoading(false);
        }
      }
    }

    loadLigands();

    return () => {
      cancelled = true;
    };
  }, [result, currentPdbPath]);

  // Resolve Pocket String
  function resolvePocketString(pdbPath) {
    if (!result) return null;
    let pocketString = null;
    if (result.pocket_residues_by_pdb && pdbPath) {
      const fname = pdbPath.split('/').pop();
      pocketString = result.pocket_residues_by_pdb[fname] || result.pocket_residues_by_pdb[fname.replace(/\.pdb$/i, '')] || result.pocket_residues_by_pdb[pdbPath];
    }
    if (!pocketString && pdbPath && result.uniprot_id) {
      let sourceMap = null;
      if (pdbPath.includes('/uniprot_pdbs/')) sourceMap = uniprotPocketMap;
      else if (pdbPath.includes('/alphafold_pdbs/')) sourceMap = alphafoldPocketMap;
      else if (pdbPath.includes('/modeller_pdbs/')) sourceMap = modellerPocketMap;

      const entry = sourceMap ? sourceMap[result.uniprot_id.toLowerCase()] : null;
      if (entry) {
        const fname = pdbPath.split('/').pop().replace(/\.pdb$/i, '').toLowerCase();
        if (entry.byPdb && entry.byPdb[fname]) { pocketString = entry.byPdb[fname]; } else if (entry.default) { pocketString = entry.default; }
      }
    }
    if (!pocketString) pocketString = result.pocket_residues_y || result.pocket || null;
    return pocketString;
  }

  // PdbMenu Component
  function PdbMenu({ anchorRef, menuRef, items, onSelect, onClose }) {
    const [pos, setPos] = useState({ top: 0, left: 0, width: 200 });
    useEffect(() => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const scrollY = window.scrollY;
      const scrollX = window.scrollX;
      setPos({ top: r.bottom + scrollY + 5, left: r.left + scrollX, width: Math.max(200, r.width) });
    }, [anchorRef]);

    return (
      <div className="pdb-menu-container" style={{ position: "absolute", top: pos.top, left: pos.left, width: pos.width }} role="menu" ref={menuRef}>
        {(!items || items.length === 0) && <div className="p-3 text-muted">No PDBs found</div>}
        {items.map((it) => (
          <div key={it.path} onClick={() => onSelect(it.path)} className="pdb-menu-item" role="menuitem">
            <div className="fw-bold text-primary" style={{ fontSize: '14px' }}>{it.label}</div>
            <div className="text-muted" style={{ fontSize: '12px' }}>{it.path.split('/').pop()}</div>
          </div>
        ))}
        <div className="p-2 text-end border-top">
          <button onClick={onClose} className="btn btn-sm btn-primary">Close</button>
        </div>
      </div>
    );
  }

  // Large NGL Modal Effect
  useEffect(() => {
    if (!showNGLModal) {
      if (window.nglStageLarge) { try { window.nglStageLarge.removeAllComponents(); } catch (e) { } window.nglStageLarge = null; }
      const largeDiv = document.getElementById("nglViewerLarge");
      if (largeDiv) largeDiv.innerHTML = "";
      return;
    }
    if (!result) return;
    const modalDiv = document.getElementById("nglViewerLarge");
    if (!modalDiv) return;
    modalDiv.innerHTML = "";
    if (window.nglStageLarge) { try { window.nglStageLarge.removeAllComponents(); } catch (e) { } window.nglStageLarge = null; }

    window.nglStageLarge = new window.NGL.Stage("nglViewerLarge", { backgroundColor: "white" });
    const pdbPath = currentPdbPath || `/PDB/uniprot_pdbs/${result.uniprot_id}.pdb`;
    window.nglStageLarge.loadFile(pdbPath, { defaultRepresentation: true }).then((component) => {
      toggleDefaultLigandRepresentation(component, showLigands);
      const pocketString = resolvePocketString(pdbPath);
      if (showProteinSurface) {
        component.addRepresentation("surface", getProteinSurfaceParams(component));
      }
      if (pocketString && showPocketHighlight) {
        try {
          const selectionString = parsePocketToNGLSelection(pocketString);
          if (selectionString) {
            component.addRepresentation("surface", { sele: selectionString, color: "blue", opacity: 0.5, surfaceType: "mesh", wireframe: true });
          }
        } catch (error) { console.warn("Error parsing pocket residues:", error); }
      }
      window.nglStageLarge.autoView();
      if (pendingHighlight) {
        setTimeout(() => highlightResidueInViewer(pendingHighlight), 100);
        setPendingHighlight(null);
      }
    }).catch(() => { modalDiv.innerHTML = '<div class="text-danger p-3">PDB file not found.</div>'; });

    return () => {
      if (window.nglStageLarge) { try { window.nglStageLarge.removeAllComponents(); } catch (e) { } window.nglStageLarge = null; }
      const largeDiv2 = document.getElementById("nglViewerLarge");
      if (largeDiv2) largeDiv2.innerHTML = "";
    };
  }, [showNGLModal, result, showPocketHighlight, showLigands, showProteinSurface, currentPdbPath, uniprotPocketMap, alphafoldPocketMap, modellerPocketMap]);

  // PDB Menu click outside
  useEffect(() => {
    function onDocClick(e) {
      if (!showPdbMenu) return;
      const node = pdbToggleRef.current;
      const menuNode = pdbMenuRef.current;
      if (!node) return;
      if (node.contains(e.target)) return;
      if (menuNode && menuNode.contains(e.target)) return;
      setShowPdbMenu(false);
    }
    if (showPdbMenu) document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [showPdbMenu]);

  if (!result) {
    return (
      <div className="container py-5 text-center">
        <h3>No kinase selected.</h3>
      </div>
    );
  }

  const currentPdbPathLocal = currentPdbPath || `/PDB/uniprot_pdbs/${result.uniprot_id}.pdb`;
  const currentPocketDesc = resolvePocketString(currentPdbPathLocal);
  const hasPocket = !!currentPocketDesc;

  const RARE_THRESHOLD = 0.01;

  const isRare = (value) => {
    const num = parseFloat(value);
    return !isNaN(num) && num < RARE_THRESHOLD && num > 0;
  };

  const renderPopulationCell = (value, key) => {
    const rare = isRare(value);

    return (
      <td
        key={key}
        className="text-center"
        style={{
          backgroundColor: rare ? "#ffe5e5" : undefined,
          color: rare ? "#d32f2f" : undefined,
          fontWeight: rare ? "600" : undefined
        }}
        title={rare ? "Rare variant (<0.01)" : ""}
      >
        {value || "N/A"}
      </td>
    );
  };

  return (
    <div className="page-background">
      {/* <Navbar /> */}

      <div className="container-fluid py-4" style={{ maxWidth: 1300 }}>
        <h1 className="page-title">Human Kinase UniProt Search</h1>

        {/* Top Layout: Structure + Info */}
        <div ref={resultRef} className="premium-card">
          <div className="row g-4 justify-content-center">

            {/* Left Column: Structure Box */}
            <div className="col-lg-6 col-12">
              <div className="inner-box">

                {/* NGL Viewer Wrapper */}
                <div className="ngl-viewer-wrapper">
                  {/* Header Controls */}
                  <div style={{ position: "absolute", left: 12, top: 12, zIndex: 2, display: "flex", gap: 8, alignItems: "center", pointerEvents: "auto" }}>
                    <div ref={pdbToggleRef} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <button
                        onClick={() => setShowPdbMenu((s) => !s)}
                        className="btn btn-primary btn-sm d-flex align-items-center shadow-sm"
                        style={{ fontWeight: 700, minWidth: 160 }}
                      >
                        <span>
                          {(() => {
                            const sel = availablePdbs.find((it) => it.path === currentPdbPath);
                            return sel ? sel.label : "Select PDB";
                          })()}
                        </span>
                        <span className="ms-2 opacity-75">▾</span>
                      </button>
                      {showPdbMenu && typeof document !== "undefined" && createPortal(
                        <PdbMenu anchorRef={pdbToggleRef} menuRef={pdbMenuRef} items={availablePdbs} onSelect={(p) => { setCurrentPdbPath(p); setShowPdbMenu(false); }} onClose={() => setShowPdbMenu(false)} />,
                        document.body
                      )}
                    </div>
                  </div>

                  <div style={{ position: "absolute", right: 12, top: 12, zIndex: 3 }}>
                    <button onClick={() => setShowNGLModal(true)} className="btn btn-primary btn-sm shadow-sm">
                      Expand 🔍
                    </button>
                  </div>

                  {/* Actual Viewer Div */}
                  <div id="nglViewer"></div>

                  {/* Download Button */}
                  <div style={{ position: "absolute", right: 12, bottom: 12, zIndex: 1002 }}>
                    <a
                      href={currentPdbPath || `/PDB/uniprot_pdbs/${result.uniprot_id}.pdb`}
                      download={(currentPdbPath || `/PDB/uniprot_pdbs/${result.uniprot_id}.pdb`).split('/').pop()}
                      className="btn btn-primary btn-sm shadow-sm"
                      title="Download displayed PDB"
                    >
                      ⬇️
                    </a>
                  </div>
                </div>

                {/* Bottom Controls */}
                <div className="viewer-controls-row mb-3">
                  <div className="viewer-controls-left viewer-controls-toggle-row">
                    <div className="d-flex align-items-center gap-2">
                      <span className="fw-bold text-primary" style={{ fontSize: 14 }}>Surface:</span>
                      <button
                        onClick={() => setShowProteinSurface((s) => !s)}
                        className={`btn btn-sm ${showProteinSurface ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ fontSize: 12, fontWeight: 600 }}
                      >
                        {showProteinSurface ? "ON" : "OFF"}
                      </button>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      <span className="fw-bold text-primary" style={{ fontSize: 14 }}>Ligands:</span>
                      <button
                        onClick={() => setShowLigands((s) => !s)}
                        className={`btn btn-sm ${showLigands ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ fontSize: 12, fontWeight: 600 }}
                      >
                        {showLigands ? "ON" : "OFF"}
                      </button>
                    </div>
                    {hasPocket && (
                      <div className="d-flex align-items-center gap-2">
                        <span className="fw-bold text-primary" style={{ fontSize: 14 }}>Pocket Highlight:</span>
                        <button
                          onClick={() => {
                            const newState = !showPocketHighlight;
                            setShowPocketHighlight(newState);
                            setTimeout(() => { /* Re-init logic handled in effect via dependency change */ }, 100);
                          }}
                          className={`btn btn-sm ${showPocketHighlight ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ fontSize: 12, fontWeight: 600 }}
                        >
                          {showPocketHighlight ? "ON" : "OFF"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {hasPocket && (
                  <div className="viewer-controls-action-row mb-3">
                    <button onClick={downloadPocketFeatures} className="btn btn-info text-white btn-sm fw-bold shadow-sm d-flex align-items-center gap-2">
                      <span>📥</span>
                      <span style={{ fontSize: 13 }}>Pocket Features</span>
                    </button>
                  </div>
                )}

                {/* Sequence */}
                <div className="mt-auto">
                  <div className="fw-bold text-primary mb-1">Sequence:</div>
                  <div className="sequence-box">
                    {result.sequence}
                  </div>
                  <div className="fw-bold text-primary mt-3 mb-1">Ligands:</div>
                  <div className="sequence-box" style={{ whiteSpace: 'normal' }}>
                    {ligandLoading && <span>Loading ligands...</span>}
                    {!ligandLoading && ligandError && <span>{ligandError}</span>}
                    {!ligandLoading && !ligandError && ligandInfo.length === 0 && <span>No ligands found.</span>}
                    {!ligandLoading && !ligandError && ligandInfo.length > 0 && (
                      <div className="d-flex flex-column gap-1">
                        {ligandInfo.map((ligand) => (
                          <div key={`${ligand.source}-${ligand.code}-${(ligand.chains || []).join(',')}`}>
                            <strong>{ligand.code}</strong>
                            {ligand.name && ligand.name !== ligand.code ? ` - ${ligand.name}` : ""}
                            {ligand.chains && ligand.chains.length > 0 ? ` (chains: ${ligand.chains.join(', ')})` : ""}
                            {ligand.count ? ` [${ligand.count}]` : ""}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Info Box */}
            <div className="col-lg-6 col-12">
              <div className="inner-box" style={{ overflowY: 'auto', maxHeight: '520px' }}>

                {/* Info Rows - Responsive Flex Stacking */}
                {[
                  ["Gene Name", resolvedGeneName ? <a href={LINKS.cosmic(resolvedGeneName)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{resolvedGeneName}</a> : null, true],
                  ["Uniprot ID", <a href={LINKS.uniprot(result.uniprot_id)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{result.uniprot_id}</a>],
                  ["PDB", result.pdb ? <a href={LINKS.pdb(result.pdb)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{result.pdb}</a> : "Not Available"],
                  ["Protein Name", result["protein names"]],
                  ["Kinase Name", result["kinase name"]],
                  ["Group", result.group],
                  ["Sequence Length", result.length],
                  ["Protein Families", result["protein families"]],
                  ["Common Gene Names", result.All_Gene_Names ? result.All_Gene_Names.split(/[,;]\s*/).map((gene, idx) => (
                    <span key={idx}>
                      <a href={LINKS.cosmic(gene.trim())} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{gene.trim()}</a>
                      {idx < result.All_Gene_Names.split(/[,;]\s*/).length - 1 ? ', ' : ''}
                    </span>
                  )) : null],
                  ["EC Number", result.EC_number],
                  ["HGNC ID", result.hgnc_id ? <a href={LINKS.hgnc(result.hgnc_id)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{result.hgnc_id}</a> : null],
                  ["Ensembl Gene ID", result.ensembl_gene_id ? result.ensembl_gene_id.split(';').map((id, idx) => (
                    <span key={idx}>
                      <a href={LINKS.ensembl(id)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{id}</a>
                      {idx < result.ensembl_gene_id.split(';').length - 1 ? ', ' : ''}
                    </span>
                  )) : null],
                  ["Ensembl Protein ID", result.ensembl_protein_id ? result.ensembl_protein_id.split(';').map((id, idx) => (
                    <span key={idx}>
                      <a href={LINKS.ensemblProtein(id)} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{id}</a>
                      {idx < result.ensembl_protein_id.split(';').length - 1 ? ', ' : ''}
                    </span>
                  )) : null]
                ].map(([label, value, isBold], i) => (
                  <div key={i} className="info-row">
                    <div className="info-label">{label}:</div>
                    <div className={`info-value ${isBold ? 'fw-bold fs-5' : ''}`}>
                      {value}
                    </div>
                  </div>
                ))}

                <div className="info-row">
                  <div className="info-label">All Domains:</div>
                  <div className="info-value" style={{ fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
                    {(() => {
                      if (!result.all_domains || result.all_domains === '-') return 'Not available';
                      const domainsText = result.all_domains.toString().replace(/Protein\s*[\r\n]+\s*kinase/gi, 'Protein kinase').replace(/;/g, ';\n');
                      const domains = domainsText.split('\n').map(d => d.trim()).filter(Boolean);
                      return domains.map((domain, idx) => {
                        const colonIndex = domain.indexOf(':');
                        if (colonIndex === -1) return <div key={idx}>• {domain}</div>;
                        return <div key={idx}>• <strong>{domain.substring(0, colonIndex + 1)}</strong>{domain.substring(colonIndex + 1)}</div>;
                      });
                    })()}
                  </div>
                </div>

                <div className="info-row">
                  <div className="info-label">Data Sources:</div>
                  <div className="info-value">
                    {(() => {
                      if (!result.data_sources) return 'Not available';
                      const raw = Array.isArray(result.data_sources) ? result.data_sources : String(result.data_sources);
                      const parts = raw.split(/[;,]+/).map(s => s.trim()).filter(Boolean);
                      if (parts.length === 0) return 'Not available';
                      const normalize = s => String(s || '').replace(/[_\W]+/g, ' ').trim().toLowerCase();
                      return (
                        <>
                          {parts.map((p, i) => {
                            const n = normalize(p);
                            const found = dataSources.find(ds => {
                              const nName = normalize(ds.name);
                              return nName === n || nName.includes(n) || n.includes(nName);
                            });
                            const looksLikeUrl = /^(https?:)?\/\//i.test(p);
                            if (found) {
                              return <span key={i}><a href={found.url} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{found.name}</a>{i < parts.length - 1 ? '; ' : ''}</span>;
                            }
                            if (looksLikeUrl) {
                              return <span key={i}><a href={p} target="_blank" rel="noreferrer" className="text-decoration-none fw-bold">{p}</a>{i < parts.length - 1 ? '; ' : ''}</span>;
                            }
                            return <span key={i}>{p}{i < parts.length - 1 ? '; ' : ''}</span>;
                          })}
                        </>
                      );
                    })()}
                  </div>
                </div>

              </div>
            </div>
          </div>
        </div>

        {/* Lower Section: Annotations, Tables, Trees */}
        <div className="premium-card mt-4 mb-5">
          <KinaseAnnotationPanel result={result} />

          {/* Functional residues & signaling context (Reviewer 3.1 / 3.2) */}
          {(residueAnno || signalingAnno) && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, margin: "16px 0" }}>
              {residueAnno && (
                <div style={{ flex: "1 1 340px", background: "#f7fbfd", border: "1px solid #dbe6ec", borderRadius: 8, padding: 14 }}>
                  <h5 style={{ color: "#0b4a63", marginTop: 0 }}>Key functional residues</h5>
                  <table style={{ width: "100%", fontSize: "0.86rem", borderCollapse: "collapse" }}>
                    <tbody>
                      {[
                        ["Protein kinase domain", residueAnno.kinase_domain],
                        ["ATP-binding pocket", residueAnno.atp],
                        ["Catalytic active site", residueAnno.active_site],
                        ["Glycine-rich (P-)loop", residueAnno.gloop],
                        ["VAIK β3-lysine", residueAnno.vaik],
                        ["HRD motif (catalytic loop)", residueAnno.hrd],
                        ["DFG motif", residueAnno.dfg],
                        ["Activation loop", residueAnno.aloop],
                        ["Regulatory phosphosites (count)", residueAnno.nphos],
                      ].filter(([, v]) => v && String(v).trim() && String(v) !== "0").map(([k, v]) => (
                        <tr key={k}>
                          <td style={{ padding: "4px 8px", color: "#456", borderBottom: "1px solid #eef3f6", whiteSpace: "nowrap" }}>{k}</td>
                          <td style={{ padding: "4px 8px", fontFamily: "monospace", borderBottom: "1px solid #eef3f6" }}>{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ fontSize: "0.72rem", color: "#789", marginTop: 6 }}>Positions in UniProt numbering, from curated UniProt features and kinase-domain motif detection.</div>
                </div>
              )}
              {signalingAnno && (
                <div style={{ flex: "1 1 340px", background: "#f7fbfd", border: "1px solid #dbe6ec", borderRadius: 8, padding: 14 }}>
                  <h5 style={{ color: "#0b4a63", marginTop: 0 }}>Signaling context</h5>
                  <div style={{ fontSize: "0.9rem", lineHeight: 1.7 }}>
                    <div><strong>Reactome pathways:</strong> {signalingAnno.pathways || "0"}</div>
                    {signalingAnno.top_pathways && <div style={{ color: "#456", fontSize: "0.82rem" }}>{signalingAnno.top_pathways}</div>}
                    <div style={{ marginTop: 8 }}><strong>Protein interactors (STRING, high-confidence):</strong> {signalingAnno.ppi_total || "0"}</div>
                    <div style={{ color: "#456", fontSize: "0.82rem" }}>experimentally supported: {signalingAnno.ppi_exp || "0"}</div>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "#789", marginTop: 6 }}>Pathways from Reactome; interactors from STRING (confidence ≥ 700), split by experimental vs predicted evidence.</div>
                </div>
              )}
            </div>
          )}

          {/* Substrate Details */}
          <h2 className="section-header mt-4">Substrate Details</h2>
          {substrateLoading && <div className="text-primary fw-bold">Loading substrate details...</div>}
          {substrateError && <div className="text-danger fw-bold">{substrateError}</div>}

          {substrateDetails && Object.keys(substrateDetails).length > 0 && (
            <>
            <div className="table-responsive">
              <table className="table custom-table align-middle" style={{ minWidth: 800 }}>
                <thead>
                  <tr>
                    <th>Substrate</th>
                    <th>Gene Name</th>
                    <th>Organism</th>
                    <th>15AA Motif</th>
                    <th>Residue</th>
                    <th>Location</th>
                    <th>Source</th>
                    <th title="Experimental = site-resolved, experimentally curated (PhosphoSitePlus / Kinet / Phosformer reference set); Relationship-only = OmniPath (no site)">Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {paginate(Object.entries(substrateDetails), 5, substratePage).map(([substrate, detailArray], groupIdx) => {
                    const rowClass = groupIdx % 2 === 0 ? "custom-table-row-even" : "custom-table-row-odd";
                    const rows = Array.isArray(detailArray) ? detailArray : [];
                    if (rows.length === 0) {
                      return (
                        <tr key={substrate} className={rowClass}>
                          <td className="fw-bold"><a href={LINKS.phospho(substrate)} target="_blank" rel="noreferrer" className="text-decoration-none">{substrate}</a></td>
                          <td colSpan="7" className="text-muted">Not available</td>
                        </tr>
                      );
                    }
                    return rows.map((row, rowIdx) => (
                      <tr key={`${substrate}-${rowIdx}`} className={rowClass}>
                        {rowIdx === 0 && (
                          <td rowSpan={rows.length} className="fw-bold bg-white">
                            <a href={LINKS.phospho(substrate)} target="_blank" rel="noreferrer" className="text-decoration-none">{substrate}</a>
                          </td>
                        )}
                        <td>{row ? (row["substrate|gene_name"] ? <a href={LINKS.cosmic(row["substrate|gene_name"])} target="_blank" rel="noreferrer" className="text-decoration-none">{row["substrate|gene_name"]}</a> : "N/A") : "N/A"}</td>
                        <td>{row ? row["substrate|organism"] || "N/A" : "N/A"}</td>
                        <td className="font-monospace">{row ? row["substrate|15AAmotif"] || "N/A" : "N/A"}</td>
                        <td>{row ? row["residue"] || "N/A" : "N/A"}</td>
                        <td>{row ? row["location_residue"] || "N/A" : "N/A"}</td>
                        <td>{row ? row["Data|source"] || "N/A" : "N/A"}</td>
                        <td>
                          {(() => {
                            const hasSite = !!(row && row["residue"] && String(row["residue"]).trim() && String(row["residue"]).toUpperCase() !== "N/A");
                            const ev = substrateEvidence(row && row["Data|source"], hasSite);
                            return (
                              <span style={{ fontSize: "0.76rem", fontWeight: 600, color: ev.color, background: ev.bg, padding: "2px 8px", borderRadius: 10, whiteSpace: "nowrap" }}>
                                {ev.label}
                              </span>
                            );
                          })()}
                        </td>
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: "0.78rem", color: "#5a6b72", marginTop: 6, lineHeight: 1.5 }}>
              <strong>Evidence:</strong>{" "}
              <span style={{ fontWeight: 600, color: "#0b6e4f" }}>Experimental</span> — site-resolved, experimentally curated phosphorylation site (PhosphoSitePlus / Kinet / Phosformer reference set);{" "}
              <span style={{ fontWeight: 600, color: "#4a4a4a" }}>Relationship-only</span> — interaction documented in OmniPath, without a specified phosphorylation site.
            </div>
            </>
          )}


          {/* Pagination Substrates */}
          {substrateDetails && Object.keys(substrateDetails).length > 0 && (
            <div className="d-flex justify-content-center align-items-center gap-3 mt-3">
              <button
                className="btn btn-outline-primary btn-sm"
                onClick={() => setSubstratePage(p => Math.max(1, p - 1))}
                disabled={substratePage === 1}
              >
                Prev
              </button>
              <span className="fw-bold text-primary">Page {substratePage} / {Math.ceil(Object.keys(substrateDetails).length / 5)}</span>
              <button
                className="btn btn-outline-primary btn-sm"
                onClick={() => setSubstratePage(p => Math.min(Math.ceil(Object.keys(substrateDetails).length / 5), p + 1))}
                disabled={substratePage === Math.ceil(Object.keys(substrateDetails).length / 5)}
              >
                Next
              </button>
            </div>
          )}
          {substrateDetails && Object.keys(substrateDetails).length === 0 && !substrateLoading && (
            <div className="text-danger fw-bold">No data found for the specified gene name.</div>
          )}
          {!substrateDetails && !substrateLoading && !substrateError && result && result.uniprot_id && (!result.substrates || (Array.isArray(result.substrates) && result.substrates.length === 0) || (typeof result.substrates === 'string' && result.substrates.trim() === '')) && (
            <div className="text-danger fw-bold">No data found for the specified gene name.</div>
          )}

          {/* Mutation Data Table */}
          <div className="mt-5">
            <h1 className="section-header">Kinase Mutations</h1>
            {!mutationError && !mutationLoading && (<div
              style={{
                display: "flex",
                justifyContent: "flex-end",   // ← pushes to right
                alignItems: "center",
                marginBottom: 10,
                fontSize: 15                  // ← bigger text
              }}
            >
              <span
                style={{
                  display: "inline-block",
                  width: 14,
                  height: 14,
                  backgroundColor: "#ffe5e5",
                  border: "1px solid #d32f2f",
                  marginRight: 8
                }}
              ></span>
              <span style={{ color: "#d32f2f", fontWeight: 600 }}>
                Rare variants (frequency &lt; 0.01)
              </span>
            </div>)}
            {mutationLoading && <div className="text-primary fw-bold">Loading mutation data...</div>}
            {mutationError && <div className="text-danger fw-bold">{mutationError}</div>}

            {kinaseMutations && kinaseMutations.length > 0 && (
              <div className="table-responsive" style={{ maxHeight: 400 }}>
                <table className="table custom-table" style={{ minWidth: 1200 }}>
                  <thead className="sticky-top" style={{ top: 0, zIndex: 1 }}>
                    <tr>
                      <th>Gene Name</th>
                      <th>Chr</th>
                      <th>Start</th>
                      <th>End</th>
                      <th>Ref</th>
                      <th>Alt</th>
                      <th>Ref AA</th>
                      <th>Alt AA</th>
                      <th>Position</th>
                      <th>Mutation Type</th>
                      <th>African</th>
                      <th>European</th>
                      <th>South Asian</th>
                      <th>East Asian</th>
                      <th>American</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginate(kinaseMutations, 5, mutationPage).map((mutation, idx) => {
                      const rowClass = idx % 2 === 0 ? "custom-table-row-even" : "custom-table-row-odd";
                      return (
                        <tr
                          key={idx}
                          className={rowClass}
                        >
                          <td>{mutation.Gene_name ? <a href={LINKS.thousandgenomes(mutation.Chr, mutation.Start, mutation.Ref, mutation.Alt)} target="_blank" rel="noreferrer" className="text-decoration-none">{mutation.Gene_name}</a> : "N/A"}</td>
                          <td>{mutation.Chr || "N/A"}</td>
                          <td>{mutation.Start || "N/A"}</td>
                          <td>{mutation.End || "N/A"}</td>
                          <td className="font-monospace fw-bold">{mutation.Ref || "N/A"}</td>
                          <td className="font-monospace fw-bold">{mutation.Alt || "N/A"}</td>
                          <td className="font-monospace fw-bold">{mutation.Ref_AA || "N/A"}</td>
                          <td className="font-monospace fw-bold">{mutation.Alt_AA || "N/A"}</td>
                          <td>{mutation.position || "N/A"}</td>
                          <td>{mutation.Mutation_type || "N/A"}</td>
                          {[
                            ["African", mutation.African],
                            ["European", mutation.European],
                            ["South-Asian", mutation["South-Asian"]],
                            ["East Asian", mutation["East Asian"]],
                            ["American", mutation.American]
                          ].map(([key, val]) => renderPopulationCell(val, key))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Mutations */}
            {kinaseMutations && kinaseMutations.length > 0 && (
              <div className="d-flex justify-content-center align-items-center gap-3 mt-3">
                <button
                  className="btn btn-outline-primary btn-sm"
                  onClick={() => setMutationPage(p => Math.max(1, p - 1))}
                  disabled={mutationPage === 1}
                >
                  Prev
                </button>
                <span className="fw-bold text-primary">Page {mutationPage} / {Math.ceil(kinaseMutations.length / 5)}</span>
                <button
                  className="btn btn-outline-primary btn-sm"
                  onClick={() => setMutationPage(p => Math.min(Math.ceil(kinaseMutations.length / 5), p + 1))}
                  disabled={mutationPage === Math.ceil(kinaseMutations.length / 5)}
                >
                  Next
                </button>
              </div>
            )}
            {kinaseMutations && kinaseMutations.length === 0 && !mutationLoading && (
              <div class="text-danger fw-bold">No data found for the specified gene name.</div>
            )}
          </div>

          {/* MSP Panel + COSMIC */}
          {uniprotId && (
            <div className="mt-5">
              <div className="mb-4 horizontal-scroll-container">
                <MspPanel uniprot={uniprotId} onResidueClick={handleResidueClick} />
              </div>
              <div className="mt-4 horizontal-scroll-container">
                <CosmicLollipopPanel uniprot={uniprotId} onResidueClick={handleResidueClick} />
              </div>
            </div>
          )}

          {/* Kinase-Disease Associations (Tree View) */}
          {result && result.uniprot_id && (
            <div className="mt-5">
              <h2 className="section-header">Kinase - Disease & Phenotype Associations</h2>
              <div className="horizontal-scroll-container">
                <KinaseTree kinaseId={result.uniprot_id} geneName={resolvedGeneName} />
              </div>
            </div>
          )}

          {/* Kinase Disease Section */}
          {result && result.uniprot_id && (
            <div className="mt-4 horizontal-scroll-container">
              <KinaseDiseaseSection uniprotId={result.uniprot_id} />
            </div>
          )}

          {/* Kinase Analysis Plots */}
          {result && resolvedGeneName && (
            <div className="mt-5">
              <h2 className="section-header">Kinase Analysis Plots</h2>
              <div className="horizontal-scroll-container">
                <KinasePlot geneName={resolvedGeneName} />
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Large NGL Modal */}
      {showNGLModal && (
        <div className="ngl-modal-overlay" onClick={() => setShowNGLModal(false)}>
          <div className="ngl-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="d-flex justify-content-end align-items-center mb-2 gap-3">
              {hasPocket && (
                <div className="d-flex align-items-center gap-2">
                  <span className="text-primary fw-bold">Pocket:</span>
                  <button
                    onClick={() => setShowPocketHighlight((s) => !s)}
                    className={`btn btn-sm ${showPocketHighlight ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    {showPocketHighlight ? "ON" : "OFF"}
                  </button>
                </div>
              )}
              <div className="d-flex align-items-center gap-2">
                <span className="text-primary fw-bold">Surface:</span>
                <button
                  onClick={() => setShowProteinSurface((s) => !s)}
                  className={`btn btn-sm ${showProteinSurface ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {showProteinSurface ? "ON" : "OFF"}
                </button>
              </div>
              <div className="d-flex align-items-center gap-2">
                <span className="text-primary fw-bold">Ligands:</span>
                <button
                  onClick={() => setShowLigands((s) => !s)}
                  className={`btn btn-sm ${showLigands ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {showLigands ? "ON" : "OFF"}
                </button>
              </div>
              <button className="btn-close" onClick={() => setShowNGLModal(false)}></button>
            </div>
            <div id="nglViewerLarge"></div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Results;
