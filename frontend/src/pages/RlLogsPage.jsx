export default function RlLogsPage({ logs, stats }) {
  function exportCsv() {
    const headers = ["review_id", "session_code", "review_type", "duration_sec", "ai_suggestion", "final_call", "agreed_with_ai", "training_eligible", "notes", "timestamp"];
    const rows = logs.map((row) => headers.map((key) => JSON.stringify(row[key] ?? "")).join(","));
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "smart_turf_umpire_rl_logs.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return <div className="ledger-content">
    <div className="ledger-stats">
      {[["REVIEWS LOGGED", stats.count], ["AGREED WITH AI", stats.agreed], ["OVERRIDES", stats.overrides], ["TRAINING ELIGIBLE", stats.eligible]].map(([label, count]) => <div key={label}><span className="micro">{label}</span><strong>{count.toString().padStart(2, "0")}</strong></div>)}
    </div>
    <div className="ledger-table-head"><span className="micro">DECISION REGISTER / {logs.length.toString().padStart(2, "0")} ENTRIES</span><button className="btn" type="button" onClick={exportCsv} disabled={!logs.length}>EXPORT CSV ↗</button></div>
    {!logs.length ? <div className="ledger-empty"><span className="micro">NO ENTRIES / THE LEDGER IS CLEAR</span><p>Confirm an umpire decision at the desk to record it here.</p></div> : <div className="table-wrap" data-lenis-prevent><table className="table"><thead><tr><th>REVIEW</th><th>SESSION</th><th>TYPE</th><th>CLIP</th><th>AI CALL</th><th>FINAL CALL</th><th>AGREEMENT</th><th>TRAINING</th></tr></thead><tbody>{logs.map((row) => <tr key={row.review_id}><td>{row.review_id}</td><td>{row.session_code}</td><td>{row.review_type}</td><td>{row.duration_sec}s</td><td>{row.ai_suggestion}</td><td><strong className={`call-tone ${row.final_call.toLowerCase()}`}>{row.final_call}</strong></td><td>{row.agreed_with_ai ? "AGREED" : "OVERRIDE"}</td><td>{row.training_eligible ? "ELIGIBLE" : "EXCLUDED"}</td></tr>)}</tbody></table></div>}
  </div>;
}
