export default function RlLogsPage({ logs, stats }) {
  function exportCsv() {
    const headers = ["review_id", "session_code", "review_type", "duration_sec", "ai_suggestion", "decision_mode", "final_call", "notes", "timestamp"];
    const rows = logs.map((row) => headers.map((key) => JSON.stringify(row[key] ?? "")).join(","));
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "smart_turf_umpire_rl_logs.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function displayCall(call) {
    return call ? call.replace(/_/g, " ") : "—";
  }

  return <div className="ledger-content">
    <div className="ledger-stats">
      {[["REVIEWS LOGGED", stats.count], ["FAIR", stats.fair], ["WIDE", stats.wides], ["NO-BALL", stats.noBalls]].map(([label, count]) => <div key={label}><span className="micro">{label}</span><strong>{count.toString().padStart(2, "0")}</strong></div>)}
    </div>
    <div className="ledger-table-head"><span className="micro">DECISION REGISTER / {logs.length.toString().padStart(2, "0")} ENTRIES</span><button className="btn" type="button" onClick={exportCsv} disabled={!logs.length}>EXPORT CSV ↗</button></div>
    {!logs.length ? <div className="ledger-empty"><span className="micro">NO ENTRIES / THE LEDGER IS CLEAR</span><p>Finalize an umpire review to add it here.</p></div> : <div className="table-wrap" data-lenis-prevent><table className="table"><thead><tr><th>REVIEW</th><th>SESSION</th><th>TYPE</th><th>CLIP</th><th>DEMO SUGGESTION</th><th>UMPIRE ACTION</th><th>FINAL CALL</th><th>NOTES</th></tr></thead><tbody>{logs.map((row) => <tr key={row.review_id}><td>{row.review_id}</td><td>{row.session_code}</td><td>{row.review_type}</td><td>{Number(row.duration_sec).toFixed(1)}s</td><td><strong className={`call-tone ${(row.ai_suggestion || "").toLowerCase()}`}>{displayCall(row.ai_suggestion)}</strong></td><td>{row.decision_mode === "USE_SUGGESTION" ? "Used suggestion" : "Overrode suggestion"}</td><td><strong className={`call-tone ${row.final_call.toLowerCase()}`}>{displayCall(row.final_call)}</strong></td><td>{row.notes || "—"}</td></tr>)}</tbody></table></div>}
  </div>;
}
