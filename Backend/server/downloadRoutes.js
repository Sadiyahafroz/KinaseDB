import express from 'express';
import path from 'path';
import fs from 'fs';
import { ZipArchive } from 'archiver';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const DATASETS = {
  kinases: 'KinaseDB.csv',
  kps: 'kps_summary.csv',
  substrates: 'kinase_substrate_data_normalized.csv',
  disease: 'Kinase_Diseases_Dataset.csv',
  variants: '1000genome_kinase_variant_table.csv',
  // Add other mappings if/when the files are generated
  drugs: 'chembl/chembl_summary_per_kinase.csv',
  cosmic: 'cosmic/mutation_residue_level.tsv',
  expression: 'tissue_specificity/tissue_specificity_metrics.tsv',
  pockets: 'annotations/fpocket_summary.csv'
};

Object.entries(DATASETS).forEach(([key, filename]) => {
  router.get(`/${key}`, (req, res) => {
    if (!filename) {
      return res.status(404).json({ error: `Dataset ${key} is not currently available for download.` });
    }

    const filePath = path.join(__dirname, '..', filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: `File for ${key} not found on server.` });
    }

    res.download(filePath, filename, (err) => {
      if (err) {
        console.error(`Failed to download ${filename}:`, err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to download file.' });
        }
      }
    });
  });
});

const PDB_SOURCE_DIRS = [
  {
    dir: path.join(__dirname, '../PDB/alphafold_pdbs'),
    zipPath: 'alphafold_pdbs',
  },
  {
    dir: path.join(__dirname, '../PDB/modeller_pdbs'),
    zipPath: 'modeller_pdbs',
  },
  {
    dir: path.join(__dirname, '../PDB/uniprot_pdbs'),
    zipPath: 'uniprot_pdbs',
  },
  {
    dir: path.join(__dirname, '../PDB'),
    zipPath: 'PDB',
  },
];

const hasPdbFiles = (dirPath) => {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return false;
  }

  const entries = fs.readdirSync(dirPath);
  return entries.some((entry) => entry.toLowerCase().endsWith('.pdb'));
};

router.get('/pdb-files', (req, res) => {
  const availableDirs = PDB_SOURCE_DIRS.filter(({ dir }) => hasPdbFiles(dir));

  if (availableDirs.length === 0) {
    return res.status(404).json({ error: 'No PDB files found on server.' });
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="all_pdb_files.zip"');

  const archive = new ZipArchive({ zlib: { level: 9 } });

  archive.on('warning', (err) => {
    if (err.code !== 'ENOENT') {
      console.error('PDB archive warning:', err);
    }
  });

  archive.on('error', (err) => {
    console.error('PDB archive failed:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to create PDB archive.' });
      return;
    }
    res.end();
  });

  archive.pipe(res);

  availableDirs.forEach(({ dir, zipPath }) => {
    archive.directory(dir, zipPath);
  });

  archive.finalize();
});

export default router;
