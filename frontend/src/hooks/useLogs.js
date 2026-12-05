import { useCallback, useMemo, useState } from "react";

export function useLogs() {
  const [logs, setLogs] = useState([]);
  const addLog = useCallback((record) => setLogs((current) => [record, ...current]), []);
  const clearLogs = useCallback(() => setLogs([]), []);
  const stats = useMemo(() => ({
    count: logs.length,
    fair: logs.filter((row) => row.final_call === "FAIR_DELIVERY").length,
    wides: logs.filter((row) => row.final_call === "WIDE_BALL").length,
    noBalls: logs.filter((row) => row.final_call === "NO_BALL").length,
  }), [logs]);
  return { logs, addLog, clearLogs, stats };
}
