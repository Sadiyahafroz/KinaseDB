// Results.jsx
import React, { useEffect, useRef, useState, Suspense, lazy } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import "./Results.css";
import Navbar from "./Navbar";
import KinaseTree from "./KinaseTree";
import KinaseDiseaseSection from "./KinaseDiseaseSection";
import MspPanel from "./MspPanel_backup.jsx";
import KinaseAnnotationPanel from "./KinaseAnnotationPanel";
import { LINKS } from "./utils/externalLinks";

// KinasePlot and CosmicLollipopPanel both pull in Plotly (~9MB unminified), which was previously
// loading unconditionally on every single kinase page regardless of whether that kinase had any
// plottable data. Lazy-loading them means the structure viewer, metadata and functional-residue
// panels above them render and become interactive immediately, while Plotly downloads in the
// background only once these lower panels actually mount.
const KinasePlot = lazy(() => import("./KinasePlot"));
const CosmicLollipopPanel = lazy(() => import("./CosmicLollipopPanel"));
const PlotLoading = () => (
  <div style={{ padding: 20, textAlign: "center", color: "#8a99a3", fontSize: "0.85rem" }}>
    Loading plot&hellip;
  </div>
);

// Base URL configuration
const API_HOST = import.meta.env.VITE_API_HOST;
const API_BASE = API_HOST ? `${API_HOST}/api` : "/api";

// The residue-annotation (~0.7 MB) and signaling-context (~1.6 MB) tables are single JSON blobs
// keyed by UniProt id. Fetching + parsing them on every kinase navigation is the dominant page
// cost, so parse each once per session and reuse the in-memory map. A pending-promise guard also
// collapses concurrent requests (both viewers mount at once) into a single network fetch/parse.
const _jsonTableCache = {};
const _jsonTablePending = {};
function loadJsonTable(url) {
  if (_jsonTableCache[url]) return Promise.resolve(_jsonTableCache[url]);
  if (_jsonTablePending[url]) return _jsonTablePending[url];
  const p = fetch(url)
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => { _jsonTableCache[url] = j || {}; delete _jsonTablePending[url]; return _jsonTableCache[url]; })
    .catch(() => { delete _jsonTablePending[url]; return {}; });
  _jsonTablePending[url] = p;
  return p;
}

// Evidence class for a kinase-substrate interaction (added in revision - Reviewer 3.1)
function substrateEvidence(source, hasSite) {
  const s = String(source || "").toLowerCase();
  // OmniPath relationship records carry no phosphosite -> relationship-only.
  // All other site-resolved records (PhosphoSitePlus / KiNet / Phosformer-curated
  // reference set, which is experimentally curated) are experimental.
  if (s.includes("omnipath") && !hasSite) return { label: "Relationship-only", color: "#4a4a4a", bg: "#eceff1" };
  if (hasSite) return { label: "Experimental", color: "#0b6e4f", bg: "#e2f6ee" };
  return { label: "Relationship-only", color: "#4a4a4a", bg: "#eceff1" };
}

// Helper for paginating arrays
function paginate(array, page_size, page_number) {
  return array.slice((page_number - 1) * page_size, page_number * page_size);
}

// ---- R3.1: key functional/structural residues -----------------------------------------
// Shared palette so the annotation table swatches and the 3D highlights use identical colors.
// Residue positions are UniProt numbering (matching the AlphaFold uniprot_pdbs models).
function annoResidueList(anno, key) {
  if (!anno) return null;
  const toParts = (str) =>
    String(str == null ? "" : str)
      .split(/[;,\s]+/)
      .map((s) => s.trim())
      .filter((p) => /^\d+(-\d+)?$/.test(p));
  let parts = [];
  switch (key) {
    case "gloop": parts = toParts(anno.glycine_rich_loop ?? anno.gloop); break;
    case "vaik": parts = toParts(anno.vaik_lysine ?? anno.vaik); break;
    case "gatekeeper": parts = toParts(anno.gatekeeper); break;
    case "hinge": parts = toParts(anno.hinge); break;
    case "catloop": parts = toParts(anno.catalytic_loop ?? anno.hrd_motif ?? anno.hrd); break;
    case "dfg": parts = toParts(anno.dfg_motif ?? anno.dfg); break;
    case "aloop": parts = toParts(anno.activation_loop ?? anno.aloop); break;
    case "atp": parts = toParts(anno.atp_binding ?? anno.atp); break;
    case "phos":
      parts = (anno.regulatory_phosphosites || []).map((p) => String(p.pos)).filter(Boolean);
      break;
    case "allo": {
      const nums = [];
      (anno.allosteric_sites || []).forEach((s) => (s.residues || []).forEach((r) => nums.push(String(r.num))));
      parts = nums;
      break;
    }
    default: parts = [];
  }
  return parts.length ? parts : null;
}

// Upstream motif-detection is calibrated for canonical protein-kinase domains and misfires on a
// known set of structurally atypical kinases (PIKK family: ATM/ATR/mTOR/TRRAP/SMG1/PI4KA; PI3K/lipid
// kinases; a few others), producing implausibly large annotations (e.g. a "glycine-rich loop" of 140+
// residues instead of ~6-10, or an "ATP-binding pocket" listing 250+ residues instead of ~15-35).
// Rather than draw a meaningless highlight from corrupted data, treat features that blow past a
// generous biological ceiling as unavailable for this kinase.
//
// gloop/hinge/catloop/dfg are single contiguous motifs, so sequence SPAN is the right metric.
// "atp" is a composite of residues pooled from several distant regions (loop + hinge + gatekeeper
// etc.) -- even correct entries legitimately span 100+ sequence positions (e.g. EGFR 718-855 for
// just 16 residues), so span is meaningless there; residue COUNT is what actually blows up when
// this annotation is corrupted (ATM: 256 residues vs. a normal kinase's ~15-35).
const FUNC_SPAN_CEILING = { gloop: 20, hinge: 15, catloop: 40, dfg: 15 };
const FUNC_COUNT_CEILING = { atp: 60 };
function annoResidueSpanPlausible(parts, key) {
  if (!parts) return true;
  if (FUNC_COUNT_CEILING[key]) return parts.length <= FUNC_COUNT_CEILING[key];
  const ceiling = FUNC_SPAN_CEILING[key];
  if (!ceiling) return true;
  const nums = parts.flatMap((p) => p.split("-").map(Number));
  return Math.max(...nums) - Math.min(...nums) + 1 <= ceiling;
}

// NGL selection string (e.g. "719-724 or 745") for a functional feature.
function annoToNGLSelection(anno, key) {
  const parts = annoResidueList(anno, key);
  if (!parts || !annoResidueSpanPlausible(parts, key)) return null;
  return parts.join(" or ");
}

// Feature catalogue: order controls legend + table order.
// Order matters: NGL draws representations in array order, and later entries win visually
// at any residue shared between categories (e.g. CDK2's allosteric pocket includes its own
// gatekeeper and VAIK-lysine residues). Broad/cluster features (allo, atp) are listed first so
// that single-residue landmark features (vaik, gatekeeper, ...) are drawn on top and stay visible.
const FUNC_FEATURES = [
  { key: "allo", label: "Allosteric site", color: "#ffbf00", repr: "ball+stick", defaultOn: true },
  { key: "atp", label: "ATP-binding pocket", color: "#7f7f7f", repr: "surface", defaultOn: false },
  { key: "gloop", label: "Glycine-rich (P-)loop", color: "#2ca02c", repr: "licorice", defaultOn: true },
  { key: "hinge", label: "Hinge", color: "#9467bd", repr: "licorice", defaultOn: false },
  { key: "catloop", label: "Catalytic loop (HRD)", color: "#ff7f0e", repr: "licorice", defaultOn: false },
  { key: "aloop", label: "Activation loop", color: "#17becf", repr: "tube", defaultOn: true },
  { key: "phos", label: "Regulatory phosphosites", color: "#8c6d1f", repr: "spacefill", defaultOn: true },
  { key: "dfg", label: "DFG motif", color: "#e377c2", repr: "ball+stick", defaultOn: true },
  { key: "vaik", label: "VAIK β3-lysine", color: "#1f77b4", repr: "ball+stick", defaultOn: true },
  { key: "gatekeeper", label: "Gatekeeper", color: "#d62728", repr: "ball+stick", defaultOn: true },
];
const FUNC_FEATURE_BY_KEY = FUNC_FEATURES.reduce((m, f) => { m[f.key] = f; return m; }, {});

function defaultFuncEnabled() {
  const o = {};
  FUNC_FEATURES.forEach((f) => { o[f.key] = f.defaultOn; });
  return o;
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
  const residueAnnoRef = useRef(null); // latest annotation for async NGL callbacks (avoids stale closures)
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
  const [structureLoading, setStructureLoading] = useState(false);
  const [structureLoadSlow, setStructureLoadSlow] = useState(false);
  const [funcEnabled, setFuncEnabled] = useState(defaultFuncEnabled); // R3.1 functional-residue 3D highlights
  const funcReprRefs = useRef({ small: {}, large: {} });   // {stageType: {featureKey: nglRepr}}
  const builtFuncKeyRef = useRef({ small: "", large: "" }); // which uid|pdb the reps were built for
  const loadedPathRef = useRef({ small: "", large: "" });   // pdb path currently loaded per stage (skip redundant reloads)
  const surfaceReprRefs = useRef({ small: null, large: null }); // protein-surface repr per stage (toggled in place)
  const pocketReprRefs = useRef({ small: null, large: null });  // experimental pocket repr per stage (toggled in place)
  const nglLoadTokenRef = useRef({ small: 0, large: 0 }); // guards stale async structure loads after SPA/model changes
  const domainFocusedRef = useRef(""); // one-time kinase-domain auto-focus key (uid|pdb)
  const [pendingFocusSele, setPendingFocusSele] = useState(null); // feature to zoom to once modal is ready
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
      safeAutoView(component, sel, 1000);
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

  // R3.1: functional residues are UniProt-numbered and full-length. RCSB experimental entries are
  // often fragments (e.g. EGFR 5XWD = ectodomain) with different numbering, so functional-site
  // highlighting is anchored to the AlphaFold model. isUniprotModel is kept for the guard used
  // elsewhere; isAlphaFoldModel is the preferred model for functional sites.
  const isAlphaFoldModel = (pdbPath) => !!pdbPath && /alphafold_pdbs/.test(String(pdbPath));
  // Predicted models (AlphaFold / Modeller) have no bound ligands and no experimental pocket; those
  // toggles apply only to experimental (RCSB) structures.
  const isPredictedModel = (pdbPath) => !!pdbPath && /(alphafold_pdbs|modeller_pdbs)/.test(String(pdbPath));

  // NGL's autoView throws "getSize" if the viewer canvas isn't sized yet (timing on load); always guard it.
  const safeAutoView = (comp, sele, dur) => {
    if (!comp || typeof comp.autoView !== "function") return;
    try { comp.autoView(sele, dur); } catch (e) { /* viewer not ready */ }
  };

  // Reliably frame a selection (kinase domain / functional residues). autoView silently no-ops if it
  // fires before the WebGL canvas has non-zero size (a load-timing race) — that left the camera on the
  // whole sprawling full-length AlphaFold model with the domain highlights microscopic ("nothing
  // visible"). Retry on animation frames until the viewer is sized, then autoView once; a delayed
  // fallback covers throttled rAF (e.g. background tabs). A per-stage token makes the LATEST focus
  // call authoritative so an earlier "whole model" call (fired before annotations arrived) can't
  // clobber the later "kinase domain" focus via its own delayed fallback. Always re-reads
  // window.nglStage* so a disposed/reloaded stage is never touched.
  const focusTokenRef = useRef({ small: 0, large: 0 });
  const focusDomain = (stageType, sele) => {
    const token = ++focusTokenRef.current[stageType];
    const isCurrent = () => focusTokenRef.current[stageType] === token;
    let n = 0;
    const attempt = () => {
      if (!isCurrent()) return;
      const st = stageType === "large" ? window.nglStageLarge : window.nglStage;
      const comp = st && st.compList && st.compList[0];
      if (!comp || !st.viewer) return;
      const sized = st.viewer.width > 0 && st.viewer.height > 0;
      if (sized) { safeAutoView(comp, sele, 0); return; }
      if (n++ < 40) requestAnimationFrame(attempt);
    };
    attempt();
    setTimeout(() => {
      if (!isCurrent()) return;
      const st = stageType === "large" ? window.nglStageLarge : window.nglStage;
      const comp = st && st.compList && st.compList[0];
      if (comp) safeAutoView(comp, sele, 0);
    }, 700);
  };
  const isUniprotModel = (pdbPath) =>
    !pdbPath || /alphafold_pdbs|uniprot_pdbs|modeller_pdbs/.test(String(pdbPath));

  const funcBuildKey = (pdbPath) => `${result ? result.uniprot_id : ""}|${pdbPath}`;

  // Force the NGL viewer to repaint once any pending representation builds have finished.
  const requestRenderFor = (stageType) => {
    const stage = stageType === "large" ? window.nglStageLarge : window.nglStage;
    try {
      if (stage && stage.tasks && typeof stage.tasks.onZeroOnce === "function") {
        stage.tasks.onZeroOnce(() => { try { stage.viewer.requestRender(); } catch (e) { /* ignore */ } });
      }
      if (stage && stage.viewer && stage.viewer.requestRender) stage.viewer.requestRender();
    } catch (e) { /* ignore */ }
  };

  // Build the NGL representation for a single functional feature. Returns the repr (or null).
  const buildOneFuncRep = (component, f, visible) => {
    const sele = annoToNGLSelection(residueAnnoRef.current, f.key);
    if (!sele) return null;
    let params;
    if (f.repr === "surface") {
      params = { sele, color: f.color, opacity: 0.3, surfaceType: "av", side: "front", visible };
    } else if (f.repr === "spacefill") {
      params = { sele: `(${sele}) and .CA`, color: f.color, radius: 1.4, visible };
    } else if (f.repr === "tube") {
      params = { sele, color: f.color, radius: 0.6, visible };
    } else if (f.repr === "cartoon") {
      params = { sele, color: f.color, aspectRatio: 3, visible };
    } else {
      params = { sele, color: f.color, visible };
    }
    try { return component.addRepresentation(f.repr, params); } catch (e) { return null; }
  };

  // Build one NGL representation per functional feature ONCE (initial visibility per funcEnabled).
  // Toggling then only flips visibility (setVisibility reliably repaints; add/remove churn does not).
  // Molecular-surface reprs (ATP pocket) are the slowest to compute, so they are built lazily on first
  // enable (see syncFunctionalVisibility) rather than on every page load while hidden.
  const buildFunctionalReps = (component, stageType, pdbPath) => {
    const prev = funcReprRefs.current[stageType] || {};
    Object.values(prev).forEach((r) => { try { component.removeRepresentation(r); } catch (e) { /* ignore */ } });
    funcReprRefs.current[stageType] = {};
    // Functional sites are anchored to the AlphaFold model. If an AlphaFold model exists but this
    // isn't it, don't draw them here (the controls show a "Switch to AlphaFold" prompt instead) —
    // otherwise UniProt-numbered residues would appear on a possibly-fragmentary RCSB structure.
    const hasAF = availablePdbs.some((it) => isAlphaFoldModel(it.path));
    const modelOk = isAlphaFoldModel(pdbPath) || !hasAF;
    if (!component || !residueAnnoRef.current) {
      builtFuncKeyRef.current[stageType] = ""; // not ready — retry once anno/component arrive
      requestRenderFor(stageType);
      return;
    }
    if (!isUniprotModel(pdbPath) || !modelOk) {
      builtFuncKeyRef.current[stageType] = funcBuildKey(pdbPath); // intentionally not drawn on this model
      requestRenderFor(stageType);
      return;
    }
    const map = {};
    FUNC_FEATURES.forEach((f) => {
      const vis = !!funcEnabled[f.key];
      // Defer the expensive molecular-surface build until the feature is actually turned on.
      if (f.repr === "surface" && !vis) return;
      const r = buildOneFuncRep(component, f, vis);
      if (r) map[f.key] = r;
    });
    funcReprRefs.current[stageType] = map;
    builtFuncKeyRef.current[stageType] = funcBuildKey(pdbPath);
    requestRenderFor(stageType);
  };

  // Match the on-screen reps to funcEnabled. Lazily builds any newly-enabled feature that has no rep
  // yet (e.g. the ATP-pocket surface the first time it is switched on), then flips visibility.
  const syncFunctionalVisibility = (stageType) => {
    const stage = stageType === "large" ? window.nglStageLarge : window.nglStage;
    const comp = stage && stage.compList && stage.compList[0];
    const map = funcReprRefs.current[stageType] || (funcReprRefs.current[stageType] = {});
    FUNC_FEATURES.forEach((f) => {
      const want = !!funcEnabled[f.key];
      if (want && !map[f.key] && comp && residueAnnoRef.current) {
        const r = buildOneFuncRep(comp, f, true);
        if (r) map[f.key] = r;
      }
      if (map[f.key]) { try { map[f.key].setVisibility(want); } catch (e) { /* ignore */ } }
    });
    requestRenderFor(stageType);
  };

  // Apply the experimental-structure toggles (default ligands / protein surface / pocket highlight) to
  // an already-loaded component in place, so flipping them does NOT reload the whole structure.
  const applyExperimentalToggles = (component, stageType, pdbPath) => {
    if (!component) return;
    toggleDefaultLigandRepresentation(component, showLigands);
    // Protein surface
    if (showProteinSurface && !surfaceReprRefs.current[stageType]) {
      try { surfaceReprRefs.current[stageType] = component.addRepresentation("surface", getProteinSurfaceParams(component)); } catch (e) { /* ignore */ }
    } else if (!showProteinSurface && surfaceReprRefs.current[stageType]) {
      try { component.removeRepresentation(surfaceReprRefs.current[stageType]); } catch (e) { /* ignore */ }
      surfaceReprRefs.current[stageType] = null;
    }
    // Experimental pocket highlight (RCSB models only; resolvePocketString returns null otherwise).
    // Built ONCE per component and then just visibility-toggled thereafter (same pattern as the
    // functional-site reps above) -- NGL's surface geometry is computed asynchronously, and
    // destroying + re-adding the representation on every toggle unreliably lost that computation
    // on the 2nd+ enable, leaving showPocketHighlight=true with nothing actually drawn.
    if (showPocketHighlight) {
      if (pocketReprRefs.current[stageType]) {
        try { pocketReprRefs.current[stageType].setVisibility(true); } catch (e) { /* ignore */ }
      } else {
        const pocketString = resolvePocketString(pdbPath);
        if (pocketString) {
          try {
            const selectionString = parsePocketToNGLSelection(pocketString);
            if (selectionString) {
              pocketReprRefs.current[stageType] = component.addRepresentation("surface", { sele: selectionString, color: "blue", opacity: 0.5, surfaceType: "mesh", wireframe: true, visible: true });
            }
          } catch (error) { console.warn("Error parsing pocket residues:", error); }
        }
      }
    } else if (pocketReprRefs.current[stageType]) {
      try { pocketReprRefs.current[stageType].setVisibility(false); } catch (e) { /* ignore */ }
    }
    requestRenderFor(stageType);
  };

  // Build the functional reps and reliably frame the kinase domain for a freshly-available component.
  // Reads the annotation from the ref (not a possibly-stale render closure), so it does the right
  // thing whether the annotation arrived before or after the structure finished loading.
  const buildFuncAndFocus = (component, stageType, pdbPath) => {
    buildFunctionalReps(component, stageType, pdbPath);
    const anno = residueAnnoRef.current;
    const domSele = anno && anno.kinase_domain && isUniprotModel(pdbPath) ? anno.kinase_domain : undefined;
    focusDomain(stageType, domSele);
  };

  const toggleFunc = (key) =>
    setFuncEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  const setAllFunc = (val) =>
    setFuncEnabled(() => {
      const o = {}; FUNC_FEATURES.forEach((f) => { o[f.key] = val; }); return o;
    });

  // Open the enlarged 3D viewer and zoom to a functional feature. Functional residues only render
  // reliably on the AlphaFold model, so switch to it first if the user is on an RCSB/Modeller entry.
  const alphafoldPdbPath = () => {
    const af = availablePdbs.find((it) => isAlphaFoldModel(it.path));
    return af ? af.path : null;
  };
  const focusFeature = (key) => {
    const sele = annoToNGLSelection(residueAnno, key);
    if (!sele) return;
    if (!funcEnabled[key]) setFuncEnabled((prev) => ({ ...prev, [key]: true }));
    const af = alphafoldPdbPath();
    const onAf = isAlphaFoldModel(currentPdbPath || `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb`);
    if (af && !onAf) setCurrentPdbPath(af); // reload both viewers on the AlphaFold model
    const largeComp = window.nglStageLarge && window.nglStageLarge.compList && window.nglStageLarge.compList[0];
    if (showNGLModal && largeComp && (onAf || !af)) {
      // The modal can be present but still have a zero-sized canvas after a resize or SPA
      // transition. Reuse the bounded, size-aware focuser rather than issuing a one-shot
      // autoView that can leave a full-length model framed.
      focusDomain("large", sele);
    } else {
      setPendingFocusSele(sele);   // applied by the modal viewer once it has (re)loaded
      setShowNGLModal(true);
    }
  };

  // Reset the 3D view to the whole kinase domain (or full structure).
  const resetView = () => {
    const sele = (residueAnno && residueAnno.kinase_domain) || undefined;
    [window.nglStage, window.nglStageLarge].forEach((stage) => {
      const comp = stage && stage.compList && stage.compList[0];
      if (comp) { try { comp.autoView(sele, 500); } catch (e) { /* ignore */ } }
    });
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
    loadJsonTable("/residue_annotations.json").then((j) => {
      const a = j[uid] || null;
      residueAnnoRef.current = a; // keep a fresh handle for async NGL callbacks (avoid stale closures)
      setResidueAnno(a);
    });
    loadJsonTable("/signaling_context.json").then((j) => setSignalingAnno(j[uid] || null));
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
      if (!result) return;
      const nglDiv = document.getElementById("nglViewer");
      const pdbPath = currentPdbPath || `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb`;

      // Same structure already loaded OR loading (e.g. an experimental toggle changed, or
      // currentPdbPath just settled to the model we already have): never reload + re-parse the PDB.
      // loadedPathRef is set synchronously below, so this also collapses the redundant second load
      // that used to fire when currentPdbPath resolved from null to the AlphaFold path mid-load.
      if (loadedPathRef.current.small === pdbPath && window.nglStage) {
        const comp = window.nglStage.compList && window.nglStage.compList[0];
        if (comp && comp.structure) {
          setStructureLoading(false); // defensive: this structure is already rendered, never keep the spinner up over it
          applyExperimentalToggles(comp, "small", pdbPath);
        }
        return;
      }

      if (nglDiv) nglDiv.innerHTML = "";
      if (window.nglStage) {
        try { window.nglStage.removeAllComponents(); } catch (e) { /* ignore */ }
        window.nglStage = null;
      }
      funcReprRefs.current.small = {};
      surfaceReprRefs.current.small = null;
      pocketReprRefs.current.small = null;
      builtFuncKeyRef.current.small = "";

      window.nglStage = new window.NGL.Stage("nglViewer", { backgroundColor: "white" });
      loadedPathRef.current.small = pdbPath;
      const loadToken = ++nglLoadTokenRef.current.small;
      // Large multi-chain / long-sequence structures (e.g. PRKDC, TRRAP, ATM) can take noticeably
      // longer to download and parse than the typical single-chain model. Without feedback this
      // looks identical to a broken load, so show a spinner immediately and escalate the message
      // if it's still going after a few seconds.
      setStructureLoading(true);
      setStructureLoadSlow(false);
      const slowTimer = setTimeout(() => {
        if (nglLoadTokenRef.current.small === loadToken) setStructureLoadSlow(true);
      }, 4000);
      window.nglStage.loadFile(pdbPath, { defaultRepresentation: true })
        .then((component) => {
          clearTimeout(slowTimer);
          // Always clear the spinner when THIS call's promise settles, even if its result turns
          // out to be stale (superseded by a newer load) -- otherwise, if no later call's promise
          // ever resolves with a matching token, the overlay is left stuck forever, hiding an
          // already-successfully-rendered structure underneath it.
          setStructureLoading(false);
          if (nglLoadTokenRef.current.small !== loadToken || loadedPathRef.current.small !== pdbPath) {
            try { component?.dispose?.(); } catch (e) { /* ignore */ }
            return;
          }
          applyExperimentalToggles(component, "small", pdbPath);
          // Build reps + reliably frame the catalytic domain (AF full-length models are large;
          // without this the domain highlights render but sit microscopic inside the whole model).
          buildFuncAndFocus(component, "small", pdbPath);
        })
        .catch(() => {
          clearTimeout(slowTimer);
          setStructureLoading(false);
          if (nglLoadTokenRef.current.small !== loadToken) return;
          loadedPathRef.current.small = "";
          if (nglDiv) nglDiv.innerHTML = '<div class="text-danger p-3">PDB file not found.</div>';
        });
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
  }, [result, navigate, showPocketHighlight, showLigands, showProteinSurface, currentPdbPath]);

  // Tear the small viewer down only on unmount (not on every re-run — that would destroy the stage
  // the reload-guard relies on and force a reload on each toggle).
  useEffect(() => () => {
    if (window.nglStage) {
      try { window.nglStage.removeAllComponents(); } catch (e) { /* ignore */ }
      window.nglStage = null;
    }
    loadedPathRef.current.small = "";
  }, []);

  // When the kinase changes, drop the sticky model selection + load guards so the new kinase's
  // structure is loaded fresh (currentPdbPath is otherwise retained across SPA navigations).
  useEffect(() => {
    setCurrentPdbPath(null);
    loadedPathRef.current = { small: "", large: "" };
    nglLoadTokenRef.current.small += 1;
    nglLoadTokenRef.current.large += 1;
    residueAnnoRef.current = null;
    setResidueAnno(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result && result.uniprot_id]);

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
            // Only the first bytes are needed to confirm this is a real PDB (and not a 404/SPA HTML
            // fallback), so Range-limit the probe instead of downloading the whole ~360 KB model.
            const res = await fetch(path, { headers: { Range: "bytes=0-16383" } });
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
          // Keep a valid current selection; otherwise pick the best model (AlphaFold first).
          setCurrentPdbPath((cur) => (cur && items.some((it) => it.path === cur)) ? cur : items[0].path);
        }
      } catch (err) {
        const fallback = `/PDB/uniprot_pdbs/${uniprot}.pdb`;
        setAvailablePdbs([{ path: fallback, label: "RCSB PDB" }]);
        setCurrentPdbPath((cur) => cur || fallback);
      }
    })();
    // Key on the UniProt id only, not the whole result object — otherwise every result mutation
    // (URL sync, late kinase-info/pdb merge) re-ran this and re-fetched all three candidate models.
    // The available models depend only on the accession; result.pdb affects just the RCSB label.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result && result.uniprot_id]);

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

    funcReprRefs.current.large = {};
    surfaceReprRefs.current.large = null;
    pocketReprRefs.current.large = null;
    builtFuncKeyRef.current.large = "";
    window.nglStageLarge = new window.NGL.Stage("nglViewerLarge", { backgroundColor: "white" });
    const pdbPath = currentPdbPath || `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb`;
    loadedPathRef.current.large = pdbPath;
    const loadToken = ++nglLoadTokenRef.current.large;
    window.nglStageLarge.loadFile(pdbPath, { defaultRepresentation: true }).then((component) => {
      if (nglLoadTokenRef.current.large !== loadToken || loadedPathRef.current.large !== pdbPath) {
        try { component?.dispose?.(); } catch (e) { /* ignore */ }
        return;
      }
      applyExperimentalToggles(component, "large", pdbPath);
      if (pendingFocusSele) {
        // a functional row/chip requested focus while opening the modal
        buildFunctionalReps(component, "large", pdbPath);
        focusDomain("large", pendingFocusSele);
        setPendingFocusSele(null);
      } else {
        buildFuncAndFocus(component, "large", pdbPath);
      }
      if (pendingHighlight) {
        setTimeout(() => highlightResidueInViewer(pendingHighlight), 100);
        setPendingHighlight(null);
      }
    }).catch(() => {
      if (nglLoadTokenRef.current.large !== loadToken) return;
      loadedPathRef.current.large = "";
      modalDiv.innerHTML = '<div class="text-danger p-3">PDB file not found.</div>';
    });

    return () => {
      nglLoadTokenRef.current.large += 1;
      if (window.nglStageLarge) { try { window.nglStageLarge.removeAllComponents(); } catch (e) { } window.nglStageLarge = null; }
      loadedPathRef.current.large = "";
      const largeDiv2 = document.getElementById("nglViewerLarge");
      if (largeDiv2) largeDiv2.innerHTML = "";
    };
  }, [showNGLModal, result, currentPdbPath]);

  // Keep the expanded viewer's experimental overlays in sync without reloading the structure.
  useEffect(() => {
    if (!showNGLModal) return;
    const stage = window.nglStageLarge;
    const comp = stage && stage.compList && stage.compList[0];
    if (comp && comp.structure && loadedPathRef.current.large) {
      applyExperimentalToggles(comp, "large", loadedPathRef.current.large);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNGLModal, showPocketHighlight, showLigands, showProteinSurface, uniprotPocketMap, alphafoldPocketMap, modellerPocketMap]);

  // R3.1: toggling a chip only flips visibility of the already-built reps. The reps themselves are
  // (re)built by the load effects (which own the fresh component after a kinase/model change), so
  // this effect must NOT build — otherwise it races the reload and paints onto a doomed component.
  useEffect(() => {
    syncFunctionalVisibility("small");
    if (showNGLModal) syncFunctionalVisibility("large");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funcEnabled, showNGLModal]);

  // Build functional reps + focus the domain when annotations arrive AFTER the structure loaded
  // (no reload — operates on the already-loaded component, avoiding the reload race/getSize error).
  useEffect(() => {
    if (!residueAnno) return;
    const pdbPath = currentPdbPath || (result ? `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb` : null);
    const key = funcBuildKey(pdbPath);
    [["small", window.nglStage], ["large", window.nglStageLarge]].forEach(([stageType, stage]) => {
      const comp = stage && stage.compList && stage.compList[0];
      if (!comp) return;
      if (builtFuncKeyRef.current[stageType] !== key) {
        buildFuncAndFocus(comp, stageType, pdbPath);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [residueAnno, currentPdbPath, showNGLModal]);

  // NGL can throw a benign "getSize" from its async render/animation pipeline when a viewer is
  // disposed (model reload) while a task is still in flight. It doesn't affect the rendered result;
  // swallow just this one so it doesn't surface as an uncaught error.
  useEffect(() => {
    const onErr = (e) => {
      const msg = (e && (e.message || (e.error && e.error.message))) || "";
      if (/getSize/.test(msg)) { e.preventDefault && e.preventDefault(); e.stopImmediatePropagation && e.stopImmediatePropagation(); return true; }
    };
    window.addEventListener("error", onErr, true);
    return () => window.removeEventListener("error", onErr, true);
  }, []);

  // Ligands / experimental-pocket highlight apply only to experimental (RCSB) structures — turn them
  // off when the viewer is on a predicted (AlphaFold / Modeller) model.
  useEffect(() => {
    const path = currentPdbPath || (result ? `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb` : null);
    if (isPredictedModel(path)) { setShowLigands(false); setShowPocketHighlight(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPdbPath]);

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

  const currentPdbPathLocal = currentPdbPath || `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb`;
  const currentPocketDesc = resolvePocketString(currentPdbPathLocal);
  const predictedModel = isPredictedModel(currentPdbPathLocal);
  // Experimental-only features: ligands & the experimental pocket highlight.
  const hasPocket = !!currentPocketDesc && !predictedModel;

  // R3.1: which functional features have annotation data for this kinase. annoToNGLSelection
  // already returns null both when data is absent AND when its span is implausibly large (see
  // annoResidueSpanPlausible) -- corrupted spans are treated as missing, not drawn.
  const funcHasData = (key) => !!(residueAnno && annoToNGLSelection(residueAnno, key));
  const availableFuncFeatures = residueAnno ? FUNC_FEATURES.filter((f) => funcHasData(f.key)) : [];
  const missingFuncFeatures = residueAnno ? FUNC_FEATURES.filter((f) => !funcHasData(f.key)) : [];
  const afPath = availablePdbs.find((it) => isAlphaFoldModel(it.path));
  const onAlphaFold = isAlphaFoldModel(currentPdbPathLocal);
  // Functional sites render on the AlphaFold model; allow other models only if no AF model exists.
  const funcModelOk = onAlphaFold || !afPath;
  // Functional highlighting is possible when an AlphaFold model exists (row-click switches to it)
  // or the current model is already UniProt-numbered — used to enable the clickable panel rows.
  const funcOnUniprotModel = !!afPath || isUniprotModel(currentPdbPathLocal);

  // Clickable colour-coded legend / toggles shared by both viewers.
  const renderFuncControls = (idPrefix) => {
    if (!residueAnno) return null;
    // Not on the AlphaFold model (and one exists): prompt to switch rather than show broken highlights.
    if (!funcModelOk) {
      return (
        <div style={{ margin: "8px 0 2px", fontSize: "0.8rem", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, color: "#0b4a63" }}>Functional sites (3D):</span>
          <span style={{ color: "#a15c00" }}>shown on the AlphaFold model (full-length, UniProt-numbered).</span>
          <button type="button" onClick={() => setCurrentPdbPath(afPath.path)} className="btn btn-sm btn-primary py-0 px-2">Switch to AlphaFold</button>
          <button type="button" onClick={resetView} className="btn btn-sm btn-outline-secondary py-0 px-2" title="Reset the 3D view to the whole kinase domain">Reset view</button>
        </div>
      );
    }
    return (
      <div style={{ margin: "8px 0 2px", fontSize: "0.8rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
          <span style={{ fontWeight: 700, color: "#0b4a63" }}>Functional sites (3D):</span>
          <button type="button" onClick={() => setAllFunc(true)} className="btn btn-sm btn-outline-primary py-0 px-2">All</button>
          <button type="button" onClick={() => setAllFunc(false)} className="btn btn-sm btn-outline-secondary py-0 px-2">None</button>
          <button type="button" onClick={resetView} className="btn btn-sm btn-outline-secondary py-0 px-2" title="Reset the 3D view to the whole kinase domain">Reset view</button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {availableFuncFeatures.map((f) => {
            const on = !!funcEnabled[f.key];
            // OFF-but-available chips keep their colour cue (coloured ring + dot); clearly different from n/a.
            return (
              <button
                key={idPrefix + f.key}
                type="button"
                onClick={() => toggleFunc(f.key)}
                title={on ? "Hide in 3D" : "Show in 3D"}
                style={{
                  display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer",
                  border: `1.5px solid ${f.color}`,
                  background: on ? `${f.color}22` : "#fff",
                  color: "#22333b",
                  borderRadius: 14, padding: "2px 9px", fontSize: "0.78rem", lineHeight: 1.5,
                  fontWeight: on ? 700 : 500, opacity: on ? 1 : 0.85,
                }}
              >
                <span style={{ width: 11, height: 11, borderRadius: "50%", background: on ? f.color : "#fff", border: `2px solid ${f.color}`, display: "inline-block" }} />
                {f.label}
              </button>
            );
          })}
          {/* Features with no annotation for this kinase: clearly greyed & disabled (dashed, "n/a"). */}
          {missingFuncFeatures.map((f) => (
            <span
              key={idPrefix + "na-" + f.key}
              title="Detail not available for this kinase"
              style={{
                display: "inline-flex", alignItems: "center", gap: 5, cursor: "not-allowed",
                border: "1px dashed #cbd3d8", background: "#f1f3f5", color: "#aab4ba",
                borderRadius: 14, padding: "2px 9px", fontSize: "0.78rem", lineHeight: 1.5,
              }}
            >
              <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#dfe4e7", display: "inline-block" }} />
              {f.label} <span style={{ fontSize: "0.68rem", fontStyle: "italic" }}>n/a</span>
            </span>
          ))}
        </div>
        <div style={{ color: "#8a99a3", marginTop: 4, fontSize: "0.72rem" }}>
          Coloured chips = available (outline = hidden, filled = shown). Dashed grey "n/a" = not available for this kinase.
          {missingFuncFeatures.length > 0 ? "" : ""}
        </div>
      </div>
    );
  };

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

  // Display-only label correction: the "Detect Available PDBs" effect intentionally keys only
  // on uniprot_id (see its comment) so it doesn't re-fetch models every time `result` gains new
  // fields. That means the RCSB label baked in there can be stale (e.g. "RCSB PDB-undefined") if
  // result.pdb hadn't arrived yet when it ran. Recompute the label fresh on every render instead,
  // without touching availablePdbs itself or that effect's dependencies.
  const availablePdbsDisplay = availablePdbs.map((it) =>
    it.path.includes("/uniprot_pdbs/") && result && result.pdb
      ? { ...it, label: `RCSB PDB-${result.pdb}` }
      : it
  );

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
                            const sel = availablePdbsDisplay.find((it) => it.path === currentPdbPath);
                            return sel ? sel.label : "Select PDB";
                          })()}
                        </span>
                        <span className="ms-2 opacity-75">▾</span>
                      </button>
                      {showPdbMenu && typeof document !== "undefined" && createPortal(
                        <PdbMenu anchorRef={pdbToggleRef} menuRef={pdbMenuRef} items={availablePdbsDisplay} onSelect={(p) => { setCurrentPdbPath(p); setShowPdbMenu(false); }} onClose={() => setShowPdbMenu(false)} />,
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

                  {structureLoading && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,0.85)", zIndex: 4, pointerEvents: "none" }}>
                      <div className="spinner-border text-primary" role="status" style={{ width: 32, height: 32 }} />
                      <div style={{ marginTop: 8, fontSize: "0.82rem", color: "#456", textAlign: "center", padding: "0 12px" }}>
                        {structureLoadSlow
                          ? "Still loading — this structure is unusually large (e.g. multi-chain complex) and can take longer than most."
                          : "Loading structure…"}
                      </div>
                    </div>
                  )}

                  {/* Download Button */}
                  <div style={{ position: "absolute", right: 12, bottom: 12, zIndex: 1002 }}>
                    <a
                      href={currentPdbPath || `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb`}
                      download={(currentPdbPath || `/PDB/alphafold_pdbs/${result.uniprot_id}.pdb`).split('/').pop()}
                      className="btn btn-primary btn-sm shadow-sm"
                      title="Download displayed PDB"
                    >
                      ⬇️
                    </a>
                  </div>
                </div>

                {/* R3.1: functional-residue 3D highlight controls */}
                {renderFuncControls("small")}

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
                        onClick={() => { if (!predictedModel) setShowLigands((s) => !s); }}
                        disabled={predictedModel}
                        title={predictedModel ? "Ligands are present only in experimental (RCSB) structures" : ""}
                        className={`btn btn-sm ${predictedModel ? 'btn-light' : (showLigands ? 'btn-primary' : 'btn-secondary')}`}
                        style={{ fontSize: 12, fontWeight: 600, cursor: predictedModel ? 'not-allowed' : 'pointer', opacity: predictedModel ? 0.6 : 1 }}
                      >
                        {predictedModel ? "n/a" : (showLigands ? "ON" : "OFF")}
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
                  )) : null],
                  ["GO Annotations", (() => {
                    const go = (signalingAnno && signalingAnno.go) || {};
                    const goUrl = (id) => `https://www.ebi.ac.uk/QuickGO/term/${id}`;
                    const sections = [["Biological process", go.bp], ["Molecular function", go.mf], ["Cellular component", go.cc]]
                      .filter(([, g]) => g && Array.isArray(g.terms) && g.terms.length > 0);
                    if (sections.length === 0) return null;
                    return (
                      <div style={{ fontWeight: "normal" }}>
                        {sections.map(([label, g]) => (
                          <div key={label} style={{ marginBottom: 6 }}>
                            <span style={{ color: "#456", fontSize: "0.82rem" }}>
                              {label} ({g.exp || 0} experimental{g.comp ? `, ${g.comp} computational` : ""}):
                            </span>{" "}
                            {g.terms.map((t, i) => (
                              <span key={t.id || i}>
                                <a href={goUrl(t.id)} target="_blank" rel="noreferrer" className="text-decoration-none">
                                  {t.name || t.id}{t.exp ? "" : " (comp.)"}
                                </a>
                                {i < g.terms.length - 1 ? ", " : ""}
                              </span>
                            ))}
                          </div>
                        ))}
                      </div>
                    );
                  })()]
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
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 16, margin: "16px 0" }}>
              {residueAnno && (() => {
                const alloSites = residueAnno.allosteric_sites || [];
                const phos = residueAnno.regulatory_phosphosites || [];
                const nphos = phos.length || Number(residueAnno.nphos) || 0;
                const aloopPhos = phos.filter((p) => p.in_activation_loop);
                // Rows: key (optional) links a colour swatch + 3D focus to the FUNC_FEATURES palette.
                const rows = [
                  { label: "Protein kinase domain", value: residueAnno.kinase_domain },
                  { key: "gloop", label: "Glycine-rich (P-)loop", value: residueAnno.glycine_rich_loop || residueAnno.gloop },
                  { key: "vaik", label: "VAIK β3-lysine", value: residueAnno.vaik_lysine || residueAnno.vaik },
                  { key: "gatekeeper", label: "Gatekeeper", value: residueAnno.gatekeeper },
                  { key: "hinge", label: "Hinge region", value: residueAnno.hinge },
                  { key: "catloop", label: "Catalytic loop (HRD)", value: residueAnno.catalytic_loop || residueAnno.hrd_motif || residueAnno.hrd },
                  { label: "Catalytic Asp (active site)", value: residueAnno.catalytic_asp || residueAnno.active_site },
                  { key: "dfg", label: "DFG motif", value: residueAnno.dfg_motif || residueAnno.dfg },
                  { key: "aloop", label: "Activation loop", value: residueAnno.activation_loop || residueAnno.aloop },
                  { key: "atp", label: "ATP-binding pocket", value: residueAnno.atp_binding || residueAnno.atp },
                ].filter((r) => r.value && String(r.value).trim() && String(r.value) !== "0");
                const rowTd = { padding: "5px 8px", borderBottom: "1px solid #eef3f6" };
                return (
                <div style={{ flex: "1 1 360px", minWidth: 0, background: "#f7fbfd", border: "1px solid #dbe6ec", borderRadius: 8, padding: 14, maxHeight: 460, overflowY: "auto" }}>
                  <h5 style={{ color: "#0b4a63", marginTop: 0 }}>Key functional residues</h5>
                  <table style={{ width: "100%", fontSize: "0.86rem", borderCollapse: "collapse", tableLayout: "fixed" }}>
                    <colgroup><col style={{ width: "42%" }} /><col style={{ width: "58%" }} /></colgroup>
                    <tbody>
                      {rows.map((r) => {
                        const feat = r.key ? FUNC_FEATURE_BY_KEY[r.key] : null;
                        const clickable = feat && annoToNGLSelection(residueAnno, r.key) && funcOnUniprotModel;
                        const spanTooLarge = feat && annoResidueList(residueAnno, r.key) && !annoToNGLSelection(residueAnno, r.key);
                        return (
                          <tr key={r.label}>
                            <td style={{ ...rowTd, color: "#456" }}>
                              <span
                                onClick={clickable ? () => focusFeature(r.key) : undefined}
                                title={clickable ? "Show & zoom in 3D viewer" : undefined}
                                style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: clickable ? "pointer" : "default" }}
                              >
                                {feat && (
                                  <span style={{ width: 11, height: 11, borderRadius: "50%", background: feat.color, display: "inline-block", flex: "0 0 auto", opacity: funcOnUniprotModel && funcEnabled[r.key] ? 1 : 0.4 }} />
                                )}
                                <span style={{ textDecoration: clickable ? "underline dotted" : "none" }}>{r.label}</span>
                              </span>
                            </td>
                            <td style={{ ...rowTd, fontFamily: "monospace", wordBreak: "break-word", whiteSpace: "normal" }}>
                              {r.value}
                              {spanTooLarge && (
                                <span style={{ fontFamily: "sans-serif", color: "#a15c00", fontStyle: "italic", fontSize: "0.72rem" }}>
                                  {" "}(span too large to highlight in 3D — not shown)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {alloSites.length > 0 && (
                        <tr>
                          <td style={{ ...rowTd, color: "#456", whiteSpace: "nowrap", verticalAlign: "top" }}>
                            <span
                              onClick={funcOnUniprotModel ? () => focusFeature("allo") : undefined}
                              title={funcOnUniprotModel ? "Show & zoom in 3D viewer" : undefined}
                              style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: funcOnUniprotModel ? "pointer" : "default" }}
                            >
                              <span style={{ width: 11, height: 11, borderRadius: "50%", background: FUNC_FEATURE_BY_KEY.allo.color, display: "inline-block", flex: "0 0 auto", opacity: funcOnUniprotModel && funcEnabled.allo ? 1 : 0.4 }} />
                              <span style={{ textDecoration: funcOnUniprotModel ? "underline dotted" : "none" }}>Allosteric site</span>
                            </span>
                          </td>
                          <td style={{ ...rowTd, fontFamily: "monospace" }}>
                            {alloSites.map((s, i) => (
                              <div key={i}>
                                {(s.residues || []).length} pocket residues
                                <span style={{ color: "#789", fontFamily: "sans-serif", fontSize: "0.74rem" }}>
                                  {" "}({(s.residues || []).slice(0, 8).map((x) => `${x.aa}${x.num}`).join(", ")}
                                  {(s.residues || []).length > 8 ? `, +${s.residues.length - 8}` : ""})
                                </span>
                                {s.n_structures && (
                                  <div style={{ color: "#789", fontFamily: "sans-serif", fontSize: "0.72rem" }}>
                                    consensus over {s.n_structures} holo structures{s.representative_pdb ? `, e.g. PDB ${s.representative_pdb}` : ""}
                                  </div>
                                )}
                              </div>
                            ))}
                          </td>
                        </tr>
                      )}
                      {nphos > 0 && (
                        <tr>
                          <td style={{ ...rowTd, color: "#456", whiteSpace: "nowrap", verticalAlign: "top" }}>
                            <span
                              onClick={phos.length && funcOnUniprotModel ? () => focusFeature("phos") : undefined}
                              title={phos.length && funcOnUniprotModel ? "Show & zoom in 3D viewer" : undefined}
                              style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: phos.length && funcOnUniprotModel ? "pointer" : "default" }}
                            >
                              <span style={{ width: 11, height: 11, borderRadius: "50%", background: FUNC_FEATURE_BY_KEY.phos.color, display: "inline-block", flex: "0 0 auto", opacity: funcOnUniprotModel && funcEnabled.phos ? 1 : 0.4 }} />
                              <span style={{ textDecoration: phos.length && funcOnUniprotModel ? "underline dotted" : "none" }}>Regulatory phosphosites</span>
                            </span>
                          </td>
                          <td style={{ ...rowTd, fontFamily: "monospace" }}>
                            {nphos} site{nphos === 1 ? "" : "s"}
                            {aloopPhos.length > 0 && (
                              <span style={{ color: "#0b6e4f", fontFamily: "sans-serif", fontSize: "0.74rem" }}>
                                {" "}({aloopPhos.map((p) => `${p.res}${p.pos}`).join(", ")} in activation loop)
                              </span>
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div style={{ fontSize: "0.72rem", color: "#789", marginTop: 6 }}>
                    UniProt numbering. Motifs (G-loop, VAIK Lys, gatekeeper, hinge, HRD, DFG, activation loop) from the KLIFS structural pocket alignment; active site & phosphosites from UniProt; allosteric pocket from holo-structure consensus. Click a labelled row or a chip above to highlight it in the 3D structure.
                  </div>
                </div>
                );
              })()}
              {signalingAnno && (() => {
                // Reviewer 3.2 — expanded signaling context from signaling_context.json (rich schema).
                const s = signalingAnno;
                const pw = s.pathways || {};
                const pwTop = Array.isArray(pw.top) ? pw.top : [];
                const pwSys = Array.isArray(pw.systems) ? pw.systems : [];
                const go = s.go || {};
                const ppi = s.ppi || {};
                const ppiTop = Array.isArray(ppi.top) ? ppi.top : [];
                const up = Array.isArray(s.upstream) ? s.upstream : [];
                const down = s.downstream || {};
                const downK = Array.isArray(down.kinases) ? down.kinases : [];
                const reactomeUrl = (id) => `https://reactome.org/content/detail/${id}`;
                const goUrl = (id) => `https://www.ebi.ac.uk/QuickGO/term/${id}`;
                const stringUrl = (gene) => `https://string-db.org/cgi/network?identifiers=${encodeURIComponent(gene)}&species=9606`;
                const kinaseHref = (k) => (k.inDb && k.uniprot) ? `/results?uniprot_id=${k.uniprot}` : (k.uniprot ? `https://www.uniprot.org/uniprotkb/${k.uniprot}` : null);
                const chipStyle = { display: "inline-block", fontSize: "0.74rem", padding: "1px 7px", margin: "2px 3px 0 0", borderRadius: 11, border: "1px solid #cfe0e8", background: "#eef6fa", color: "#0b4a63", textDecoration: "none", whiteSpace: "nowrap" };
                const chip = (label, href, key, ext) => href
                  ? <a key={key} href={href} target={ext ? "_blank" : undefined} rel="noreferrer" style={chipStyle}>{label}</a>
                  : <span key={key} style={chipStyle}>{label}</span>;
                const chipList = (arr, max, render) => {
                  const shown = arr.slice(0, max);
                  return (<span>{shown.map(render)}{arr.length > max && <span style={{ fontSize: "0.74rem", color: "#789", marginLeft: 3 }}>+{arr.length - max} more</span>}</span>);
                };
                const secH = { fontWeight: 700, color: "#0b4a63", marginTop: 10, fontSize: "0.86rem" };
                const goLine = (lab, g) => g && (g.exp || g.comp)
                  ? <div style={{ fontSize: "0.8rem" }}><span style={{ color: "#456" }}>{lab}:</span> {g.exp || 0} experimental{g.comp ? `, ${g.comp} computational` : ""}
                      {Array.isArray(g.terms) && g.terms.length > 0 && <div>{chipList(g.terms, 4, (t, i) => chip(t.name || t.id, goUrl(t.id), lab + i, true))}</div>}
                    </div>
                  : null;
                return (
                <div style={{ flex: "1 1 360px", minWidth: 0, background: "#f7fbfd", border: "1px solid #dbe6ec", borderRadius: 8, padding: 14, maxHeight: 460, overflowY: "auto" }}>
                  <h5 style={{ color: "#0b4a63", marginTop: 0 }}>Signaling context</h5>

                  <div style={secH}>Reactome pathways ({pw.count || 0})</div>
                  {pwTop.length > 0 && <div>{chipList(pwTop, 8, (p, i) => chip(p.name || p.id, reactomeUrl(p.id), "pw" + i, true))}</div>}
                  {pwSys.length > 0 && (
                    <div style={{ fontSize: "0.78rem", color: "#456", marginTop: 3 }}>
                      Pathway position: {pwSys.map((y) => `${y.name} (${y.n})`).join(" · ")}
                    </div>
                  )}

                  {(go.bp || go.cc || go.mf) && (
                    <>
                      <div style={secH}>GO annotations</div>
                      {goLine("Biological process", go.bp)}
                      {goLine("Molecular function", go.mf)}
                      {goLine("Cellular component", go.cc)}
                    </>
                  )}

                  {(ppi.total != null) && (
                    <>
                      <div style={secH}>Protein interactors (STRING ≥ 700)</div>
                      <div style={{ fontSize: "0.8rem", color: "#456" }}>
                        <a href={stringUrl(s.gene || result.uniprot_id)} target="_blank" rel="noreferrer" style={{ color: "#0b6e4f" }}>{ppi.total} interactors</a>
                        {" — "}{ppi.exp || 0} experimentally supported{ppi.predicted_only != null ? `, ${ppi.predicted_only} predicted-only` : ""}
                      </div>
                      {ppiTop.length > 0 && <div>{chipList(ppiTop, 12, (x, i) => chip(x.gene, stringUrl(x.gene), "ppi" + i, true))}</div>}
                    </>
                  )}

                  {up.length > 0 && (
                    <>
                      <div style={secH}>Upstream regulators ({up.length})</div>
                      <div style={{ fontSize: "0.74rem", color: "#789", marginBottom: 2 }}>kinases reported to phosphorylate this kinase</div>
                      <div>{chipList(up, 14, (k, i) => chip(k.gene, kinaseHref(k), "up" + i, !k.inDb))}</div>
                    </>
                  )}

                  {(down.n_substrates != null || downK.length > 0) && (
                    <>
                      <div style={secH}>Downstream targets</div>
                      <div style={{ fontSize: "0.8rem", color: "#456" }}>{down.n_substrates || 0} substrates{down.n_kinases ? `, incl. ${down.n_kinases} kinases` : ""}</div>
                      {downK.length > 0 && <div>{chipList(downK, 14, (k, i) => chip(k.gene, kinaseHref(k), "dn" + i, !k.inDb))}</div>}
                    </>
                  )}

                  <div style={{ fontSize: "0.72rem", color: "#789", marginTop: 8 }}>
                    Pathways from Reactome (linked); GO from UniProt/QuickGO split by experimental vs computational evidence; interactors from STRING (confidence ≥ 700), experimental vs predicted; upstream/downstream from curated kinase–substrate relationships. Kinase chips link to their KinaseDB entry where available.
                  </div>
                </div>
                );
              })()}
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
                    <th title="Experimental = site-resolved, experimentally curated (PhosphoSitePlus / KiNet / Phosformer reference set); Relationship-only = OmniPath (no site)">Evidence</th>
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
              <span style={{ fontWeight: 600, color: "#0b6e4f" }}>Experimental</span> — site-resolved, experimentally curated phosphorylation site (PhosphoSitePlus / KiNet / Phosformer reference set);{" "}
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
            <h1 className="section-header">Population Variants (1000 Genomes)</h1>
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
              <div className="text-danger fw-bold">No 1000 Genomes population variant data available for this kinase. Somatic mutation data from COSMIC, if available, is shown separately below.</div>
            )}
          </div>

          {/* MSP Panel + COSMIC */}
          {uniprotId && (
            <div className="mt-5">
              <div className="mb-4 horizontal-scroll-container">
                <MspPanel uniprot={uniprotId} onResidueClick={handleResidueClick} />
              </div>
              <div className="mt-4 horizontal-scroll-container">
                <Suspense fallback={<PlotLoading />}>
                  <CosmicLollipopPanel uniprot={uniprotId} onResidueClick={handleResidueClick} />
                </Suspense>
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
                <Suspense fallback={<PlotLoading />}>
                  <KinasePlot geneName={resolvedGeneName} />
                </Suspense>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Large NGL Modal */}
      {showNGLModal && (
        <div className="ngl-modal-overlay" onClick={() => setShowNGLModal(false)}>
          <div className="ngl-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="d-flex justify-content-between align-items-center mb-2 gap-3 flex-wrap">
              {availablePdbs.length > 0 && (
                <div className="d-flex align-items-center gap-2">
                  <span className="text-primary fw-bold">Model:</span>
                  <select
                    value={currentPdbPathLocal}
                    onChange={(e) => setCurrentPdbPath(e.target.value)}
                    className="form-select form-select-sm"
                    style={{ width: "auto", fontWeight: 600 }}
                  >
                    {availablePdbsDisplay.map((it) => (
                      <option key={it.path} value={it.path}>{it.label}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="d-flex justify-content-end align-items-center gap-3 flex-wrap">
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
                  onClick={() => { if (!predictedModel) setShowLigands((s) => !s); }}
                  disabled={predictedModel}
                  title={predictedModel ? "Ligands are present only in experimental (RCSB) structures" : ""}
                  className={`btn btn-sm ${predictedModel ? 'btn-light' : (showLigands ? 'btn-primary' : 'btn-secondary')}`}
                  style={{ cursor: predictedModel ? 'not-allowed' : 'pointer', opacity: predictedModel ? 0.6 : 1 }}
                >
                  {predictedModel ? "n/a" : (showLigands ? "ON" : "OFF")}
                </button>
              </div>
              <button className="btn-close" onClick={() => setShowNGLModal(false)}></button>
              </div>
            </div>
            {/* R3.1: functional-residue 3D highlight controls */}
            {renderFuncControls("large")}
            <div id="nglViewerLarge"></div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Results;
