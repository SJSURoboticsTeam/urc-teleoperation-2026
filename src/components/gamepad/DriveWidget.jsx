import "react-resizable/css/styles.css";
import { useEffect, useState, useRef } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

// Use the socket for drive commands and shared context for connection status
import { robotsocket } from "../socket.io/socket";
import { useConnectionStatus } from "../../contexts/ConnectionContext";

import Button from "@mui/material/Button";
import { FrameRateConstant } from "./FrameRateConstant.js";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import Slider from "@mui/material/Slider";
import { Stack } from "@mui/system";
import Wheel from "../ui/Wheel";
import RocketLaunchIcon from "@mui/icons-material/RocketLaunch";
import HourglassBottomIcon from "@mui/icons-material/HourglassBottom";

import { useDriveCommands } from "../../contexts/DriveCommandContext.jsx";
import { useMastCommands } from "../../contexts/MastCommandContext.jsx";
import { useConnectedGamepads } from "../../contexts/GamepadContext.jsx";
import { useDriveFeedback } from "../../contexts/DriveFeedbackContext.jsx";

const HEADER_HEIGHT = 56;

const DIVERGENCE_MIN_COMMAND = 0.2;   // ignore noise around a standstill
const DIVERGENCE_RATIO = 0.5;         // actual below half of commanded is suspect

function formatValue(value) {
  // Actual is null until the rover reports; null.toFixed() would throw.
  return Number.isFinite(value) ? value.toFixed(1) : "--";
}

function isDiverged(commanded, actual) {
  if (!Number.isFinite(commanded) || !Number.isFinite(actual)) return false;
  if (Math.abs(commanded) < DIVERGENCE_MIN_COMMAND) return false;
  return Math.abs(actual) < Math.abs(commanded) * DIVERGENCE_RATIO;
}

// With a controller attached the axes are the live command and update every
// frame. Without one nothing drives them, so fall back to what the backend
// says it last accepted - otherwise the top row would read 0.0 while the
// rover is plainly moving (and the --offline simulator drives itself).
function localOr(axisValue, reportedValue) {
  return Number.isFinite(axisValue) && axisValue !== 0 ? axisValue : reportedValue;
}

// Module scope on purpose: defined inside the parent it remounts every render.
//
// Two numbers per box. The top one is local: the controller axis as the
// browser sees it this frame, so it tracks the stick with no round trip. The
// bottom one is the rover's measurement, which costs a full command -> CAN ->
// feedback -> socket trip and therefore always trails.
//
// They are labelled rather than both called "commanded" because the local
// value is the stick position, not proof that anything was transmitted.
function VelocityItem({ local, actual, label, dimmed }) {
  const diverged = isDiverged(local, actual);

  return (
    <Box
      sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}
    >
      <Box
        sx={{
          width: 86,
          height: 54,
          border: "2px solid",
          borderColor: diverged ? "error.main" : "black",
          backgroundColor: diverged ? "#fdecea" : "transparent",
          borderRadius: 2,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          opacity: dimmed ? 0.55 : 1,
        }}
      >
        <Typography sx={{ fontSize: "1.25rem", lineHeight: 1.0, fontWeight: 700 }}>
          {formatValue(local)}
        </Typography>
        <Typography
          color={diverged ? "error.dark" : "success.main"}
          sx={{ fontSize: "1rem", lineHeight: 1.0, fontWeight: 600 }}
        >
          {formatValue(actual)}
        </Typography>
      </Box>

      <Typography sx={{ fontSize: "0.9rem", marginTop: 0.25 }}>
        {label}
      </Typography>
    </Box>
  );
}


export default function DriveManualInput({
  controlsLocked = false,
  driveLocked = false,
}) {
  // Server connection status

  // Use centralized robot connection state to control drive features
  const { robotConnected: serverConnected } = useConnectionStatus();

  const [txon, settxon] = useState(false);

  // Drive
  const [connectedGamepads] = useConnectedGamepads();
  const driveConnectedOne = connectedGamepads.drive;

  const { measured, reportedCommand, velocitiesFresh } = useDriveFeedback();
  const [driveCommands, setDriveCommands] = useDriveCommands();
  const {
    sidewaysVelocity,
    forwardsVelocity,
    rotationalVelocity,
    moduleConflicts,
    driveSpeed,
  } = driveCommands;

  // Mast
  const {mastCommands, setMastCommands, panAnglesRef} = useMastCommands();
  const { px: panX, py: panY, wheels_x, panSpeed, setPanAngles } = mastCommands;

  // refs update whenever mast panning changes
  const panXRef = useRef(panX);
  const panYRef = useRef(panY);
  const wheelsXRef = useRef(wheels_x);

  useEffect(() => {
    panXRef.current = panX;
  }, [panX]);

  useEffect(() => {
    panYRef.current = panY;
  }, [panY]);

  useEffect(() => {
    wheelsXRef.current = wheels_x;
  }, [wheels_x]);

  const driveCommandsRef = useRef(driveCommands);

  useEffect(() => {
    driveCommandsRef.current = driveCommands;
  }, [driveCommands]);

  // Re-arm AUTO TX on every drive-lock change (autonomy or control handover),
  // so gaining or losing drive control never starts driving as a side effect.
  useEffect(() => {
    settxon(false);
  }, [driveLocked]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (
        driveLocked ||
        !serverConnected ||
        driveConnectedOne == null ||
        !txon
      ) {
        return;
      }

      robotsocket.emit("driveCommands", {
        xVel: driveCommandsRef.current.forwardsVelocity,
        yVel: driveCommandsRef.current.sidewaysVelocity,
        rotVel: driveCommandsRef.current.rotationalVelocity,
        moduleConflicts: Number(driveCommandsRef.current.moduleConflicts),
      });
    }, FrameRateConstant);

    return () => clearInterval(interval);
  }, [driveLocked, serverConnected, driveConnectedOne, txon]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (
        controlsLocked ||
        !serverConnected ||
        driveConnectedOne == null ||
        !txon
      ) {
        return;
      }

      robotsocket.emit("mastCommands", {
        xVel: panXRef.current,
        yVel: panYRef.current,
        wheels_x: wheelsXRef.current,
      });
    }, FrameRateConstant);

    return () => clearInterval(interval);
  }, [controlsLocked, serverConnected, driveConnectedOne, txon]);

  const handleHoming = () => {
    if (driveLocked || !serverConnected) return;

    robotsocket.emit("driveHoming");
  };

    const recenter = () => {
    if (controlsLocked || driveConnectedOne == null) return;

    panAnglesRef.current.px = 0;
    panAnglesRef.current.py = 0;
    panAnglesRef.current.wheelsx = 0;
    setPanAngles((prev) => ({
      ...prev,
      px : 0,
      py: 0,
      wheelsx: 0
    }))
  };

  const handleManualTx = () => {
    if (controlsLocked || !serverConnected) return;

    console.log("Manual TX");

    if (!driveLocked) {
      robotsocket.emit("driveCommands", {
        xVel: forwardsVelocity,
        yVel: sidewaysVelocity,
        rotVel: rotationalVelocity,
        moduleConflicts: Number(moduleConflicts),
      });
    }

    robotsocket.emit("mastCommands", {
      xVel: panX,
      yVel: panY,
      wheels_x: wheels_x,
    });
  };

  const handleDriveSpeedChange = (_, value) => {
    if (driveLocked) return;

    setDriveCommands((prev) => ({
      ...prev,
      driveSpeed: value,
    }));
  };

  const handlePanSpeedChange = (_, value) => {
    if (controlsLocked) return;

    setMastCommands((prev) => ({
      ...prev,
      panSpeed: value,
    }));
  };


  return (
    <Box sx={{ display: "flex", justifyContent: "center" }}>
      <Box
        sx={{
          display: "flex",
          gap: 2.5,
          opacity: controlsLocked ? 0.65 : 1,
        }}
      >
        <Box
          sx={{
            border: 1.5,
            borderRadius: "8px",
            display: "flex",
            flexDirection: "column",
            p: 1,
            borderColor: "gray",
          }}
        >
          <Box
            sx={{
              height: HEADER_HEIGHT,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 1,
            }}
          >
            <Stack
              spacing={2}
              direction="row"
              sx={{ alignItems: "center", mb: 1, opacity: driveLocked ? 0.65 : 1 }}
            >
              <HourglassBottomIcon sx={{ fontSize: 30 }} />
              <Slider
                step={0.25}
                marks
                value={driveSpeed}
                onChange={handleDriveSpeedChange}
                min={0.25}
                max={4}
                valueLabelDisplay="auto"
                valueLabelFormat={(value) => `Drive Speed: ${value}`}
                sx={{ width: 150 }}
                disabled={driveLocked}
              />
              <RocketLaunchIcon sx={{ fontSize: 30 }} />
            </Stack>
          </Box>

          <Box
            sx={{
              height: 100,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 1.25,
            }}
          >
            <VelocityItem
              local={localOr(forwardsVelocity, reportedCommand.xVel)}
              actual={velocitiesFresh ? measured.xVel : null}
              label="X Vel"
              dimmed={controlsLocked || driveLocked}
            />
            <VelocityItem
              local={localOr(sidewaysVelocity, reportedCommand.yVel)}
              actual={velocitiesFresh ? measured.yVel : null}
              label="Y Vel"
              dimmed={controlsLocked || driveLocked}
            />
            <VelocityItem
              local={localOr(rotationalVelocity, reportedCommand.rotVel)}
              actual={velocitiesFresh ? measured.rotVel : null}
              label="Rotational"
              dimmed={controlsLocked || driveLocked}
            />
          </Box>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <FormControlLabel
              control={
                <Switch
                  checked={txon}
                  onChange={(e) => settxon(e.target.checked)}
                  disabled={controlsLocked}
                />
              }
              label="AUTO TX"
              componentsProps={{
                typography: {
                  sx: { whiteSpace: "nowrap" },
                },
              }}
            />

            <Button
              variant="contained"
              onClick={handleManualTx}
              sx={{ whiteSpace: "nowrap" }}
              disabled={controlsLocked || !serverConnected}
            >
              MANUAL TX
            </Button>
          </Box>
        </Box>

        <Box
          sx={{
            border: 1.5,
            borderRadius: "8px",
            display: "flex",
            flexDirection: "column",
            p: 1,
            borderColor: "gray",
          }}
        >
          <Box
            sx={{
              height: HEADER_HEIGHT,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Stack
              spacing={2}
              direction="row"
              sx={{ alignItems: "center", mb: 1 }}
            >
              <HourglassBottomIcon sx={{ fontSize: 30 }} />
              <Slider
                step={10}
                marks
                value={panSpeed}
                onChange={handlePanSpeedChange}
                min={10}
                max={100}
                valueLabelDisplay="auto"
                valueLabelFormat={(value) => `Pan Speed: ${value}`}
                sx={{ width: 150 }}
                disabled={controlsLocked}
              />
              <RocketLaunchIcon sx={{ fontSize: 30 }} />
            </Stack>
          </Box>

          <Box
            sx={{
              height: 100,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              gap: 1.25,
            }}
          >
            <VelocityItem local={panX} actual={null} label="Mast W" dimmed={controlsLocked} />
            <VelocityItem local={panY} actual={null} label="Mast H" dimmed={controlsLocked} />
            <VelocityItem local={wheels_x} actual={null} label="Wheels" dimmed={controlsLocked} />
          </Box>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 1,
            }}
          >
            <Button
              variant="contained"
              onClick={handleHoming}
              sx={{ whiteSpace: "nowrap" }}
              disabled={driveLocked || !serverConnected}
            >
              Homing
            </Button>
            <Button
              variant="contained"
              onClick={recenter}
              sx={{ whiteSpace: "nowrap" }}
              disabled={controlsLocked || driveConnectedOne == null }
            >
              RECENTER
            </Button>
          </Box>
        </Box>

        <Box
          sx={{
            border: 1.5,
            borderRadius: "8px",
            display: "flex",
            flexDirection: "column",
            p: "clamp(4px, 0.5vw, 8px)",
            borderColor: "gray",
            opacity: driveLocked ? 0.55 : 1,
            pointerEvents: driveLocked ? "none" : "auto",
          }}
        >
          <Wheel />
        </Box>
      </Box>
    </Box>
  );
}
