import React from "react";
import { BrowserRouter as Router } from "react-router-dom";
import 'bootstrap/dist/css/bootstrap.min.css';

import Navbar from "./Navbar.jsx";
import AppRouter from "./AppRouter";

function App() {
  return (
    <Router>
      <Navbar />

      <div className="container-fluid" style={{ paddingLeft: 0, paddingRight: 0 }}>
        <div
          style={{
            minHeight: "calc(100vh - 70px)",
            background: "#eef4fb",
            paddingTop: 24,
            paddingBottom: 40,
          }}
        >
          <div className="container">
            <AppRouter />
          </div>
        </div>
      </div>
    </Router>
  );
}

export default App;

