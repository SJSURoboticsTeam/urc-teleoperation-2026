import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { flushSync } from "react-dom";
import "react-resizable/css/styles.css";
import { Typography, Box, Slider, Button } from "@mui/material";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";

import { FrameRateConstant } from "../components/gamepad/FrameRateConstant";

import { robotsocket } from "../components/socket.io/socket";

// Read shared robot connection status for arm controls.
import { useConnectionStatus } from "../contexts/ConnectionContext";

import { useArmCommands } from "../contexts/ArmCommandContext";
import { useConnectedGamepads } from "../contexts/GamepadContext";
import { useArmControl } from "../contexts/ArmControlContext";
import { usePeripherals } from "../contexts/PeripheralContext";

import {
  ARM_JOINT_KEYS,
  ARM_JOINT_CONFIG,
  ARM_JOINT_META,
  ARM_DEFAULTS,
  ARM_CHANGE_EPSILON,
} from "../constants/armConfig";

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function valuesDiffer(a, b, epsilon = 0.01) {
  return Math.abs((a ?? 0) - (b ?? 0)) > epsilon;
}

function validWristPosition(position) {
  return ["pitch", "roll"].every((joint) => {
    const value = position?.[joint];
    const { min, max } = ARM_JOINT_META[joint];
    return Number.isFinite(value) && value >= min && value <= max;
  });
}

// View for arm controls.
// Handles manual sliders, gamepad-driven display, feedback, TX status,
// and autonomy lockout.
export default function ArmView() {

  const { servercanState } = usePeripherals();
  const [armCommands, setArmCommands] = useArmCommands();
  const [connectedGamepads] = useConnectedGamepads();

  // Use centralized connection state to control arm commands.
  const { robotConnected: serverConnected } = useConnectionStatus();

  const {
    connected,
    synced,
    syncError,
    hasControl,
    controlledByOther,
    controlsLocked,
    canRequestControl,
    paused,
    offlineMode,
    pending,
    requestControl,
    releaseControl,
  } = useArmControl();

  let controlStatus = "Arm control available";
  if (!connected) controlStatus = "Rover disconnected";
  else if (!synced) controlStatus = syncError || "Syncing arm control…";
  else if (hasControl) controlStatus = "You have arm control";
  else if (controlledByOther) controlStatus = "Another station has arm control";
  else if (!canRequestControl) controlStatus = "Arm control unavailable during autonomy";

  const armConnectedOne = connectedGamepads.arm;
  const gamepadMode = armConnectedOne != null;

  const [txMode, setTxMode] = useState("manual");
  const txon = txMode !== "manual";
  const wristTimedOut = txMode === "timeout";
  const waitingForWrist = txMode === "waiting" || wristTimedOut;
  const [txPulse, setTxPulse] = useState(false);
  const [recentlyChanged, setRecentlyChanged] = useState({});
  const [armFeedback, setArmFeedback] = useState({
    track: null,
    shoulder: null,
    elbow: null,
    pitch: null,
    roll: null,
    clamp: null,
  });

  const initializedDefaults = useMemo(() => ARM_DEFAULTS, []);
  const safeArmCommands = armCommands ?? initializedDefaults;

  const armCommandsRef = useRef(safeArmCommands);
  const prevArmCommandsRef = useRef(safeArmCommands);
  const prevDisplayCommandsRef = useRef(safeArmCommands);
  const pulseTimeoutsRef = useRef({});
  const txPulseTimeoutRef = useRef(null);
  const emitCounterRef = useRef({
    full: 0,
    joint: 0,
    lastReset: Date.now(),
  });

  const controlModeLabel = gamepadMode ? "Gamepad Control" : "Slider Control";
  const sendModeLabel = controlsLocked ? "Locked" : txon ? "Auto" : "Manual";

  const visualCommands = {
    track: safeArmCommands.track ?? ARM_JOINT_META.track.initial,
    shoulder: safeArmCommands.shoulder ?? ARM_JOINT_META.shoulder.initial,
    elbow: safeArmCommands.elbow ?? ARM_JOINT_META.elbow.initial,
    pitch: safeArmCommands.pitch ?? ARM_JOINT_META.pitch.initial,
    roll: safeArmCommands.roll ?? ARM_JOINT_META.roll.initial,
    clamp: safeArmCommands.clamp ?? ARM_JOINT_META.clamp.initial,
  };
  const trackOffset =
    (visualCommands.track / ARM_JOINT_META.track.max) * 45 - 45;
  const shoulderRotation =
    visualCommands.shoulder - ARM_JOINT_META.shoulder.initial;
  const elbowRotation = visualCommands.elbow - ARM_JOINT_META.elbow.initial;
  const pitchRotation = visualCommands.pitch - ARM_JOINT_META.pitch.initial;
  const rollRotation =
    visualCommands.roll - ARM_JOINT_META.roll.initial - 90;
  const clampRotation =
    (visualCommands.clamp - ARM_JOINT_META.clamp.initial) * 0.25;

  useEffect(() => {
    armCommandsRef.current = safeArmCommands;
  }, [safeArmCommands]);

  // Initialize to config-based defaults if commands are missing or invalid.
  useEffect(() => {
    const hasMissing = ARM_JOINT_KEYS.some(
      (key) => typeof armCommands?.[key] !== "number",
    );

    if (hasMissing) {
      const nextCommands = ARM_JOINT_KEYS.reduce((acc, key) => {
        acc[key] =
          typeof armCommands?.[key] === "number"
            ? armCommands[key]
            : initializedDefaults[key];

        return acc;
      }, {});

      setArmCommands(nextCommands);
      prevArmCommandsRef.current = nextCommands;
      prevDisplayCommandsRef.current = nextCommands;
      armCommandsRef.current = nextCommands;
    }
  }, [armCommands, initializedDefaults, setArmCommands]);

  useEffect(() => {
    if (controlsLocked) {
      setTxMode("manual");
    }
  }, [controlsLocked]);

  useEffect(() => {
    if (controlsLocked || !serverConnected || !waitingForWrist) return;

    const sid = robotsocket.id;
    let latestRequest = 0;
    function requestWrist() {
      if (!robotsocket.connected || robotsocket.id !== sid) return;
      const request = ++latestRequest;
      robotsocket.timeout(3000).emit("armReadWrist", (error, position) => {
        if (error || request !== latestRequest || robotsocket.id !== sid) return;
        if (!validWristPosition(position)) {
          setTxMode(position === "TIMEOUT" ? "timeout" : "waiting");
          return;
        }

        const { pitch, roll } = position;
        prevArmCommandsRef.current = { ...prevArmCommandsRef.current, pitch, roll };
        flushSync(() => {
          setArmCommands((prev) => ({ ...prev, pitch, roll }));
          setTxMode("auto");
        });
      });
    }

    requestWrist();
    const retry = setInterval(requestWrist, 3000);
    return () => {
      latestRequest += 1;
      clearInterval(retry);
    };
  }, [controlsLocked, serverConnected, waitingForWrist, setArmCommands]);

  // Preserve current values when leaving gamepad mode instead of resetting defaults.
  useEffect(() => {
    if (armConnectedOne == null) {
      const currentCommands = armCommandsRef.current;

      const hasAllCommands = ARM_JOINT_KEYS.every(
        (key) => typeof currentCommands?.[key] === "number",
      );

      if (hasAllCommands) {
        const snapshot = { ...currentCommands };
        prevArmCommandsRef.current = snapshot;
        prevDisplayCommandsRef.current = snapshot;
      }
    }
  }, [armConnectedOne]);

  const pulseJoint = useCallback((key) => {
    if (pulseTimeoutsRef.current[key]) {
      clearTimeout(pulseTimeoutsRef.current[key]);
    }

    setRecentlyChanged((prev) => ({
      ...prev,
      [key]: true,
    }));

    pulseTimeoutsRef.current[key] = setTimeout(() => {
      setRecentlyChanged((prev) => ({
        ...prev,
        [key]: false,
      }));

      pulseTimeoutsRef.current[key] = null;
    }, 500);
  }, []);

  const pulseTx = useCallback(() => {
    if (txPulseTimeoutRef.current) {
      clearTimeout(txPulseTimeoutRef.current);
    }

    setTxPulse(true);

    txPulseTimeoutRef.current = setTimeout(() => {
      setTxPulse(false);
      txPulseTimeoutRef.current = null;
    }, 180);
  }, []);

  // AUTO TX:
  // Emit only joints whose values changed meaningfully since the last interval.
  useEffect(() => {
    if (controlsLocked || !serverConnected || !txon) return;

    const intervalId = setInterval(() => {
      if (!robotsocket.connected) return;

      const current = armCommandsRef.current;
      const previous = prevArmCommandsRef.current;
      let sentAny = false;
      let wristSent = false;

      ARM_JOINT_KEYS.forEach((joint) => {
        const epsilon = ARM_CHANGE_EPSILON[joint] ?? 0.1;

        if (valuesDiffer(current[joint], previous[joint], epsilon)) {
          if (joint === "pitch" || joint === "roll") {
            if (waitingForWrist || wristSent) return;
            robotsocket.emit("armJointCommand", {
              joint,
              pitch: current.pitch,
              roll: current.roll,
            });
            wristSent = true;
          } else {
            robotsocket.emit("armJointCommand", { joint, value: current[joint] });
          }

          emitCounterRef.current.joint += 1;
          pulseJoint(joint);
          sentAny = true;
        }
      });

      const now = Date.now();

      if (now - emitCounterRef.current.lastReset >= 1000) {
        emitCounterRef.current.full = 0;
        emitCounterRef.current.joint = 0;
        emitCounterRef.current.lastReset = now;
      }

      if (sentAny) {
        pulseTx();
      }

      prevArmCommandsRef.current = { ...current };
    }, FrameRateConstant);

    return () => clearInterval(intervalId);
  }, [controlsLocked, serverConnected, txon, waitingForWrist, pulseJoint, pulseTx]);

  // Listen for arm feedback from the robot.
  useEffect(() => {
    const handleArmFeedback = (data) => {
      const joint = data?.joint;
      const approx = data?.approx;

      if (!joint) return;

      setArmFeedback((prev) => ({
        ...prev,
        [joint]: approx,
      }));
    };

    robotsocket.on("armFeedback", handleArmFeedback);

    return () => {
      robotsocket.off("armFeedback", handleArmFeedback);
    };
  }, []);

  // Clear pulse timers on unmount.
  useEffect(() => {
    const pulseTimeouts = pulseTimeoutsRef.current;

    return () => {
      Object.values(pulseTimeouts).forEach((timeoutId) => {
        if (timeoutId) clearTimeout(timeoutId);
      });

      if (txPulseTimeoutRef.current) {
        clearTimeout(txPulseTimeoutRef.current);
      }
    };
  }, []);

  // Manual TX sends the full arm state in one payload.
  const handleManualUpdate = () => {
    if (controlsLocked || !serverConnected || !robotsocket.connected) return;

    robotsocket.emit("armCommands", safeArmCommands);

    emitCounterRef.current.full += 1;
    pulseTx();
  };

  // When sliders are used, update armCommands state.
  const handleSliderChange = (key, value) => {
    if (controlsLocked) return;

    setArmCommands((prev) => ({
      ...prev,
      [key]: Number(value),
    }));
  };

  // Highlight joints whose displayed values changed recently.
  useEffect(() => {
    ARM_JOINT_KEYS.forEach((key) => {
      if (
        valuesDiffer(
          safeArmCommands[key],
          prevDisplayCommandsRef.current[key],
          0.01,
        )
      ) {
        pulseJoint(key);
      }
    });

    prevDisplayCommandsRef.current = { ...safeArmCommands };
  }, [safeArmCommands, pulseJoint]);

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "flex-start",
        flexDirection: "row",
        justifyContent: "flex-start",
        overflowY: "auto",
        overflowX: "auto",
        width: "100%",
        height: "100%",
        minWidth: 0,
      }}
    >
      <Box
        sx={{
          mt: 2,
          flex: "1 1 0",
          width: "auto",
          maxWidth: 980,
          minWidth: 260,
          mx: 0,
          flexShrink: 1,
        }}
      >
        <Typography
          variant="h6"
          sx={{
            textAlign: "center",
            mb: 1,
            fontWeight: 500,
          }}
        >
          Arm · {controlModeLabel} · {sendModeLabel}
        </Typography>

        {!offlineMode && (
          <Box
            sx={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 2,
              mb: 2,
            }}
          >
            <Typography role="status" variant="body2">
              {controlStatus}
            </Typography>
            <Button
              variant="contained"
              color={hasControl ? "secondary" : "primary"}
              loading={pending === (hasControl ? "release" : "request")}
              disabled={Boolean(pending) || (hasControl ? !connected : !canRequestControl)}
              onClick={hasControl ? releaseControl : requestControl}
            >
              {hasControl ? "Release arm control" : "Take arm control"}
            </Button>
          </Box>
        )}

        {(servercanState.arm.state == "idle"&& !controlsLocked) && (
          <Typography
            sx={{
              textAlign: "center",
              fontWeight: 700,
            }}
            color="error"
          >
            You don't have CAN connected!
          </Typography>
        )}

        {paused && (
          <Typography
            sx={{
              textAlign: "center",
              mb: 2,
              fontWeight: 700,
            }}
            color="error"
          >
            Arm controls are disabled while autonomy or Soft Stop is active.
          </Typography>
        )}

        {waitingForWrist && (
          <Typography
            role="status"
            variant="body2"
            color={wristTimedOut ? "warning.main" : "inherit"}
            sx={{ textAlign: "center", mb: 2 }}
          >
            {wristTimedOut
              ? "Wrist feedback timed out. If it stays unavailable, reconnect the arm CAN adapter in Server → Peripheral Manager."
              : "Waiting for wrist feedback"}
          </Typography>
        )}

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(auto-fit, minmax(220px, 1fr))",
            },
            gap: 2,
            width: "100%",
            opacity: controlsLocked ? 0.55 : 1,
          }}
        >
          {ARM_JOINT_CONFIG.map(({ label, key, min, max }) => (
            <Box
              key={label}
              sx={{
                border: recentlyChanged[key] ? "2px solid" : "1px solid #ccc",
                borderColor: recentlyChanged[key] ? "primary.main" : "#ccc",
                backgroundColor: recentlyChanged[key]
                  ? gamepadMode
                    ? "rgba(25, 118, 210, 0.05)"
                    : "rgba(25, 118, 210, 0.08)"
                  : "background.paper",
                borderRadius: 2,
                p: 2,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                width: "100%",
                minWidth: 0,
                boxSizing: "border-box",
                overflow: "hidden",
                transition:
                  "background-color 0.25s ease, border-color 0.25s ease, box-shadow 0.25s ease, opacity 0.25s ease",
                boxShadow: recentlyChanged[key]
                  ? gamepadMode
                    ? "0 0 0 1px rgba(25, 118, 210, 0.10)"
                    : "0 0 0 2px rgba(25, 118, 210, 0.12)"
                  : "none",
              }}
            >
              <Typography
                gutterBottom
                sx={{
                  textAlign: "center",
                  wordBreak: "break-word",
                }}
              >
                {label}
              </Typography>

              {!gamepadMode ? (
                <Slider
                  value={safeArmCommands[key] ?? ARM_JOINT_META[key].initial}
                  onChange={(_, v) => handleSliderChange(key, v)}
                  min={min}
                  max={max}
                  step={1}
                  sx={{ width: "90%" }}
                  valueLabelDisplay="auto"
                  disabled={
                    controlsLocked ||
                    (waitingForWrist && (key === "pitch" || key === "roll"))
                  }
                />
              ) : (
                <Box sx={{ width: "100%", py: 1 }}>
                  <Slider
                    value={safeArmCommands[key] ?? ARM_JOINT_META[key].initial}
                    min={min}
                    max={max}
                    step={1}
                    disabled
                    sx={{ width: "90%" }}
                  />
                </Box>
              )}

              <Typography variant="body1" sx={{ fontWeight: 500 }}>
                Cmd:{" "}
                {round2(
                  safeArmCommands[key] ?? ARM_JOINT_META[key].initial,
                ).toFixed(1)}
              </Typography>

              <Typography variant="body2" color="text.secondary">
                Fb:{" "}
                {armFeedback[key] == null
                  ? "--"
                  : round2(armFeedback[key]).toFixed(1)}
              </Typography>
            </Box>
          ))}
        </Box>
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 2,
            flexWrap: "wrap",
            mt: 3,
          }}
        >
          <FormControlLabel
            control={
              <Switch
                checked={txon}
                onChange={(e) => setTxMode(e.target.checked ? "waiting" : "manual")}
                disabled={controlsLocked}
              />
            }
            label="AUTO TX"
          />

          {!txon && (
            <Button
              variant="contained"
              onClick={handleManualUpdate}
              disabled={controlsLocked || !serverConnected}
            >
              MANUAL TX
            </Button>
          )}

          <Box
            sx={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 1,
            }}
          >
            <Box
              sx={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                backgroundColor: txPulse ? "success.main" : "grey.400",
                transition: "background-color 0.15s ease",
              }}
            />
            <Typography variant="body2" color="text.secondary">
              TX Activity
            </Typography>
          </Box>
        </Box>
      </Box>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          gap: 2,
          width: 360,
          minWidth: 360,
          mt: 2,
        }}
      >
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            gap: 1,
            width: "100%",
          }}
        >
          <Box sx={{ display: "flex", flex: "0 0 320px", width: 320, flexDirection: "column", alignItems: "center" }}>
            <Typography variant="body2" sx={{ mb: 1 }}>
              ARM VISUAL
            </Typography>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 -145 300 380"
            role="img"
            aria-label="Arm pose visualization"
            style={{ width: "100%", maxWidth: 320, height: "auto" }}
          >
          <g transform="translate(-15 0) translate(150 100) scale(1.4) translate(-150 -100)">
          <g id="body">
            <rect x="110" y="50" width="24" height="70" fill="#80cdd6" />
          </g>
          <g transform={`translate(0 ${trackOffset})`}>
            <rect x="112" y="98" width="20" height="20" rx="3" fill="#4aa3ae" />
            <g transform={`rotate(${shoulderRotation} 122 108)`}>
              <g id="neck" strokeLinecap="round">
                <line x1="122" y1="108" x2="145" y2="58" stroke="#4aa3ae" strokeWidth="19.5" />
                <line x1="122" y1="108" x2="145" y2="58" stroke="#80cdd6" strokeWidth="18" />
              </g>
              <g transform={`rotate(${elbowRotation} 145 58)`}>
                <g id="head" strokeLinecap="round">
                  <line x1="145" y1="58" x2="177" y2="82" stroke="#4aa3ae" strokeWidth="19.5" />
                  <line x1="145" y1="58" x2="177" y2="82" stroke="#80cdd6" strokeWidth="18" />
                </g>
                <g transform={`rotate(${pitchRotation - 90} 177 82)`}>
                  <g
                    id="clamp1"
                    transform={`rotate(${clampRotation} 177 92)`}
                    strokeLinecap="round"
                  >
                    <line x1="177" y1="92" x2="187" y2="112" stroke="#4aa3ae" strokeWidth="11" />
                    <line x1="177" y1="92" x2="187" y2="112" stroke="#80cdd6" strokeWidth="10" />
                    <line x1="187" y1="112" x2="193" y2="107" stroke="#4aa3ae" strokeWidth="11" />
                    <line x1="187" y1="112" x2="193" y2="107" stroke="#80cdd6" strokeWidth="10" />
                  </g>
                  <g
                    id="clamp2"
                    transform={`rotate(${-clampRotation} 187 82)`}
                    strokeLinecap="round"
                  >
                    <line x1="187" y1="82" x2="207" y2="92" stroke="#4aa3ae" strokeWidth="11" />
                    <line x1="187" y1="82" x2="207" y2="92" stroke="#80cdd6" strokeWidth="10" />
                    <line x1="207" y1="92" x2="201" y2="100" stroke="#4aa3ae" strokeWidth="11" />
                    <line x1="207" y1="92" x2="201" y2="100" stroke="#80cdd6" strokeWidth="10" />
                  </g>
                </g>
              </g>
            </g>
          </g>
          </g>
          </svg>
          </Box>
          <Box sx={{ display: "flex", flex: "0 0 150px", width: 150, flexDirection: "column", alignItems: "center" }}>
            <Typography variant="body2" sx={{ mb: 0.5 }}>
              WRIST ROLL
            </Typography>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 300 200"
            role="img"
            aria-label={`Front view of clamp at ${round2(visualCommands.roll)} degrees wrist roll`}
            style={{ width: "100%", maxWidth: 150, height: "auto" }}
          >
          <circle cx="125" cy="100" r="58" fill="#80cdd6" stroke="#4aa3ae" strokeWidth="2" />
          <g transform={`rotate(${rollRotation} 125 100)`} strokeLinecap="round">
            <line x1="125" y1="50" x2="125" y2="80" stroke="#4aa3ae" strokeWidth="30" />
            <line x1="125" y1="50" x2="125" y2="80" stroke="#80cdd6" strokeWidth="26" />
            <line x1="125" y1="120" x2="125" y2="150" stroke="#4aa3ae" strokeWidth="30" />
            <line x1="125" y1="120" x2="125" y2="150" stroke="#80cdd6" strokeWidth="26" />
            <line x1="125" y1="100" x2="225" y2="100" stroke="#4aa3ae" strokeWidth="2" />
          </g>
          </svg>
        </Box>
      </Box>
    </Box>
    </Box>
  );
}
