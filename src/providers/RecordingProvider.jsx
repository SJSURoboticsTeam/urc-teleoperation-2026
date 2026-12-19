import { useCallback, useEffect, useMemo, useState } from "react";
import { basesocket } from "../components/socket.io/socket";
import { RecordingContext } from "../contexts/RecordingContext";

// The Base Pi replies once video is being saved or the file is finished. A
// camera that isn't responding can take about 10 seconds to fail.
const REQUEST_TIMEOUT_MS = 20000;

// The Base Pi's clock can be wrong when it has no internet, so just work out
// startedAt on this browser's clock from how long the recording has run.
function toLocalClock(state) {
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(state).map(([camera, { elapsedMs, ...recording }]) => [
      camera,
      { ...recording, startedAt: elapsedMs === null ? null : now - elapsedMs },
    ]),
  );
}

function sendRequest(eventName, camera) {
  if (!basesocket.connected) {
    return Promise.resolve({ ok: false, error: "Base Pi is not connected" });
  }
  return new Promise((resolve) => {
    // The error is set on a timeout, or at once if the connection drops.
    basesocket
      .timeout(REQUEST_TIMEOUT_MS)
      .emit(eventName, camera, (error, response) => {
        resolve(error ? { ok: false, error: "Base Pi did not respond" } : response);
      });
  });
}

export default function RecordingProvider({ children }) {
  // null means unknown: not connected, or no state received yet
  const [recordings, setRecordings] = useState(null);

  useEffect(() => {
    const handleUpdate = (state) => setRecordings(toLocalClock(state));
    const handleDisconnect = () => setRecordings(null);

    basesocket.on("recordingsUpdated", handleUpdate);
    basesocket.on("disconnect", handleDisconnect);

    // The Base Pi sends its state on every connect and reconnect. Only ask for
    // it if that happened before this provider was listening.
    if (basesocket.connected) {
      basesocket.emit("getRecordings", handleUpdate);
    }

    return () => {
      basesocket.off("recordingsUpdated", handleUpdate);
      basesocket.off("disconnect", handleDisconnect);
    };
  }, []);

  const startRecording = useCallback(
    (camera) => sendRequest("startRecording", camera),
    [],
  );
  const stopRecording = useCallback(
    (camera) => sendRequest("stopRecording", camera),
    [],
  );

  const contextValue = useMemo(
    () => ({
      recordings: recordings ?? {},
      isReady: recordings !== null,
      startRecording,
      stopRecording,
    }),
    [recordings, startRecording, stopRecording],
  );

  return (
    <RecordingContext.Provider value={contextValue}>
      {children}
    </RecordingContext.Provider>
  );
}
