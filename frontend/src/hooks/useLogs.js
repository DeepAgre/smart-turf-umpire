import { useCallback, useMemo, useState } from "react";

export function useLogs() {
  const [logs, setLogs] = useState([]);
  const addLog = useCallback((record) => setLogs((current) => [record, ...current]), []);
  const clearLogs = useCallback(() => setLogs([]), []);
  const stats = useMemo(() => ({
    count: logs.length,
    agreed: logs.filter((row) => row.agreed_with_ai).length,
    overrides: logs.filter((row) => row.decision_mode === "OVERRIDE_AI").length,
    eligible: logs.filter((row) => row.training_eligible).length,
  }), [logs]);
  return { logs, addLog, clearLogs, stats };
}
