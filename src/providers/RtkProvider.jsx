import { useCallback, useEffect, useMemo, useState } from "react";
import { useSnackbar } from "notistack";
import { basesocket } from "../components/socket.io/socket";
import { RtkContext } from "../contexts/RtkContext";
import { useConnectionStatus } from "../contexts/ConnectionContext";

// The base broadcasts rtkStatus at 1 Hz
const STALE_AFTER_MS = 3000;
// Configuring the receiver waits for a UBX ACK per message
const SET_MODE_TIMEOUT_MS = 15000;

export const RtkProvider = ({ children }) => {
  const { enqueueSnackbar } = useSnackbar();
  const { baseConnected } = useConnectionStatus();
  const [status, setStatus] = useState(null);
  const [stale, setStale] = useState(false);
  const [pending, setPending] = useState(false);
  const [surveyMinutes, setSurveyMinutes] = useState(1);
  const [accuracyLimitM, setAccuracyLimitM] = useState(2);

  useEffect(() => {
    if (!baseConnected) {
      setStatus(null);
      setStale(false);
      return undefined;
    }

    let active = true;
    let staleTimer = null;

    const onStatus = (data) => {
      if (!active) return;
      setStatus(data);
      setStale(false);
      clearTimeout(staleTimer);
      staleTimer = setTimeout(() => setStale(true), STALE_AFTER_MS);
    };

    basesocket.on("rtkStatus", onStatus);
    basesocket.timeout(3000).emit("getRtkStatus", (err, res) => {
      if (!err && res) onStatus(res);
    });
    staleTimer = setTimeout(() => setStale(true), STALE_AFTER_MS);

    return () => {
      active = false;
      basesocket.off("rtkStatus", onStatus);
      clearTimeout(staleTimer);
    };
  }, [baseConnected]);

  // socket.io buffers emits while disconnected, which would apply a stale click after a reconnect
  const setBaseMode = useCallback(
    (enabled, minDurationS, accuracyLimitM) => {
      if (!basesocket.connected) {
        enqueueSnackbar("Base is offline", { variant: "error", preventDuplicate: true });
        return;
      }
      const payload = enabled ? { enabled, minDurationS, accuracyLimitM } : { enabled };
      setPending(true);
      basesocket.timeout(SET_MODE_TIMEOUT_MS).emit("setRtkBaseMode", payload, (err, res) => {
        setPending(false);
        if (err || !res) {
          enqueueSnackbar("Base did not answer the base mode request", { variant: "error", preventDuplicate: true });
        } else if (res.status !== "OK") {
          enqueueSnackbar(res.error || "Base mode request failed", { variant: "error", preventDuplicate: true });
        }
      });
    },
    [enqueueSnackbar],
  );

  const value = useMemo(
    () => ({
      status,
      stale,
      pending,
      setBaseMode,
      surveyMinutes,
      setSurveyMinutes,
      accuracyLimitM,
      setAccuracyLimitM,
    }),
    [status, stale, pending, setBaseMode, surveyMinutes, accuracyLimitM],
  );

  return <RtkContext.Provider value={value}>{children}</RtkContext.Provider>;
};
export default RtkProvider;
