import { MastCommandContext } from "../contexts/MastCommandContext";
import { useMemo, useState, useRef, useEffect, useCallback } from "react";
import { useConnectionStatus } from "../contexts/ConnectionContext.jsx";
import { useConnectedGamepads } from "../contexts/GamepadContext.jsx";
import { robotsocket } from "../components/socket.io/socket.jsx";
import { FrameRateConstant } from "../components/gamepad/FrameRateConstant.js";

// Import in App.jsx and wrap around components that need access to it
export default function MastCommandProvider({ children }) {
  const [mastCommands, setMastCommands] = useState({
    px: 0,
    py: 0,
    wheels_x: 0,
    panSpeed: 50,
    autotx: false,
  });

  const { robotConnected: serverConnected } = useConnectionStatus();
  const [connectedGamepads] = useConnectedGamepads();
  const driveConnectedOne = connectedGamepads.drive;

  const panAnglesRef = useRef({ px: 0, py: 0, wheels_x: 0 });

  const handleManualTx = useCallback(() => {
    if (!serverConnected) return;

    console.log("Manual TX");

    robotsocket.emit("mastCommands", {
      xVel: Math.round(panAnglesRef.current.px),
      yVel: Math.round(panAnglesRef.current.py),
      wheels_x: Math.round(panAnglesRef.current.wheels_x),
    });
  }, [serverConnected, panAnglesRef]);

    const recenter = useCallback(() => {

    panAnglesRef.current.px = 0;
    panAnglesRef.current.py = 0;
    panAnglesRef.current.wheels_x = 0;
    setMastCommands((prev) => ({
      ...prev,
      px: 0,
      py: 0,
      wheels_x: 0,
    }));
  }, [panAnglesRef]);

  useEffect(() => {
    // if the controller disconnects, disable auto tx for safety
    if (driveConnectedOne == null) {
      setMastCommands((prev) => ({
        ...prev,
        autotx: false,
      }));
    }
  }, [driveConnectedOne]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (
        !serverConnected ||
        driveConnectedOne == null ||
        !mastCommands.autotx
      ) {
        return;
      }

      robotsocket.emit("mastCommands", {
        xVel: Math.round(panAnglesRef.current.px),
        yVel: Math.round(panAnglesRef.current.py),
        wheels_x: Math.round(panAnglesRef.current.wheels_x),
      });
    }, FrameRateConstant);

    return () => clearInterval(interval);
  }, [mastCommands.autotx, serverConnected, driveConnectedOne]);
  // Keep the same value object until mastCommands changes, so a provider
  // re-render alone doesn't re-render every reader. The ref and setter never
  // change identity.
  const value = useMemo(
    () => ({ panAnglesRef, mastCommands, recenter, setMastCommands, handleManualTx }),
    [mastCommands, handleManualTx, recenter],
  );
  return (
    <MastCommandContext.Provider value={value}>
      {children}
    </MastCommandContext.Provider>
  );
}
