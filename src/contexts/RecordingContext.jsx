import { createContext, useContext } from "react";

export const RecordingContext = createContext({
  // camera name -> { status, startedAt, filename, error }
  // status is "idle", "starting", "recording", or "stopping"
  recordings: {},
  // false until the Base Pi has sent its recording state
  isReady: false,
  // Both resolve to { ok: true } or { ok: false, error }
  startRecording: () => {},
  stopRecording: () => {},
});

export function useRecording() {
  return useContext(RecordingContext);
}
