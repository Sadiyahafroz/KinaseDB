// The frontend uses Vite. If you set `VITE_API_HOST` in your environment
// (e.g. VITE_API_HOST=http://localhost:5001) the code will use that host.
// Otherwise defaults to root `/` so requests go to the same origin under `/api/`.
const HOST = typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_HOST
	? String(import.meta.env.VITE_API_HOST).replace(/\/+$/, '')
	: '';
export const base_url = HOST ? HOST + '/' : '/';
export const extension_urls = 'api/';
export const search = 'search?';
export const batch_result = 'batch-search';
export const download_batch_csv = 'download-batch-csv';
export const blast_search = 'blast-search';
// export const download_csv = 'download-csv'; // Commented for now to stop downloading whole database
export const download_csv = 'dummyDownload'; // Changed to limited download
export const search_kinase = 'search';
export const get_disease_list = 'diseases';
export const kinase_disease_lookup_disease = 'kinase-disease-lookup?disease=';
export const kinase_disease_lookup_uniprot = 'kinase-disease-lookup?uniprot=';
export const get_tissue_list = 'tissues';
export const kinase_tissue_lookup_tissue = 'kinase-tissue-lookup?tissue=';
export const kinase_tissue_lookup_uniprot = 'kinase-tissue-lookup?uniprot=';
