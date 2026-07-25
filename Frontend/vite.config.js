import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/

// Large static data folders (PDB structures, pocket CSVs, SVG plot exports) live at the
// Frontend project root, outside public/, so they are not part of the production build's
// dist/. The dev server used to serve them directly (it exposes the whole project root);
// the production preview server only serves dist/, so they are proxied to the backend
// instead, which now serves them via express.static (see Backend/server/index.js).
const dataProxy = {
  '/api': 'http://localhost:5002',
  '/PDB': 'http://localhost:5002',
  '/pdb_files': 'http://localhost:5002',
  '/pocketData': 'http://localhost:5002',
  '/pocket.txt': 'http://localhost:5002',
  '/kinase_centric_plots_svg': 'http://localhost:5002',
  '/kinase_svg_plots': 'http://localhost:5002',
  '/tissue_centric_barcharts_svg': 'http://localhost:5002',
  '/tissue_centric_heatmaps_svg': 'http://localhost:5002',
  '/tissue_centric_svg_plots': 'http://localhost:5002',
}

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: ["kinasedb.raylab.iiitd.edu.in"],
    hmr: false,
    proxy: dataProxy
  },
  preview: {
    host: true,
    allowedHosts: ["kinasedb.raylab.iiitd.edu.in"],
    proxy: dataProxy
  }
})
