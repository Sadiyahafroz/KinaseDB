console.log("🚨 index.js LOADED", process.pid);
// ==============================
// Imports and setup
// ==============================
import fs from 'fs';
import csv from 'csv-parser';
import path from 'path';
import { fileURLToPath } from 'url';

import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import compression from 'compression';
import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { Parser as Json2csvParser } from 'json2csv';

import UsableData from './usableData.model.js';
import KinaseDataset from './kinaseDataset.model.js';

import diseaseRoutes from './diseaseRoutes.js';
import { initDiseaseData } from '../disease/diseaseData.js';
import { mspResiduesByUniprot, mspSummaryByUniprot } from '../msp/mspLoader.js';
import cosmicRoutes from "./cosmic.js";

import globalKpsRoutes from "./globalKpsRoutes.js";
import downloadRoutes from "./downloadRoutes.js";

dotenv.config();

// __dirname emulation for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ==============================
// R1.3 — deprecated / secondary UniProt-accession & gene-alias resolution.
// Loaded defensively: a missing or malformed map NEVER breaks startup or lookups.
// Used only as a fallback AFTER an exact match returns nothing, so it cannot
// change the behaviour of any identifier that already resolves today.
// Regenerate with scripts/build_alias_map.py (also a stage of update_kinasedb.py).
// ==============================
let ALIAS_MAP = { by_accession: {}, by_gene_alias: {} };
try {
  const aliasPath = path.join(__dirname, '../uniprot_alias_map.json');
  if (fs.existsSync(aliasPath)) {
    const parsed = JSON.parse(fs.readFileSync(aliasPath, 'utf8'));
    ALIAS_MAP = {
      by_accession: parsed.by_accession || {},
      by_gene_alias: parsed.by_gene_alias || {},
    };
    console.log(
      `R1.3 alias map loaded: ${Object.keys(ALIAS_MAP.by_accession).length} deprecated accessions, ` +
      `${Object.keys(ALIAS_MAP.by_gene_alias).length} gene aliases`
    );
  } else {
    console.warn('R1.3 alias map not found; deprecated-ID resolution disabled (exact match unaffected)');
  }
} catch (e) {
  console.warn('R1.3 alias map failed to load; continuing without it:', e && e.message);
}
const resolvePrimaryAccession = (id) => {
  if (!id) return null;
  return ALIAS_MAP.by_accession[String(id).trim().toUpperCase()] || null;
};
const resolveGeneAlias = (g) => {
  if (!g) return null;
  return ALIAS_MAP.by_gene_alias[String(g).trim().toUpperCase()] || null;
};

// Express app
const app = express();
app.use(cors());
// Some API responses (e.g. per-kinase disease associations) are multi-MB JSON that was previously
// sent uncompressed; gzip cuts these by ~85-90% since JSON text is highly repetitive.
app.use(compression());
app.use(express.json());
app.use('/api', diseaseRoutes);
app.use("/api/cosmic", cosmicRoutes);
app.use("/api/global-kps", globalKpsRoutes);
app.use("/api/download", downloadRoutes);

// Large static data folders that live at the Frontend project root (not under
// Frontend/public/), so they are NOT copied into the production build's dist/.
// The dev server (`vite`) used to serve these directly since it exposes the
// whole project root; the production server (`vite preview`) only serves
// dist/, so these are proxied here instead (see Frontend/vite.config.js).
const FRONTEND_ROOT = path.join(__dirname, '../../Frontend');
['PDB', 'pdb_files', 'pocketData', 'pocket.txt',
 'kinase_centric_plots_svg', 'kinase_svg_plots',
 'tissue_centric_barcharts_svg', 'tissue_centric_heatmaps_svg', 'tissue_centric_svg_plots'
].forEach((name) => {
  app.use('/' + name, express.static(path.join(FRONTEND_ROOT, name)));
});


// MongoDB connection
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/ipdb';

mongoose
  .connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('MongoDB connected'))
  .catch((err) => console.error('MongoDB connection error:', err));

// ==============================
// Search API
// ==============================
app.get('/api/kinase_varient/:geneName', async (req, res) => {
  try {
    const { geneName } = req.params;

    if (!geneName || geneName.trim() === '') {
      return res.status(400).json({ error: 'Gene name is required.' });
    }

    const geneNameLower = geneName.trim().toLowerCase();
    const results = [];
    const filePath = path.join(__dirname, '../kinase_varient.csv');

    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', (row) => {
        try {
          const rowGeneName = String(row['Gene_name'] || '').trim().toLowerCase();
          if (rowGeneName === geneNameLower) {
            results.push(row);
          }
        } catch (err) {
          console.warn('Skipping malformed CSV row', err);
        }
      })
      .on('end', () => {
        if (results.length === 0) {
          return res.status(404).json({
            error: 'No data found for the specified gene name.',
            geneName: geneName
          });
        }
        res.status(200).json({
          geneName: geneName,
          count: results.length,
          data: results
        });
      })
      .on('error', (err) => {
        console.error('CSV read error:', err);
        res.status(500).json({ error: 'Failed to read CSV', details: err.message });
      });
  } catch (err) {
    console.error('kinase_varient API error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    let { uniprot_id, gene_name } = req.query;
    const query = {};

    if (uniprot_id && uniprot_id.trim() !== '') {
      query.uniprot_id = { $regex: `^${uniprot_id.trim()}$`, $options: 'i' };
    }

    if (gene_name && gene_name.trim() !== '') {
      query['All_Gene_Names'] = { $regex: `\\b${gene_name.trim()}\\b`, $options: 'i' };
    }

    if (Object.keys(query).length === 0) {
      return res
        .status(400)
        .json({ error: 'At least one search parameter (uniprot_id or gene_name) must be provided.' });
    }

    let result = await UsableData.findOne(query);

    // R1.3 fallback: only runs when the exact lookup found nothing. Resolve a
    // deprecated/secondary UniProt accession or a gene-name alias to the current
    // primary accession and retry once. Cannot affect identifiers that already match.
    let resolvedFrom = null;
    if (!result) {
      let primary = null, kind = null, input = null;
      if (uniprot_id && uniprot_id.trim() !== '') {
        primary = resolvePrimaryAccession(uniprot_id);
        kind = 'uniprot_accession'; input = uniprot_id.trim();
      }
      if (!primary && gene_name && gene_name.trim() !== '') {
        primary = resolveGeneAlias(gene_name);
        kind = 'gene_alias'; input = gene_name.trim();
      }
      if (primary) {
        result = await UsableData.findOne({ uniprot_id: { $regex: `^${primary}$`, $options: 'i' } });
        if (result) resolvedFrom = { input, kind, resolved_to: primary };
      }
    }

    if (!result) return res.status(404).json({ error: 'Not found' });

    const resultObj = result.toObject ? result.toObject() : result;
    res.json({
      ...resultObj,
      substrates: resultObj.substrates || null,
      ...(resolvedFrom ? { resolved_from: resolvedFrom } : {}),
    });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==============================
// Substrate details API
// ==============================
app.post('/api/substrate-details', async (req, res) => {
  try {
    let { substrates, kinase_id } = req.body;

    if (typeof substrates === 'string') {
      substrates = substrates
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }

    if (!Array.isArray(substrates) || substrates.length === 0 || !kinase_id) {
      return res.status(400).json({
        error: 'A non-empty array or comma-separated string of substrates and a kinase_id are required.',
      });
    }

    const kinaseIdLc = String(kinase_id).trim().toLowerCase();

    const details = {};
    const inputLowerToOrig = {};
    substrates.forEach((s) => {
      const orig = String(s).trim();
      details[orig] = [];
      inputLowerToOrig[orig.toLowerCase()] = orig;
    });

    const filePath = path.join(__dirname, '../kinase_substrate_data_normalized.csv');

    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', (row) => {
        try {
          const rowKinase = String(row['kinase|uniprot_id'] || '').trim().toLowerCase();
          if (rowKinase !== kinaseIdLc) return;

          const rowSubUni = String(row['substrate|uniprot_id'] || '').trim().toLowerCase();
          const rowSubGene = String(row['substrate|gene_name'] || '').trim().toLowerCase();

          Object.keys(inputLowerToOrig).forEach((inputLc) => {
            if (inputLc === rowSubUni || inputLc === rowSubGene) {
              const origKey = inputLowerToOrig[inputLc];
              details[origKey].push({ ...row });
            }
          });
        } catch (err) {
          console.warn('Skipping malformed CSV row', err);
        }
      })
      .on('end', () => {
        res.status(200).json({ details });
      })
      .on('error', (err) => {
        console.error('CSV read error:', err);
        res.status(500).json({ error: 'Failed to read CSV', details: err.message });
      });
  } catch (err) {
    console.error('substrate-details server error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// Batch search API
// ==============================
app.post('/api/batch-search', async (req, res) => {
  try {
    let { inputs, type } = req.body;
    if (!inputs || typeof inputs !== 'string') {
      return res.status(400).json({ error: 'Inputs (comma-separated) are required.' });
    }

    const inputArr = inputs
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (inputArr.length === 0) {
      return res.status(400).json({ error: 'No valid inputs provided.' });
    }

    const orQueries = [];
    inputArr.forEach((input) => {
      if (!type || type === 'uniprot' || type === 'both') {
        orQueries.push({ uniprot_id: { $regex: `^${input}$`, $options: 'i' } });
      }
      if (!type || type === 'gene' || type === 'both') {
        orQueries.push({ All_Gene_Names: { $regex: `\\b${input}\\b`, $options: 'i' } });
      }
    });

    const results = await UsableData.find({ $or: orQueries });

    const inputToResult = {};
    inputArr.forEach((input) => {
      const match = results.find(
        (r) =>
          (r.uniprot_id && r.uniprot_id.toLowerCase() === input.toLowerCase()) ||
          (r.All_Gene_Names &&
            r.All_Gene_Names.split(',')
              .map((x) => x.trim().toLowerCase())
              .includes(input.toLowerCase())),
      );

      if (match) {
        inputToResult[input] = {
          gene_name: match['gene names (primary)'] || match.All_Gene_Names || '',
          uniprot_id: match.uniprot_id || '',
          pdb: match.pdb || '',
          group: match.group || '',
          seq_length: match.length || match['Sequence Length'] || '',
          ec_number:
            match['EC_number'] || match['EC number'] || match.ec_number || '',
        };
      } else {
        inputToResult[input] = null;
      }
    });

    res.json({ map: inputToResult });
  } catch (err) {
    console.error('batch-search error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// Batch CSV download API
// ==============================
app.post('/api/download-batch-csv', async (req, res) => {
  try {
    let { inputs, type } = req.body;
    if (!inputs || typeof inputs !== 'string') {
      return res.status(400).json({ error: 'Inputs (comma-separated) are required.' });
    }

    const inputArr = inputs
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (inputArr.length === 0) {
      return res.status(400).json({ error: 'No valid inputs provided.' });
    }

    const orQueries = [];
    inputArr.forEach((input) => {
      if (!type || type === 'uniprot' || type === 'both') {
        orQueries.push({ uniprot_id: { $regex: `^${input}$`, $options: 'i' } });
      }
      if (!type || type === 'gene' || type === 'both') {
        orQueries.push({ All_Gene_Names: { $regex: `\\b${input}\\b`, $options: 'i' } });
      }
    });

    const results = await UsableData.find({ $or: orQueries });

    const wantedFields = [
      'uniprot_id',
      'protein names',
      'length',
      'protein families',
      'sequence',
      'gene names (primary)',
      'kinase name',
      'group',
      'pocket',
      'data_sources',
      'pdb',
      'description',
      'EC_number',
      'All_Gene_Names',
      'substrates',
      // include new pocket-residue columns (replaces old pocket_residues_y)
      'alphafold_best_pocket_residues',
      'modeller_best_pocket_residues',
      'uniprot_best_pocket_residues',
    ];

    const csvData = inputArr.map((input) => {
      const match = results.find(
        (r) =>
          (r.uniprot_id && r.uniprot_id.toLowerCase() === input.toLowerCase()) ||
          (r.All_Gene_Names &&
            r.All_Gene_Names.split(',')
              .map((x) => x.trim().toLowerCase())
              .includes(input.toLowerCase())),
      );

      if (match) {
        const obj = match.toObject();
        const filtered = {};
        wantedFields.forEach((f) => {
          filtered[f] = obj[f] || '';
        });
        return filtered;
      } else {
        const empty = {};
        wantedFields.forEach((f) => {
          empty[f] = '';
        });
        return empty;
      }
    });

    const json2csv = new Json2csvParser({ fields: wantedFields });
    const csvOut = json2csv.parse(csvData);
    res.header('Content-Type', 'text/csv');
    res.attachment('batch_results.csv');
    return res.send(csvOut);
  } catch (err) {
    console.error('download-batch-csv error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// BLAST-like search
// ==============================
app.post('/api/blast-search', async (req, res) => {
  const { sequence } = req.body;
  if (!sequence || typeof sequence !== 'string' || sequence.trim() === '') {
    return res.status(400).json({ error: 'Protein sequence is required.' });
  }

  try {
    const allProteins = await UsableData.find(
      {},
      {
        sequence: 1,
        uniprot_id: 1,
        'protein names': 1,
        length: 1,
        'gene names (primary)': 1,
        'kinase name': 1,
        group: 1,
        pocket: 1,
        data_sources: 1,
        pdb: 1,
        description: 1,
        substrates: 1,
        _id: 0,
      },
    );

    function smithWaterman(seq1, seq2, matchScore = 2, mismatchScore = -1, gapPenalty = -2) {
      const m = seq1.length;
      const n = seq2.length;
      const scoreMatrix = Array(m + 1)
        .fill()
        .map(() => Array(n + 1).fill(0));
      let maxScore = 0;

      for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
          const match =
            scoreMatrix[i - 1][j - 1] +
            (seq1[i - 1] === seq2[j - 1] ? matchScore : mismatchScore);
          const deleteOp = scoreMatrix[i - 1][j] + gapPenalty;
          const insertOp = scoreMatrix[i][j - 1] + gapPenalty;
          scoreMatrix[i][j] = Math.max(0, match, deleteOp, insertOp);
          if (scoreMatrix[i][j] > maxScore) maxScore = scoreMatrix[i][j];
        }
      }
      return maxScore;
    }

    function calculateEValue(score, queryLength, dbSize, scaleFactor = 10) {
      return (dbSize * queryLength * Math.exp(-score / scaleFactor)).toExponential(2);
    }

    const dbSize = allProteins.length;
    const queryLength = sequence.length;
    const matchScore = 2;

    const scored = allProteins.map((p) => {
      const alignmentScore = smithWaterman(sequence, p.sequence, matchScore);
      const alignmentPercent = (
        (alignmentScore / (queryLength * matchScore)) *
        100
      ).toFixed(2);
      const eValue = calculateEValue(alignmentScore, queryLength, dbSize);
      return {
        uniprotId: p.uniprot_id,
        name: p['protein names'],
        length: p.length,
        geneName: p['gene names (primary)'],
        kinaseName: p['kinase name'],
        group: p.group,
        pocket: p.pocket,
        dataSources: p.data_sources,
        pdb: p.pdb,
        description: p.description,
        substrates: p.substrates,
        alignmentScore,
        alignmentPercent,
        eValue,
      };
    });

    const topMatches = scored.sort((a, b) => b.alignmentScore - a.alignmentScore).slice(0, 10);
    res.json({ matches: topMatches });
  } catch (err) {
    console.error('blast-search error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// Kinase–substrate interaction APIs
// ==============================
app.get('/api/kinase-substrates', async (req, res) => {
  try {
    let { kinase_id, kinase_gene, substrate_id, substrate_gene, limit } = req.query;
    const query = {};

    if (kinase_id && kinase_id.trim() !== '') {
      query['kinase|uniprot_id'] = { $regex: `^${kinase_id.trim()}$`, $options: 'i' };
    }
    if (kinase_gene && kinase_gene.trim() !== '') {
      query['kinase|gene_name'] = { $regex: kinase_gene.trim(), $options: 'i' };
    }
    if (substrate_id && substrate_id.trim() !== '') {
      query['substrate|uniprot_id'] = { $regex: `^${substrate_id.trim()}$`, $options: 'i' };
    }
    if (substrate_gene && substrate_gene.trim() !== '') {
      query['substrate|gene_name'] = { $regex: substrate_gene.trim(), $options: 'i' };
    }

    if (Object.keys(query).length === 0) {
      return res.status(400).json({
        error:
          'At least one search parameter (kinase_id, kinase_gene, substrate_id, or substrate_gene) must be provided.',
      });
    }

    const limitNum = parseInt(limit) || 50;
    const results = await KinaseDataset.find(query).limit(limitNum);

    if (results.length === 0) {
      return res.status(404).json({ error: 'No kinase-substrate interactions found' });
    }

    const formattedResults = results.map((r) => {
      const obj = r.toObject ? r.toObject() : r;
      return {
        kinase: {
          uniprot_id: obj['kinase|uniprot_id'],
          gene_name: obj['kinase|gene_name'],
          organism: obj['kinase|organism'],
          family: obj['kinase|family'],
          domain_sequence: obj['kinase|domainsequence'],
          full_sequence: obj['kinase|fullsequence'],
        },
        substrate: {
          uniprot_id: obj['substrate|uniprot_id'],
          gene_name: obj['substrate|gene_name'],
          organism: obj['substrate|organism'],
          phosphorylation_site: obj['substrate|phosphorylationsite'],
          motif_15aa: obj['substrate|15AAmotif'],
          full_sequence: obj['substrate|fullsequence'],
        },
        interaction_details: {
          motif_merged: obj['Motif_Merged'],
          kinase_domain_description: obj['Kinase_Domain_Description'],
          kinase_domain_coordinates: obj['Kinase_Domain_Coordinates'],
          data_source: obj['Data|source'],
          updated_domain_name: obj['Updated_Domain_Name'],
        },
      };
    });

    res.json({
      total: results.length,
      interactions: formattedResults,
    });
  } catch (err) {
    console.error('Kinase-substrate search error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/kinase/:uniprot_id/substrates', async (req, res) => {
  try {
    const { uniprot_id } = req.params;
    const { limit } = req.query;
    const query = { 'kinase|uniprot_id': { $regex: `^${uniprot_id}$`, $options: 'i' } };
    const limitNum = parseInt(limit) || 100;

    const results = await KinaseDataset.find(query).limit(limitNum);
    if (results.length === 0) {
      return res.status(404).json({ error: `No substrates found for kinase ${uniprot_id}` });
    }

    const substrates = results.map((r) => {
      const obj = r.toObject ? r.toObject() : r;
      return {
        substrate_uniprot_id: obj['substrate|uniprot_id'],
        substrate_gene_name: obj['substrate|gene_name'],
        phosphorylation_site: obj['substrate|phosphorylationsite'],
        motif_15aa: obj['substrate|15AAmotif'],
        motif_merged: obj['Motif_Merged'],
        data_source: obj['Data|source'],
      };
    });

    res.json({
      kinase_uniprot_id: uniprot_id,
      substrate_count: substrates.length,
      substrates: substrates,
    });
  } catch (err) {
    console.error('Get kinase substrates error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/substrate/:uniprot_id/kinases', async (req, res) => {
  try {
    const { uniprot_id } = req.params;
    const { limit } = req.query;

    const query = { 'substrate|uniprot_id': { $regex: `^${uniprot_id}$`, $options: 'i' } };
    const limitNum = parseInt(limit) || 100;

    const results = await KinaseDataset.find(query).limit(limitNum);
    if (results.length === 0) {
      return res.status(404).json({ error: `No kinases found for substrate ${uniprot_id}` });
    }

    const kinases = results.map((r) => {
      const obj = r.toObject ? r.toObject() : r;
      return {
        kinase_uniprot_id: obj['kinase|uniprot_id'],
        kinase_gene_name: obj['kinase|gene_name'],
        kinase_family: obj['kinase|family'],
        phosphorylation_site: obj['substrate|phosphorylationsite'],
        motif_15aa: obj['substrate|15AAmotif'],
        data_source: obj['Data|source'],
      };
    });

    res.json({
      substrate_uniprot_id: uniprot_id,
      kinase_count: kinases.length,
      kinases: kinases,
    });
  } catch (err) {
    console.error('Get substrate kinases error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// Static assets API for SVG plots
// ==============================
app.use('/api/assets', express.static(path.join(__dirname, '../assets')));

app.get('/api/assets/kinase-plots', (req, res) => {
  try {
    const plotsDir = path.join(__dirname, '../assets/kinase_centric_plots_svg');
    fs.readdir(plotsDir, (err, files) => {
      if (err) {
        return res
          .status(500)
          .json({ error: 'Failed to read plots directory', details: err.message });
      }

      const svgFiles = files.filter((file) => file.endsWith('_plot.svg'));
      const kinaseNames = svgFiles.map((file) => file.replace('_plot.svg', ''));

      res.json({
        total: svgFiles.length,
        kinases: kinaseNames,
        files: svgFiles,
      });
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/assets/kinase-expressions', (req, res) => {
  try {
    const expressionDir = path.join(__dirname, '../assets/kinase_svg_plots');
    fs.readdir(expressionDir, (err, files) => {
      if (err) {
        return res
          .status(500)
          .json({ error: 'Failed to read expression directory', details: err.message });
      }

      const svgFiles = files.filter((file) => file.endsWith('_expression.svg'));
      const kinaseNames = svgFiles.map((file) => file.replace('_expression.svg', ''));

      res.json({
        total: svgFiles.length,
        kinases: kinaseNames,
        files: svgFiles,
      });
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/assets/kinase-plot/:kinaseName', (req, res) => {
  try {
    const { kinaseName } = req.params;
    const fileName = `${kinaseName}_plot.svg`;
    const filePath = path.join(__dirname, '../assets/kinase_centric_plots_svg', fileName);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: `Plot not found for kinase: ${kinaseName}` });
    }

    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/assets/kinase-expression/:kinaseName', (req, res) => {
  try {
    const { kinaseName } = req.params;
    const fileName = `${kinaseName}_expression.svg`;
    const filePath = path.join(__dirname, '../assets/kinase_svg_plots', fileName);

    if (!fs.existsSync(filePath)) {
      return res
        .status(404)
        .json({ error: `Expression plot not found for kinase: ${kinaseName}` });
    }

    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/assets/kinase-availability/:kinaseName', (req, res) => {
  try {
    const { kinaseName } = req.params;
    const plotFile = path.join(
      __dirname,
      '../assets/kinase_centric_plots_svg',
      `${kinaseName}_plot.svg`,
    );
    const expressionFile = path.join(
      __dirname,
      '../assets/kinase_svg_plots',
      `${kinaseName}_expression.svg`,
    );

    const availability = {
      kinase: kinaseName,
      plot_available: fs.existsSync(plotFile),
      expression_available: fs.existsSync(expressionFile),
      plot_url: fs.existsSync(plotFile) ? `/api/assets/kinase-plot/${kinaseName}` : null,
      expression_url: fs.existsSync(expressionFile)
        ? `/api/assets/kinase-expression/${kinaseName}`
        : null,
    };

    res.json(availability);
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.post('/api/assets/kinase-batch-availability', (req, res) => {
  try {
    let { kinases } = req.body;

    if (typeof kinases === 'string') {
      kinases = kinases
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
    }

    if (!Array.isArray(kinases) || kinases.length === 0) {
      return res.status(400).json({ error: 'Kinases array is required' });
    }

    const results = kinases.map((kinaseName) => {
      const plotFile = path.join(
        __dirname,
        '../assets/kinase_centric_plots_svg',
        `${kinaseName}_plot.svg`,
      );
      const expressionFile = path.join(
        __dirname,
        '../assets/kinase_svg_plots',
        `${kinaseName}_expression.svg`,
      );

      return {
        kinase: kinaseName,
        plot_available: fs.existsSync(plotFile),
        expression_available: fs.existsSync(expressionFile),
        plot_url: fs.existsSync(plotFile) ? `/api/assets/kinase-plot/${kinaseName}` : null,
        expression_url: fs.existsSync(expressionFile)
          ? `/api/assets/kinase-expression/${kinaseName}`
          : null,
      };
    });

    res.json({
      total: results.length,
      results: results,
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// CSV download & Disease APIs
// ==============================
app.get('/api/download-csv', (req, res) => {
  const csvPath = path.join(__dirname, '../KinaseDB.csv');
  res.download(csvPath, 'KinaseDB.csv', (err) => {
    if (err) {
      res.status(500).json({ error: 'Failed to download CSV.' });
    }
  });
});

app.get('/api/diseases', (req, res) => {
  try {
    const csvPath = path.join(__dirname, '../Kinase_Diseases_Dataset.csv');
    const diseases = new Set();
    fs.createReadStream(csvPath)
      .pipe(csv())
      .on('data', (row) => {
        const name = (row['Disease_Name'] || row['disease_name'] || '').trim();
        if (name) diseases.add(name);
      })
      .on('end', () => {
        const arr = Array.from(diseases).sort();
        res.json({ count: arr.length, diseases: arr });
      })
      .on('error', (err) => {
        res.status(500).json({ error: 'Failed to read CSV', details: err.message });
      });
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// Kinase profile JSON API
// ==============================
app.get('/api/kinase-profile-json/:kinaseName', (req, res) => {
  try {
    const { kinaseName } = req.params;
    const filename = `${kinaseName}_profile.csv`;
    const csvPath = path.join(__dirname, '../kinase_centric_data', filename);

    // Check if file exists
    if (!fs.existsSync(csvPath)) {
      return res.status(404).json({
        error: `Kinase profile not found: ${kinaseName}`,
        suggestion: 'Use /api/available-kinases to see available kinase profiles'
      });
    }

    const results = [];
    fs.createReadStream(csvPath)
      .pipe(csv())
      .on('data', (row) => {
        results.push(row);
      })
      .on('end', () => {
        res.json({
          kinase: kinaseName,
          filename: filename,
          recordCount: results.length,
          data: results
        });
      })
      .on('error', (err) => {
        res.status(500).json({
          error: 'Failed to read kinase profile',
          details: err.message
        });
      });
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// Raw graph data download APIs
// ==============================
function sanitizeKinaseInput(value) {
  return String(value || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '');
}

function resolveKinaseCsvPath(baseDir, kinaseName, suffix) {
  const safeKinase = sanitizeKinaseInput(kinaseName);
  if (!safeKinase) return null;

  const expectedFile = `${safeKinase.toUpperCase()}${suffix}`;
  const directPath = path.join(baseDir, expectedFile);
  if (fs.existsSync(directPath)) return directPath;

  const files = fs.readdirSync(baseDir).filter((f) => f.endsWith(suffix));
  const matched = files.find(
    (f) => f.toLowerCase() === `${safeKinase.toLowerCase()}${suffix.toLowerCase()}`,
  );

  return matched ? path.join(baseDir, matched) : null;
}

app.get('/api/download/kinase-expression/:kinaseName', (req, res) => {
  try {
    const { kinaseName } = req.params;
    const expressionDir = path.join(__dirname, '../kinase_expression_profiles');
    const filePath = resolveKinaseCsvPath(expressionDir, kinaseName, '_expression_profile.csv');

    if (!filePath) {
      return res.status(404).json({
        error: `Raw kinase expression data not found for: ${kinaseName}`,
      });
    }

    const outFile = path.basename(filePath);
    return res.download(filePath, outFile);
  } catch (err) {
    console.error('download kinase-expression raw data error:', err);
    return res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/download/kinase-centric/:kinaseName', (req, res) => {
  try {
    const { kinaseName } = req.params;
    const centricDir = path.join(__dirname, '../kinase_centric_data');
    const filePath = resolveKinaseCsvPath(centricDir, kinaseName, '_profile.csv');

    if (!filePath) {
      return res.status(404).json({
        error: `Raw kinase-centric data not found for: ${kinaseName}`,
      });
    }

    const outFile = path.basename(filePath);
    return res.download(filePath, outFile);
  } catch (err) {
    console.error('download kinase-centric raw data error:', err);
    return res.status(500).json({ error: 'Server error', details: err.message });
  }
});

app.get('/api/download/raw-graph-data/available', (req, res) => {
  try {
    const expressionDir = path.join(__dirname, '../kinase_expression_profiles');
    const centricDir = path.join(__dirname, '../kinase_centric_data');

    const expressionKinases = fs
      .readdirSync(expressionDir)
      .filter((f) => f.endsWith('_expression_profile.csv'))
      .map((f) => f.replace('_expression_profile.csv', ''));

    const centricKinases = fs
      .readdirSync(centricDir)
      .filter((f) => f.endsWith('_profile.csv'))
      .map((f) => f.replace('_profile.csv', ''));

    return res.json({
      kinase_expression_count: expressionKinases.length,
      kinase_centric_count: centricKinases.length,
      kinase_expression: expressionKinases,
      kinase_centric: centricKinases,
    });
  } catch (err) {
    console.error('list raw graph data availability error:', err);
    return res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// kinase–disease lookup
app.get('/api/kinase-disease-lookup', (req, res) => {
  try {
    const { uniprot, disease } = req.query;
    if (
      (!uniprot || String(uniprot).trim() === '') &&
      (!disease || String(disease).trim() === '')
    ) {
      return res
        .status(400)
        .json({ error: 'Provide either `uniprot` or `disease` query parameter.' });
    }

    const csvPath = path.join(__dirname, '../Kinase_Diseases_Dataset.csv');
    const uniprotInputs = uniprot
      ? String(uniprot)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      : [];
    const diseaseInputs =
      disease && String(disease).trim() !== '' ? [String(disease).trim()] : [];

    const resultsMap = {};

    fs.createReadStream(csvPath)
      .pipe(csv())
      .on('data', (row) => {
        const rowUniRaw = (row['UniProt'] || row['uniprot'] || '').trim();
        const rowEnsembl = (row['Ensembl'] || row['ensembl'] || '').trim();
        const rowDiseaseRaw = (row['Disease_Name'] || row['disease_name'] || '').trim();
        const rowDiseaseId = (row['Disease_ID'] || row['disease_id'] || '').trim();
        const rowDatasource =
          (row['Datasource_Scores'] ||
            row['datasource_scores'] ||
            row['Datasource_Scores'] ||
            ''
          ).trim();
        const rowScore = (row['Score'] || row['score'] || '').trim();
        const rowGeneName = (row['Gene_Name'] || row['gene_name'] || '').trim();

        if (!rowUniRaw && !rowDiseaseRaw) return;

        const outRow = {
          UniProt: rowUniRaw,
          Ensembl: rowEnsembl,
          Disease_ID: rowDiseaseId,
          Disease_Name: rowDiseaseRaw,
          Datasource_Scores: rowDatasource,
          Score: rowScore,
          Gene_Name: rowGeneName,
        };

        if (uniprotInputs.length > 0 && rowUniRaw) {
          uniprotInputs.forEach((inp) => {
            if (inp && inp.toLowerCase() === rowUniRaw.toLowerCase()) {
              if (!resultsMap[inp]) resultsMap[inp] = [];
              resultsMap[inp].push(outRow);
            }
          });
        }

        if (diseaseInputs.length > 0 && rowDiseaseRaw) {
          diseaseInputs.forEach((inp) => {
            if (inp && inp.toLowerCase() === rowDiseaseRaw.toLowerCase()) {
              if (!resultsMap[inp]) resultsMap[inp] = [];
              resultsMap[inp].push(outRow);
            }
          });
        }
      })
      .on('end', () => {
        const formatted = {};
        Object.keys(resultsMap).forEach((k) => {
          const seen = new Set();
          const uniq = [];
          (resultsMap[k] || []).forEach((r) => {
            const key = JSON.stringify([
              r.UniProt,
              r.Ensembl,
              r.Disease_ID,
              r.Disease_Name,
              r.Datasource_Scores,
              r.Score,
            ]);
            if (!seen.has(key)) {
              seen.add(key);
              uniq.push(r);
            }
          });
          formatted[k] = uniq;
        });

        if (uniprotInputs.length > 0 && diseaseInputs.length === 0) {
          const out = uniprotInputs.map((u) => ({ uniprot: u, rows: formatted[u] || [] }));
          return res.json({ results: out });
        }
        if (diseaseInputs.length > 0 && uniprotInputs.length === 0) {
          const out = diseaseInputs.map((d) => ({ disease: d, rows: formatted[d] || [] }));
          return res.json({ results: out });
        }
        return res.json({ results: formatted });
      })
      .on('error', (err) => {
        res.status(500).json({ error: 'Failed to read CSV', details: err.message });
      });
  } catch (err) {
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});

// ==============================
// 1000 Genomes CSVs grouped by gene
// ==============================
app.get('/api/1000genome/by-gene', async (req, res) => {
  try {
    const variantPath = path.join(__dirname, '../1000genome_kinase_variant_table.csv');
    const burdenPath = path.join(__dirname, '../1000genome_kinase_population_mutation_burden.csv');

    const readCsvByGene = (filePath, geneCol) =>
      new Promise((resolve, reject) => {
        const map = {};
        fs.createReadStream(filePath)
          .pipe(csv())
          .on('data', (row) => {
            const geneRaw = (row[geneCol] || row['gene_id'] || row['gene'] || '').trim();
            if (!geneRaw) return;
            const geneKey = geneRaw.toUpperCase();
            if (!map[geneKey]) map[geneKey] = [];
            map[geneKey].push(row);
          })
          .on('end', () => resolve(map))
          .on('error', (err) => reject(err));
      });

    const [variantByGene, burdenByGene] = await Promise.all([
      readCsvByGene(variantPath, 'Gene_name'),
      readCsvByGene(burdenPath, 'Gene_name'),
    ]);

    res.json({
      variant_table_by_gene: variantByGene,
      population_mutation_burden_by_gene: burdenByGene,
      stats: {
        variant_gene_count: Object.keys(variantByGene).length,
        burden_gene_count: Object.keys(burdenByGene).length,
      },
    });
  } catch (err) {
    console.error('1000genome/by-gene error:', err);
    res.status(500).json({ error: 'Failed to read 1000genome CSVs', details: err.message });
  }
});

// ==============================
// New Plotly tissue–cell-type endpoint
// ==============================
// Plotly tissue–cell-type endpoint
// ==============================
// ==============================
// Plotly tissue–cell-type endpoint (Viridis)
// ==============================
// ==============================
// New Plotly tissue–cell-type endpoint (with Top N)
// ==============================
// ==============================
// New Plotly tissue–cell-type endpoint (with limit)
// ==============================
app.get("/api/tissue_plot", async (req, res) => {
  const tissue = req.query.tissue;
  const cell_type = req.query.cell_type;

  // read limit from query, default 50, clamp 1–200
  let limit = parseInt(req.query.limit, 10);
  if (Number.isNaN(limit) || limit <= 0) limit = 50;
  if (limit > 200) limit = 200;

  if (!tissue || !cell_type) {
    return res.status(400).json({ error: "Missing tissue or cell_type" });
  }

  const csvPath = path.join(__dirname, "..", "kinase_summary_for_database.csv");

  const rows = fs
    .readFileSync(csvPath, "utf8")
    .trim()
    .split("\n")
    .slice(1) // skip header
    .map((row) => row.split(","))
    .filter((r) => r.length >= 5)
    .map((r) => ({
      tissue: r[0],
      cell_type: r[1],
      gene_name: r[2],
      mean_expression: parseFloat(r[3]),
      pct_expressing: parseFloat(r[4]),
    }))
    .filter((x) => x.tissue === tissue && x.cell_type === cell_type)
    .sort((a, b) => b.pct_expressing - a.pct_expressing)
    .slice(0, limit);  // <-- use limit here

  const genes = rows.map((r) => r.gene_name);
  const pct = rows.map((r) => r.pct_expressing);
  const mean = rows.map((r) => r.mean_expression);

  if (genes.length === 0) {
    return res.json({ bar: { data: [], layout: {} }, heatmap: { data: [], layout: {} } });
  }

  // --- normalise for heatmap (0–1) ---
  const minPct = Math.min(...pct);
  const maxPct = Math.max(...pct);
  const minMean = Math.min(...mean);
  const maxMean = Math.max(...mean);

  const normPct = pct.map((v) =>
    maxPct === minPct ? 0 : (v - minPct) / (maxPct - minPct)
  );
  const normMean = mean.map((v) =>
    maxMean === minMean ? 0 : (v - minMean) / (maxMean - minMean)
  );

  // -------- BAR PLOT (Viridis) ----------
  const bar = {
    data: [
      {
        x: genes,
        y: pct,
        type: "bar",
        marker: {
          color: mean,
          colorscale: "Viridis",
          showscale: true,
          colorbar: {
            title: "Mean expression in expressing cells",
            thickness: 15,
          },
        },
        hovertemplate:
          "Gene: %{x}<br>% expressing: %{y:.2f}<br>Mean expr: %{marker.color:.2f}<extra></extra>",
      },
    ],
    layout: {
      title: {
        text: `Top Kinase Expression — ${cell_type} (${tissue})`,
        font: { size: 22, color: "#222", family: "Arial" },
        x: 0.5,
        y: 0.97,
      },
      xaxis: { title: "Gene Name", tickangle: -60, automargin: true },
      yaxis: { title: "% expressing cells" },
      margin: { t: 80, b: 150, l: 80, r: 80 },
      height: 550,
    },
  };

  // -------- HEATMAP (Viridis) ----------
  // -------- HEATMAP (Viridis) ----------
  // Build z as N rows × 2 columns: [pct_expressing, mean_expression]
  const zMatrix = genes.map((_, i) => [normPct[i], normMean[i]]);

  const heatmap = {
    data: [
      {
        x: ["pct_expressing", "mean_expression"],
        y: genes,
        z: zMatrix,
        type: "heatmap",
        colorscale: "Viridis",
        showscale: true,
        colorbar: {
          title: "Scaled value (0–1)",
        },
        hovertemplate:
          "Gene: %{y}<br>Metric: %{x}<br>Value (scaled 0–1): %{z:.2f}<extra></extra>",
      },
    ],
    layout: {
      title: {
        text: `Kinase Expression Heatmap — ${cell_type} (${tissue})`,
        font: { size: 22, color: "#222", family: "Arial" },
        x: 0.5,
        y: 0.97,
      },
      xaxis: { title: "Metric" },
      yaxis: { title: "Gene", automargin: true },
      margin: { t: 100, b: 60, l: 150, r: 60 },
      height: 750,
    },
  };

  res.json({ bar, heatmap });
});

// ==============================
// Download raw tissue/cell-type data as CSV
// ==============================
app.get("/api/tissue_plot_csv", (req, res) => {
  const tissue = req.query.tissue;
  const cell_type = req.query.cell_type;

  if (!tissue || !cell_type) {
    return res.status(400).json({ error: "Missing tissue or cell_type" });
  }

  try {
    const csvPath = path.join(__dirname, "..", "kinase_summary_for_database.csv");

    const lines = fs.readFileSync(csvPath, "utf8").trim().split("\n");
    if (lines.length === 0) {
      return res.status(500).json({ error: "CSV file is empty" });
    }

    const header = lines[0]; // keep original header
    const filteredRows = lines
      .slice(1)
      .map((row) => row.split(","))
      .filter((cols) => cols.length >= 5 && cols[0] === tissue && cols[1] === cell_type)
      .map((cols) => cols.join(","));

    const out = [header, ...filteredRows].join("\n");

    res.header("Content-Type", "text/csv");
    res.attachment(`kinase_tissue_${tissue}_${cell_type}.csv`);
    return res.send(out);
  } catch (err) {
    console.error("tissue_plot_csv error:", err);
    return res.status(500).json({ error: "Server error", details: err.message });
  }
});


// ==============================
// MSP API (Mutation / MSP data)
// ==============================
app.get('/api/msp/:uniprot/summary', (req, res) => {
  const uniprot = String(req.params.uniprot || '').trim();
  const summary = mspSummaryByUniprot[uniprot];
  return res.json({ ok: true, summary: summary || null });
});

app.get('/api/msp/:uniprot/residues', (req, res) => {
  const uniprot = String(req.params.uniprot || '').trim();
  const residues = mspResiduesByUniprot[uniprot] || [];
  return res.json({ ok: true, residues });
});


// ==============================
// Start server (load disease CSVs first)
// ==============================
const PORT = 5002;

// Function to sync KPS data from kps_summary to UsableData
async function syncKpsData() {
  try {
    const db = mongoose.connection.db;

    console.log('[KPS] Starting KPS sync...');
    let updated = 0, notfound = 0;

    const kpsDocs = await db.collection('kps_summary').find({}).toArray();
    console.log(`[KPS] Found ${kpsDocs.length} KPS records in kps_summary`);

    if (kpsDocs.length === 0) {
      console.log('[KPS] No KPS data in kps_summary collection');
      return;
    }

    for (const doc of kpsDocs) {
      const u = (doc.uniprot_id || '').toString().trim().toUpperCase();
      if (!u) continue;

      const kps = doc.kps || {};

      // Use global_score as overall (new FINAL files use global_score, not best_kps)
      const overall_score = kps.global_score ?? kps.best_kps ?? kps.overall ?? null;

      const result = await db.collection('UsableData').updateOne(
        { uniprot_id: u },
        {
          $set: {
            'kps.overall': overall_score,
            'kps.best_kps': overall_score,
            'kps.global_score': kps.global_score ?? null,
            'kps.best_disease': kps.best_disease ?? null,
            'kps.best_disease_delta': kps.best_disease_delta ?? null,
            'kps.tier': kps.tier ?? null,
            'kps.tier_number': kps.tier_number ?? null,
            'kps.n_diseases_scored': kps.n_diseases_scored ?? 0,
            'kps.components': kps.components ?? {},
            'kps.per_disease': kps.per_disease ?? []
          }
        }
      );

      if (result.modifiedCount > 0) updated++;
      else if (result.matchedCount === 0) notfound++;
    }

    console.log(`[KPS] Sync complete: ${updated} updated, ${notfound} not found`);

    // Verify one kinase to confirm
    const verify = await db.collection('UsableData').findOne({uniprot_id: 'Q6P0Q8'});
    if (verify?.kps?.overall) {
      console.log(`[KPS] Verification - Q6P0Q8 overall: ${verify.kps.overall}`);
    }
  } catch (err) {
    console.error('[KPS] Sync error:', err.message);
  }
}

let diseaseStatusMsg = `Server running on port ${PORT} (NO disease data)`;

async function startServer() {
  try {
    await initDiseaseData();
    console.log('Disease CSVs loaded.');
    diseaseStatusMsg = `Server running on port ${PORT}`;
  } catch (err) {
    console.error('Failed to initialise disease data:', err);
  }

  // Sync KPS data after disease data is loaded
  await syncKpsData();

  console.log('Starting server...');
  app.listen(PORT, () => {
    console.log(diseaseStatusMsg);
  });
}

startServer();
/* --- Compatibility route: GET /api/kinase?uniprot=... --- */
app.get('/api/kinase', async (req, res) => {
  try {
    const uniRaw = (req.query.uniprot || req.query.uniprot_id || '').toString().trim();
    if (!uniRaw) return res.status(400).json({ error: 'Missing ?uniprot= parameter' });
    const uniprot = uniRaw.toUpperCase();

    // Use raw collection access so we don't need to rely on model import names.
    let doc = await mongoose.connection.db
      // .collection('usabledatas')
      .collection('UsableData')
      .findOne({ uniprot_id: uniprot }, { projection: { _id: 0 } });

    // R1.3 fallback: only on miss — resolve a deprecated/secondary accession and retry.
    let resolvedFrom = null;
    if (!doc) {
      const primary = resolvePrimaryAccession(uniprot);
      if (primary) {
        doc = await mongoose.connection.db
          .collection('UsableData')
          .findOne({ uniprot_id: primary.toUpperCase() }, { projection: { _id: 0 } });
        if (doc) resolvedFrom = { input: uniRaw, kind: 'uniprot_accession', resolved_to: primary };
      }
    }

    if (!doc) return res.status(404).json({ error: 'not found', uniprot });
    return res.json(resolvedFrom ? { ...doc, resolved_from: resolvedFrom } : doc);
  } catch (err) {
    console.error('GET /api/kinase error', err);
    return res.status(500).json({ error: 'server error' });
  }
});
/* --- end compatibility route --- */

// Coarse kinase-type classification (Tyrosine / Serine-Threonine / Lipid / Other-non-canonical),
// derived from fields already in kps_summary.csv (Manning group/family + UniProt protein name /
// EC number) -- no new data source, no fabricated categories. Order matters: UniProt's recommended
// name ("Tyrosine-protein kinase X", "Serine/threonine-protein kinase X") is the most reliable
// signal and is checked first; Manning group and EC number (2.7.10.x = Tyr, 2.7.11/12.x = Ser/Thr)
// are used as fallbacks for the ~140 kinases with a blank Manning group. A small residual (~35/559)
// -- bromodomain readers, nucleoside-diphosphate kinases, guanylyl cyclases, etc -- genuinely aren't
// classical protein kinases and are honestly left as "Other / non-canonical" rather than force-fit.
function classifyKinaseType(row) {
  const g = row.group || '';
  const fam = row.family || '';
  const names = row['protein names'] || '';
  if (/tyrosine-protein kinase/i.test(names) || g === 'TK') return 'Tyrosine kinase';
  if (/PI3-kinase|PI4-kinase|phosphatidylinositol.{0,25}kinase|phosphoinositide.{0,25}kinase/i.test(names)) return 'Lipid kinase';
  if (/serine\/threonine-protein kinase|serine-protein kinase|threonine-protein kinase/i.test(names)) return 'Serine/Threonine kinase';
  if (['AGC', 'CAMK', 'CK1', 'CMGC', 'STE', 'TKL'].includes(g)) return 'Serine/Threonine kinase';
  if (fam === 'PIKK' || fam === 'PDHK' || g === 'Other' || g === 'Atypical') return 'Serine/Threonine kinase';
  const ecMatch = names.match(/EC (\d+\.\d+\.\d+\.\d+)/);
  const ec = ecMatch ? ecMatch[1] : null;
  if (ec) {
    if (ec.startsWith('2.7.10')) return 'Tyrosine kinase';
    if (ec.startsWith('2.7.11') || ec.startsWith('2.7.12')) return 'Serine/Threonine kinase';
    if (['2.7.1.137', '2.7.1.153', '2.7.1.67', '2.7.1.68'].includes(ec)) return 'Lipid kinase';
  }
  return 'Other / non-canonical';
}

// ==============================
// KPS summary API
// ==============================
app.get('/api/kps-summary', (req, res) => {
  try {
    const csvPath = path.join(__dirname, '../kps_summary.csv');
    console.log('kps-summary requested, reading:', csvPath);
    if (!fs.existsSync(csvPath)) {
      console.error('kps-summary CSV not found at', csvPath);
      return res.status(500).json({ error: 'kps_summary.csv not found', path: csvPath });
    }

    const results = [];
    fs.createReadStream(csvPath)
      .pipe(csv())
      .on('data', (row) => {
        row.kinase_type = classifyKinaseType(row);
        results.push(row);
      })
      .on('end', () => {
        // Return raw array for frontend compatibility
        res.json(results);
      })
      .on('error', (err) => {
        console.error('kps-summary CSV read error:', err);
        res.status(500).json({ error: 'Failed to read kps_summary CSV', details: err.message });
      });
  } catch (err) {
    console.error('kps-summary handler error:', err);
    res.status(500).json({ error: 'Server error', details: err.message });
  }
});