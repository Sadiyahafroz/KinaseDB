// utils/externalLinks.js
export const LINKS = {
  uniprot: (id) => `https://www.uniprot.org/uniprotkb/${id}`,
  pdb:     (id) => `https://www.rcsb.org/structure/${id}`,
  hgnc:    (id) => `https://www.genenames.org/data/gene-symbol-report/#!/hgnc_id/${id}`,
  ensembl: (id) => `https://www.ensembl.org/Homo_sapiens/Gene/Summary?g=${id}`,
  ensemblProtein: (id) => `https://www.ensembl.org/id/${id}`,
  cosmic:  (gene) => `https://cancer.sanger.ac.uk/gene/${gene}`,
  efo:     (id) => `https://platform.opentargets.org/disease/${id}`,
  chembl:  (id) => `https://www.ebi.ac.uk/chembl/compound_report_card/${id}`,
  pubchem: (name) => `https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(name)}`,
  gnomad:  (gene) => `https://gnomad.broadinstitute.org/gene/${gene}?dataset=gnomad_r2_1`,
  phospho: (uniprot) => `https://www.phosphosite.org/uniprotAccAction?id=${uniprot}`,
  thousandgenomes: (chr, start, ref, alt) => `https://www.ensembl.org/Homo_sapiens/Variation/Explore?v=${chr}:${start}:${ref}:${alt}`,
};