import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import './Tutorial.css';

const sections = {
  home: {
    title: 'Home',
    img: '/tutorial_screenshots/home/home.png',
    text: 'The Home page is the starting dashboard for KinaseDB. It briefly explains what the resource is, and gives you large cards to open the main tools (Search, BLAST, Batch, Disease, Tissue, Global KPS) in a single click.'
  },
  disease: {
    title: 'Disease',
    img: '/tutorial_screenshots/disease/disease.png',
    text: 'The Disease page lets you explore kinases by disease. You can scroll or search the disease list, select a disease to see its associated kinases, and open a detailed view for any kinase with one click.'
  },
  tissue: {
    title: 'Tissue',
    img: '/tutorial_screenshots/tissue/tissue.png',
    text: 'The Tissue page shows how kinases behave across different tissues. Use the controls to choose tissues or genes, and read the charts and tables to compare expression or activity between tissues.'
  },
  'global-kps': {
    title: 'Global KPS',
    img: '/tutorial_screenshots/global-kps/kps1.png',
    text: 'The Global KPS page is an overview of pocket scores for the whole kinome. You can filter, sort and search the table to quickly find kinases with interesting pocket scores and jump into their detail pages.'
  },
  'kps-explorer': {
    title: 'KPS Explorer',
    img: '/tutorial_screenshots/kps-explorer/kpsexplorer1.png',
    text: 'The KPS Explorer lets you re-weight the 8 evidence components behind the Kinase Prioritisation Score and see the whole kinome re-rank live, with a built-in glossary explaining Global vs. disease-specific scoring and what each component means.'
  },
  search: {
    title: 'Search Results',
    img: '/tutorial_screenshots/search/search1.png',
    text: 'This tutorial focuses on the page you see after a successful search. It shows the selected kinase together with its 3D structure viewer, pocket highlight and related information, so you can visually inspect the binding pocket and download the associated files.'
  },
  download: {
    title: 'Download',
    img: '/tutorial_screenshots/download/download1.png',
    text: 'The Download page lets you bulk-download the full curated resource for offline analysis, including kinase annotations, KPS scores, kinase-substrate interactions, disease associations, drug tractability, mutation and variant data, tissue expression, and structural pocket descriptors.'
  },
  api: {
    title: 'API',
    img: '/tutorial_screenshots/api/api1.png',
    text: 'The API page documents the public, authentication-free REST API. Every endpoint returns JSON and is grouped by purpose (search and retrieval, KPS scoring, disease associations, and more) with the base URL and example requests shown at the top.'
  }
};

export default function Tutorial() {
  const { page } = useParams();
  const navigate = useNavigate();
  const key = page || 'home';
  const section = sections[key] || sections['home'];
  const [index, setIndex] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/tutorial_screenshots/index.json')
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        if (!cancelled) setIndex(j);
      })
      .catch(() => {
        if (!cancelled) setIndex(null);
      });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="tutorial-root">
      <div className="tutorial-nav">
        {Object.keys(sections).map((k) => (
          <Link key={k} to={`/tutorial/${k}`} className={`tutorial-nav-item ${k === key ? 'active' : ''}`}>
            {sections[k].title}
          </Link>
        ))}
        <button className="btn btn-sm btn-link" onClick={() => navigate(-1)} style={{ marginLeft: 'auto' }}>Back</button>
      </div>

      <div className="tutorial-card">
        <h2>{section.title}</h2>

        {/* If an index exists and has items for this section, render them all with captions */}
        {index && index[key] && Array.isArray(index[key]) && index[key].length > 0 ? (
          index[key].map((item, idx) => (
            <div key={idx} style={{ marginBottom: 12 }}>
              <div className="tutorial-image-wrap">
                <img
                  src={`/tutorial_screenshots/${key}/${item.file}`}
                  alt={item.desc}
                  onError={(e) => { e.target.onerror = null; e.target.src = '/tutorial_screenshots/placeholder.png'; }}
                />
              </div>
              <p className="tutorial-text">{item.desc}</p>
            </div>
          ))
        ) : (
          <>
            <div className="tutorial-image-wrap">
              <img
                src={section.img}
                alt={section.text}
                onError={(e) => { e.target.onerror = null; e.target.src = '/tutorial_screenshots/placeholder.png'; }}
              />
            </div>
            <p className="tutorial-text">{section.text}</p>
          </>
        )}

        {/* footer intentionally left minimal for clarity */}
      </div>
    </div>
  );
}
