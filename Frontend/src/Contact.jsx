import React from "react";

/*
  Contact page (added in revision — Reviewer 3.8).
  Static page: principal-investigator contact, institute address, and how to report issues.
  Note: the site-wide menu bar is rendered globally in App.jsx, so it is NOT included here.
*/
export default function Contact() {
  const card = {
    maxWidth: 760,
    margin: "32px auto",
    background: "#ffffff",
    border: "1px solid #dbe6ec",
    borderRadius: 10,
    padding: "28px 32px",
    boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
    fontSize: "1rem",
    color: "#083344",
    lineHeight: 1.6,
  };
  const h = { color: "#0b4a63", marginTop: 0, marginBottom: 6 };
  const label = { fontWeight: 700, color: "#0b4a63" };
  const row = { marginBottom: 14 };

  return (
    <div style={{ padding: "0 16px" }}>
      <div style={card}>
        <h2 style={h}>Contact &amp; Support</h2>
        <p style={{ marginTop: 0, color: "#456" }}>
          For questions, feedback, bug reports, or data requests regarding KinaseDB, please get in touch.
        </p>

        <div style={row}>
          <div style={label}>Principal investigator</div>
          Dr. Arjun Ray<br />
          Department of Computational Biology<br />
          Indraprastha Institute of Information Technology Delhi (IIIT-Delhi)<br />
          Okhla Industrial Estate, Phase III, New Delhi 110020, India
        </div>

        <div style={row}>
          <div style={label}>Email</div>
          <a href="mailto:kinasedb@gmail.com">kinasedb@gmail.com</a><br />
          <a href="mailto:arjun@iiitd.ac.in">arjun@iiitd.ac.in</a>
        </div>

        <div style={row}>
          <div style={label}>Report an issue / source code</div>
          Please report problems or suggestions via email above, or open an issue on our{" "}
          <a href="https://github.com/Ray-Lab01/KinaseDB" target="_blank" rel="noopener noreferrer">
            GitHub repository
          </a>
          .
        </div>

        <div style={{ ...row, marginBottom: 0, fontSize: "0.9rem", color: "#678" }}>
          KinaseDB is developed and maintained by the Ray Lab, Department of Computational Biology, IIIT-Delhi.
        </div>
      </div>
    </div>
  );
}
