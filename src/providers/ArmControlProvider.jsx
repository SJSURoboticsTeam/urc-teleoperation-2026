import { useEffect, useRef, useState } from "react";
import { useSnackbar } from "notistack";
import { robotsocket } from "../components/socket.io/socket";
import { ArmControlContext } from "../contexts/ArmControlContext";
import { useAutonomyMode } from "../contexts/AutonomyModeContext";
import { useSoftStop } from "../contexts/SoftStopContext";

const offlineMode =
  import.meta.env.MODE === "lite" || import.meta.env.MODE === "demo";

export default function ArmControlProvider({ children }) {
  const { enqueueSnackbar } = useSnackbar();
  const { autonomyEnabled } = useAutonomyMode();
  const { softStopActive } = useSoftStop();
  const [mySid, setMySid] = useState(null);
  const [controlState, setControlState] = useState(null);
  const [pending, setPending] = useState(null);

  const [syncError, setSyncError] = useState(null);
  const revision = useRef(0);

  function applySnapshot(state) {
    revision.current += 1;
    const owner = state?.controllerSid;
    if (state?.armProtocol !== 1 || !(owner === null || (typeof owner === "string" && owner))) {
      setControlState(null);
      setSyncError(state ? "Incompatible rover arm software" : "Arm control sync failed. Retrying…");
      return;
    }
    setControlState(state);
    setSyncError(null);
  }

  useEffect(() => {
    if (offlineMode) return;
    const onConnect = () => {
      setMySid(robotsocket.id);
    };

    const onDisconnect = () => {
      revision.current += 1;
      setMySid(null);
      setControlState(null);
      setSyncError(null);
      setPending(null);
    };

    robotsocket.on("armControlState", applySnapshot);
    robotsocket.on("connect", onConnect);
    robotsocket.on("disconnect", onDisconnect);
    if (robotsocket.connected) onConnect();

    return () => {
      robotsocket.off("armControlState", applySnapshot);
      robotsocket.off("connect", onConnect);
      robotsocket.off("disconnect", onDisconnect);
    };
  }, []);

  useEffect(() => {
    if (!mySid || pending) return;
    let cancelled = false;
    let timer;
    // Broadcasts are immediate. Periodic snapshots repair missed events.
    function refresh() {
      if (robotsocket.id !== mySid) return;
      const before = revision.current;
      robotsocket.timeout(3000).emit("getArmControl", (error, state) => {
        if (cancelled || robotsocket.id !== mySid) return;
        if (revision.current === before) applySnapshot(error ? null : state);
        timer = setTimeout(refresh, 5000);
      });
    }
    refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mySid, pending]);

  const connected = Boolean(mySid);
  const controllerSid = controlState?.controllerSid;
  const hasControl = offlineMode || (connected && controllerSid === mySid);
  const controlledByOther = Boolean(controllerSid) && controllerSid !== mySid;
  const paused = autonomyEnabled || softStopActive;
  const controlsLocked = !hasControl || paused || pending === "release";
  const canRequestControl = connected && !autonomyEnabled && controllerSid === null;

  const changeControl = (action) => {
    if (pending || !robotsocket.connected || robotsocket.id !== mySid) return;
    const requesting = action === "request";
    if (requesting ? !canRequestControl : !hasControl) return;

    const before = ++revision.current;
    setPending(action);
    const event = requesting ? "requestArmControl" : "releaseArmControl";
    robotsocket.timeout(3000).emit(event, (error, response) => {
      if (robotsocket.id !== mySid) return;
      setPending(null);
      if (revision.current === before) applySnapshot(error ? null : response);
      if (error) {
        enqueueSnackbar("Arm control request timed out.", { variant: "error" });
      } else if (response?.status !== "OK") {
        const message = requesting
          ? "Another station has arm control."
          : "Arm control could not be released.";
        enqueueSnackbar(response?.reason || message, { variant: "warning" });
      }
    });
  };

  return (
    <ArmControlContext.Provider value={{
      connected,
      synced: Boolean(controlState),
      syncError,
      hasControl,
      controlledByOther,
      controlsLocked,
      canRequestControl,
      paused,
      offlineMode,
      pending,
      requestControl: () => changeControl("request"),
      releaseControl: () => changeControl("release"),
    }}>
      {children}
    </ArmControlContext.Provider>
  );
}
