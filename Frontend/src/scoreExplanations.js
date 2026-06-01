// src/config/scoreExplanations.js
// Plain-language metric explanations for the annotation panel.
// Import and use these strings in your "Explain metrics" panel or in per-item tooltips.

const SCORE_EXPLANATIONS = {
  // Tissue specificity
  tau: {
    title: "τ (Tau)",
    text:
      "Range 0–1 (normalized). Higher values mean the gene is expressed in fewer tissues — i.e. more tissue-specific.",
    normalized: true,
  },
  gini: {
    title: "Gini coefficient",
    text:
      "Range 0–1 (normalized). Higher values indicate expression is concentrated in fewer tissues (more unequal expression).",
    normalized: true,
  },
  entropy_norm: {
    title: "Normalized entropy",
    text:
      "Range 0–1 (normalized). Higher values mean expression is spread more evenly across tissues (less tissue-specific).",
    normalized: true,
  },

  // Safety / Essentiality
  loeuf: {
    title: "LOEUF",
    text:
      "Raw gnomAD metric (not rescaled). Lower numbers indicate the gene is less tolerant to loss-of-function variants (more constrained).",
    normalized: false,
  },
  depmap_mean: {
    title: "DepMap mean",
    text:
      "Raw average CRISPR score across cell lines. More negative values indicate the gene tends to be essential for cell growth in those screens.",
    normalized: false,
  },
  depmap_pct_cells_dependent: {
    title: "% dependent cell lines",
    text:
      "Percentage (0–100%) of tested cell lines that are dependent on this gene. Useful to understand broad essentiality across cell lines.",
    normalized: true,
  },

  // Tractability / drugs
  tractability_class: {
    title: "Tractability class",
    text:
      "Categorical label describing whether and how the protein is likely druggable (e.g. small molecules, antibodies). Not numeric.",
    normalized: false,
  },
  max_phase: {
    title: "Max phase",
    text:
      "Highest clinical development phase reached by drugs targeting this protein (if any). Categorical — use to judge existing clinical progress.",
    normalized: false,
  },
  n_drugs: {
    title: "Number of drugs",
    text:
      "Raw count of known drugs (approved/experimental/withdrawn) that target this protein.",
    normalized: false,
  },
  best_pocket_score: {
    title: "Best pocket score (fpocket)",
    text:
      "Pocket detection score estimating how druggable a binding pocket looks. Higher often means more druggable, but scores are method-specific and not strictly comparable across proteins without normalization.",
    normalized: false,
  },
  best_pocket_druggability: {
    title: "Pocket druggability",
    text:
      "Modelled/druggability probability (0–1ish). Helpful as a guide but interpret cautiously — not globally standardized unless you rescale.",
    normalized: false,
  },

  // KPS (prioritization)
  kps_overall: {
    title: "KPS overall",
    text:
      "Composite prioritization score scaled 0–1 (normalized). Higher = higher priority based on the pipeline's integrated evidence.",
    normalized: true,
  },
  kps_components: {
    title: "KPS components",
    text:
      "Sub-scores (TSS, SDS, SPS, NCS, etc.) that were combined to make the overall KPS. These components come from different sources and ranges — they are not directly comparable across kinases unless you normalize them component-wise.",
    normalized: false,
  },

  // COSMIC / mutation data
  cosmic_total_mutation_count: {
    title: "Total mutations (COSMIC)",
    text:
      "Raw count of observed somatic mutations for this gene in COSMIC. Counts depend on gene length and sampling; they are not normalized.",
    normalized: false,
  },
  cosmic_n_mutated_residues: {
    title: "# mutated residues (COSMIC)",
    text:
      "Raw number of distinct residues observed mutated in COSMIC. Useful for mutation spread but not normalized by length.",
    normalized: false,
  },
  cosmic_max_residue_mutation_count: {
    title: "Max mutations at a single residue",
    text:
      "Raw count at the most frequently mutated residue (shows hotspots). Also depends on sampling and gene length.",
    normalized: false,
  },
  cosmic_max_hotspot_score: {
    title: "Max hotspot score",
    text:
      "Normalized hotspot score (0–1) indicating mutation clustering strength at hotspots. Higher = stronger hotspot signal.",
    normalized: true,
  },
  cosmic_top_mutated_residues: {
    title: "Top mutated residues",
    text:
      "List of residue numbers with mutation counts. Raw counts included for quick inspection.",
    normalized: false,
  },

  // generic note
  note: {
    title: "About normalization",
    text:
      "Values labeled 0–1 are typically scaled/normalized. Counts, categorical fields and many source metrics (LOEUF, DepMap means, mutation counts, drug counts) are raw. If you need fair comparisons across kinases for components or pocket scores, apply component-wise normalization (min–max or percentiles) or show percentiles alongside raw values.",
    normalized: null,
  },
};

export default SCORE_EXPLANATIONS;

