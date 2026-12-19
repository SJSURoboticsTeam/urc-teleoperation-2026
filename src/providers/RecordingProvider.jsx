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

function sendRequest(eventName, ...args) {
  if (!basesocket.connected) {
    return Promise.resolve({ ok: false, error: "Base Pi is not connected" });
  }
  return new Promise((resolve) => {
    // The error is set on a timeout, or at once if the connection drops.
    basesocket
      .timeout(REQUEST_TIMEOUT_MS)
      .emit(eventName, ...args, (error, response) => {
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
    const requestState = () => basesocket.emit("getRecordings", handleUpdate);

    basesocket.on("recordingsUpdated", handleUpdate);
    basesocket.on("disconnect", handleDisconnect);
    // The Base Pi also sends its state on connect, but an update sent while
    // we are still connecting could be missed, so ask again once connected.
    basesocket.on("connect", requestState);
    if (basesocket.connected) requestState();

    return () => {
      basesocket.off("recordingsUpdated", handleUpdate);
      basesocket.off("disconnect", handleDisconnect);
      basesocket.off("connect", requestState);
    };
  }, []);

  const startRecording = useCallback(
    (camera) => sendRequest("startRecording", camera),
    [],
  );
  // The filename says which recording to stop, in case someone else has just
  // stopped it and started a new one on the same camera.
  const stopRecording = useCallback(
    (camera, filename) => sendRequest("stopRecording", camera, filename),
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
