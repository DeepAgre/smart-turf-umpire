import { useState } from "react";
import { validateSessionCode } from "../services/api";

export default function SessionConnectPage({ onSessionConnected }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleConnect(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const session = await validateSessionCode(code);
      await onSessionConnected(session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="locked-stage">
        <section className={`session-panel ${error ? "is-invalid" : ""}`}>
          <div className="panel-heading">
            <div>
              <h2>Open a match</h2>
              <p>Choose a turf or enter its name.</p>
            </div>
          </div>
          <form onSubmit={handleConnect}>
            <label className="field-label" htmlFor="session-code">Turf name</label>
            <input
              id="session-code"
              className="input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="For example, Turf A or turfa"
              autoComplete="off"
            />
            {error && <p className="form-error turf-error" role="alert">ERR 01 / TURF NOT FOUND · {error}</p>}
            <button type="submit" className="btn btn-primary open-session" disabled={loading || !code.trim()}>
              {loading ? "Opening session…" : "Open session"}
            </button>
          </form>

        </section>
    </div>
  );
}
