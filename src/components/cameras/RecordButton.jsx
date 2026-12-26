import { useEffect, useState } from "react";
import { Button, CircularProgress, Tooltip } from "@mui/material";
import FiberManualRecordIcon from "@mui/icons-material/FiberManualRecord";
import StopIcon from "@mui/icons-material/Stop";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { useSnackbar } from "notistack";
import { useRecording } from "../../contexts/RecordingContext";

function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

function ElapsedTime({ startedAt }) {
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    // Twice a second, so that timer drift never skips a displayed second.
    const interval = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(interval);
  }, []);

  return formatElapsed(now - startedAt);
}

// Starts and stops recording one camera. Recording happens on the Base Pi, so
// every client sees the same state. Give it key={camera} so that switching a
// tile to another camera doesn't carry over a pending request.
export default function RecordButton({ camera, cameraName }) {
  const { recordings, isReady, startRecording, stopRecording } = useRecording();
  const { enqueueSnackbar } = useSnackbar();
  // Covers the moment before the Base Pi reports the new status, so a double
  // click can't send a second request. Holds the label to show, or null.
  const [pending, setPending] = useState(null);

  const { status = "idle", startedAt, filename, error } = recordings[camera] ?? {};
  const isRecording = status === "recording";
  const isBusy = pending !== null || status === "starting" || status === "stopping";
  const hasFailed = isReady && !isBusy && !isRecording && Boolean(error);

  const handleClick = async () => {
    setPending(isRecording ? "STOPPING" : "STARTING");
    const result = await (isRecording
      ? stopRecording(camera, filename)
      : startRecording(camera));
    setPending(null);
    if (!result.ok) {
      enqueueSnackbar(`${cameraName}: ${result.error}`, { variant: "error" });
    }
  };

  let label = "REC";
  let icon = <FiberManualRecordIcon />;
  let tooltip = "Start recording";
  // Read by screen readers instead of the label, so it must name the state too.
  let ariaLabel = `Start recording ${cameraName}`;
  if (!isReady) {
    tooltip = "Can't record: Base Pi is not connected";
  } else if (isBusy) {
    label = pending ?? status.toUpperCase();
    icon = <CircularProgress size={12} color="inherit" />;
    tooltip = "";
    ariaLabel = `${label === "STOPPING" ? "Stopping" : "Starting"} recording ${cameraName}`;
  } else if (isRecording) {
    label = <ElapsedTime startedAt={startedAt} />;
    icon = <StopIcon />;
    tooltip = "Stop recording";
    ariaLabel = `Stop recording ${cameraName}`;
  } else if (hasFailed) {
    label = "REC FAILED";
    icon = <WarningAmberIcon />;
    tooltip = `${error}. Click to try again.`;
    ariaLabel = `Recording ${cameraName} failed, try again`;
  }

  return (
    <Tooltip title={tooltip}>
      {/* A disabled button has no hover events, so the tooltip needs a wrapper */}
      <span>
        <Button
          size="small"
          aria-label={ariaLabel}
          disabled={!isReady || isBusy}
          onClick={handleClick}
          startIcon={icon}
          sx={{
            height: 24,
            minWidth: 0,
            px: 1,
            py: 0,
            fontSize: "0.7rem",
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
            color: "white",
            bgcolor: isRecording
              ? "error.main"
              : hasFailed
                ? "warning.dark"
                : "rgba(0,0,0,0.65)",
            "&:hover": {
              bgcolor: isRecording
                ? "error.dark"
                : hasFailed
                  ? "warning.main"
                  : "rgba(0,0,0,0.85)",
            },
            "&.Mui-disabled": {
              color: "rgba(255,255,255,0.6)",
              bgcolor: "rgba(0,0,0,0.5)",
            },
            "& .MuiButton-startIcon": { ml: 0, mr: 0.5 },
            "& .MuiButton-startIcon > svg": { fontSize: 14 },
          }}
        >
          {label}
        </Button>
      </span>
    </Tooltip>
  );
}
