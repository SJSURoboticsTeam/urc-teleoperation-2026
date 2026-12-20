import { useEffect, useState } from "react";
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

  useEffect(() => {
    let stateUpdates = 0;
    const onControlState = (state) => {
      stateUpdates += 1;
      setControlState(state);
    };

    const onConnect = () => {
      const sid = robotsocket.id;
      const updatesAtConnect = stateUpdates;
      setMySid(sid);
      robotsocket.timeout(3000).emit("getArmControl", (error, state) => {
        if (!error && robotsocket.id === sid && stateUpdates === updatesAtConnect) {
          setControlState(state);
        }
      });
    };

    const onDisconnect = () => {
      setMySid(null);
      setControlState(null);
      setPending(null);
    };

    robotsocket.on("armControlState", onControlState);
    robotsocket.on("connect", onConnect);
    robotsocket.on("disconnect", onDisconnect);
    if (robotsocket.connected) onConnect();

    return () => {
      robotsocket.off("armControlState", onControlState);
      robotsocket.off("connect", onConnect);
      robotsocket.off("disconnect", onDisconnect);
    };
  }, []);

  const connected = Boolean(mySid);
  const controllerSid = controlState?.controllerSid;
  const hasControl = offlineMode || (connected && controllerSid === mySid);
  const controlledByOther = Boolean(controllerSid) && controllerSid !== mySid;
  const paused = autonomyEnabled || softStopActive;
  const controlsLocked = !hasControl || paused || pending === "release";
  const canRequestControl = connected && !autonomyEnabled && !controlledByOther;

  const changeControl = (action) => {
    if (pending || !robotsocket.connected || robotsocket.id !== mySid) return;
    const requesting = action === "request";
    if (requesting ? !canRequestControl : !hasControl) return;

    setPending(action);
    const event = requesting ? "requestArmControl" : "releaseArmControl";
    robotsocket.timeout(3000).emit(event, (error, response) => {
      if (robotsocket.id !== mySid) return;
      setPending(null);
      if (error) {
        enqueueSnackbar("Arm control request timed out.", { variant: "error" });
      } else if (response.status !== "OK") {
        const message = requesting
          ? "Another station has arm control."
          : "Arm control could not be released.";
        enqueueSnackbar(response.reason || message, { variant: "warning" });
      }
    });
  };

  return (
    <ArmControlContext.Provider value={{
      connected,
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
