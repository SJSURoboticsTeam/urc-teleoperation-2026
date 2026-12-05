import {
  Alert,
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import TimerOutlined from "@mui/icons-material/TimerOutlined";
import { useState } from "react";
import { useCompetitionTimer } from "../../contexts/CompetitionTimerContext";
import { useConnectionStatus } from "../../contexts/ConnectionContext";

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(
    remainingSeconds,
  ).padStart(2, "0")}`;
}

export default function Clock({ openPane, setOpenPane, openUp = false }) {
  const [actionError, setActionError] = useState("");
  const { baseConnected } = useConnectionStatus();
  const isDemoMode = import.meta.env.MODE === "demo";
  const backendAvailable = baseConnected || isDemoMode;

  const {
    timerState,
    remainingSeconds,
    elapsedSeconds,
    isLoading,
    setPreset,
    setMode,
    startTimer,
    pauseTimer,
    resetTimer,
  } = useCompetitionTimer();

  const runTimerAction = async (action) => {
    setActionError("");

    try {
      const result = await action();

      if (!result || result.ok !== true) {
        setActionError(result?.error || "Timer command failed.");
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Timer command failed.",
      );
    }
  };

  const isStopwatch = timerState.mode === "stopwatch";
  const displayedSeconds = isStopwatch
    ? elapsedSeconds
    : remainingSeconds;

  const timerSelection = isStopwatch
  ? "stopwatch"
  : String(timerState.presetMinutes);

  const handleTimerSelectionChange = (event) => {
    const value = event.target.value;

    if (value === "stopwatch") {
      runTimerAction(() => setMode("stopwatch"));
      return;
    }

    runTimerAction(() => setPreset(Number(value)));
  };

  const progress =
    !isStopwatch && timerState.durationSeconds > 0
      ? (remainingSeconds / timerState.durationSeconds) * 100
      : 0;

  const isRunning = timerState.status === "running";
  const isFinished = timerState.status === "finished";

  const timerIconColor = isRunning
      ? isStopwatch? "secondary.main" : "warning.main"
      : isFinished
        ? "error.main"
        : "info.main";

  const remainingMinutes = Math.floor(remainingSeconds / 60);

  const isClockOpen = openPane === "Clock";

  const handleClockKeyDown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpenPane("Clock");
    }
  };

  const TIMER_PRESETS = [1, 3, 5, 10, 15, 20, 30, 45, 60];

  return (
    <Box
      onMouseEnter={() => setOpenPane("Clock")}
      onMouseLeave={() => setOpenPane("None")}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpenPane("None");
        }
      }}
      sx={{
        position: "relative",
        cursor: "pointer",
        textAlign: "center",
        mr: 2,
      }}
    >
      <ButtonBase
        component="button"
        type="button"
        aria-label="Open competition timer manager"
        aria-expanded={isClockOpen}
        aria-controls="competition-timer-manager"
        onClick={() => setOpenPane("Clock")}
        onKeyDown={handleClockKeyDown}
        sx={{
          borderRadius: 1,
          "&:focus-visible": {
            outline: "2px solid currentColor",
            outlineOffset: 2,
          },
        }}
      >
        <Stack
          direction="row"
          spacing={0.75}
          alignItems="center"
        >
          <Box
            sx={{
              width: 35,
              height: 35,
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: timerIconColor,
              color: "common.white",
              boxShadow: isRunning ? 2 : 0,
              position: "relative",
            }}
          >
            {!isStopwatch && (
              <>
                <CircularProgress
                  variant="determinate"
                  value={100}
                  size={35}
                  thickness={5}
                  sx={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    color: "rgba(255, 255, 255, 0.3)",
                  }}
                />
                <CircularProgress
                  variant="determinate"
                  value={progress}
                  size={35}
                  thickness={5}
                  sx={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    color: "common.white",
                  }}
                />
              </>
            )}
            <TimerOutlined sx={{ fontSize: isStopwatch ? 26 : 22 }} />
          </Box>

          <Typography
            component="span"
            sx={{
              whiteSpace: "nowrap",
              fontSize: 12,
              fontWeight: 700,
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {isStopwatch
              ? `stopwatch ${formatTime(elapsedSeconds)}`
              : `${remainingMinutes}m remaining`}
          </Typography>
        </Stack>
      </ButtonBase>

      {openPane === "Clock" && (
        <Box
          id="competition-timer-manager"
          role="dialog"
          aria-label="Competition timer manager"
          sx={{
            position: "absolute",
            ...(openUp ? { bottom: "100%" } : { top: "100%" }),
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10,
            width: 280,
            p: 2,
            backgroundColor: "white",
            border: "1px solid",
            borderColor: "grey.400",
            borderRadius: 2,
            boxShadow: 3,
          }}
        >
          <Stack spacing={1.5}>
            <Typography variant="h6" sx={{ color: "black" }}>
              CLOCK MANAGER
            </Typography>

            <Typography
              variant="h4"
              sx={{ color: "black", textAlign: "center" }}
            >
              {formatTime(displayedSeconds)}
            </Typography>

            <Typography
              variant="body2"
              sx={{ color: "text.secondary", textAlign: "center" }}
            >
              Status: {timerState.status}
            </Typography>

            {!isStopwatch && (
              <LinearProgress
                variant="determinate"
                value={progress}
                sx={{ height: 8, borderRadius: 4 }}
              />
            )}

            {!backendAvailable && (
              <Alert severity="warning" sx={{ fontSize: "0.8rem" }}>
                Base-pi backend is disconnected. Timer controls are disabled.
              </Alert>
            )}

            {actionError && (
              <Alert severity="error" role="alert" sx={{ fontSize: "0.8rem" }}>
                {actionError}
              </Alert>
            )}

            <Select
              size="small"
              value={timerSelection}
              inputProps={{ "aria-label": "Timer selection" }}
              disabled={
                isLoading ||
                isRunning ||
                !backendAvailable
              }
              onChange={handleTimerSelectionChange}
            >
              {TIMER_PRESETS.map((minutes) => (
                <MenuItem key={minutes} value={String(minutes)}>
                  {minutes} minutes
                </MenuItem>
              ))}

              <MenuItem value="stopwatch">
                Stopwatch
              </MenuItem>
            </Select>

            <Stack direction="row" spacing={1}>
              <Button
                fullWidth
                variant="contained"
                disabled={
                  isLoading ||
                  isRunning ||
                  isFinished ||
                  !backendAvailable
                }
                onClick={() => runTimerAction(startTimer)}
              >
                START
              </Button>

              <Button
                fullWidth
                variant="outlined"
                disabled={isLoading || !isRunning || !backendAvailable}
                onClick={() => runTimerAction(pauseTimer)}
              >
                PAUSE
              </Button>

              <Button
                fullWidth
                variant="outlined"
                color="error"
                disabled={isLoading || !backendAvailable}
                onClick={() => runTimerAction(resetTimer)}
              >
                RESET
              </Button>
            </Stack>
          </Stack>
        </Box>
      )}
    </Box>
  );
}