import {
  Typography,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  Switch,
  Stack,
  Slider,
} from "@mui/material";
import { useMastCommands } from "../../contexts/MastCommandContext.jsx";
import { useState, useEffect, useRef } from "react";
import { robotsocket } from "../socket.io/socket";
import { useConnectionStatus } from "../../contexts/ConnectionContext";
import { useConnectedGamepads } from "../../contexts/GamepadContext.jsx";
import { FrameRateConstant } from "../gamepad/FrameRateConstant.js";
import RocketLaunchIcon from "@mui/icons-material/RocketLaunch";
import HourglassBottomIcon from "@mui/icons-material/HourglassBottom";

const HEADER_HEIGHT = 56;

export default function ServoManager({
  openPane,
  setOpenPane,
  openUp = false,
  controlsLocked = false,
}) {
  // until we get a 4th servo with firmware wheels_x will be mapped to scout,
  // while wheels and mast will share the horizontal axis
  const { mastCommands, setMastCommands, panAnglesRef } = useMastCommands();
  const { px: panX, py: panY, wheels_x, panSpeed, setPanAngles } = mastCommands;

  // refs update whenever mast panning changes
  const panXRef = useRef(panX);
  const panYRef = useRef(panY);
  const wheelsXRef = useRef(wheels_x);

const isZero = () => {
  return panX === 0 && panY === 0 && wheels_x === 0;
};

  useEffect(() => {
    panXRef.current = panX;
  }, [panX]);

  useEffect(() => {
    panYRef.current = panY;
  }, [panY]);

  useEffect(() => {
    wheelsXRef.current = wheels_x;
  }, [wheels_x]);

  const recenter = () => {
    if (controlsLocked || driveConnectedOne == null) return;

    panAnglesRef.current.px = 0;
    panAnglesRef.current.py = 0;
    panAnglesRef.current.wheelsx = 0;
    setPanAngles((prev) => ({
      ...prev,
      px: 0,
      py: 0,
      wheelsx: 0,
    }));
  };

  const [txon, settxon] = useState(false);
  const { robotConnected: serverConnected } = useConnectionStatus();
  const [connectedGamepads] = useConnectedGamepads();
  const driveConnectedOne = connectedGamepads.drive;

  const handleManualTx = () => {
    if (controlsLocked || !serverConnected) return;

    console.log("Manual TX");

    robotsocket.emit("mastCommands", {
      xVel: panX,
      yVel: panY,
      wheels_x: wheels_x,
    });
  };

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

  const handlePanSpeedChange = (_, value) => {
    setMastCommands((prev) => ({
      ...prev,
      panSpeed: value,
    }));
  };

  const VelocityItem = ({ value, value2, label, locked }) => (
    <Box
      sx={{
        // em units so the box grows and shrinks with its text
        fontSize: "1rem",
        minWidth: "5.25em",
        width: "max-content",
        height: "2.5em",
        border: "0.125em solid white",
        borderRadius: "0.5em",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.5em",
        px: "0.75em",
        whiteSpace: "nowrap",
        opacity: locked ? 0.55 : 1,
      }}
    >
      <Typography variant="caption">{label}</Typography>
      {/* reserve room for 3-digit values (tabular-nums keeps digits a fixed width) */}
      {/* flex: 1 fills the space right of the label. Two values use equal columns on
            each side of the pipe so each number centers in its own half */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: value2 !== undefined ? "1fr auto 1fr" : "1fr",
          alignItems: "center",
          justifyItems: "center",
          whiteSpace: "nowrap",
          fontVariantNumeric: "tabular-nums",
          flex: 1,
          minWidth: value2 !== undefined ? "9ch" : "3ch",
        }}
      >
        <Typography variant="body1">{value}</Typography>
        {value2 !== undefined && (
          <>
            <Typography variant="body1">|</Typography>
            <Typography variant="body1">{value2}</Typography>
          </>
        )}
      </Box>
    </Box>
  );

  return (
    <div
      onMouseEnter={() => setOpenPane("ServoManager")}
      onMouseLeave={() => setOpenPane("None")}
      // needed to detect hover and placement of popup
      style={{ position: "relative", cursor: "pointer", textAlign: "center" }}
    >
      <span
        style={{
          whiteSpace: "pre-wrap",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          marginRight: 20,
        }}
      >
        <Box
          sx={{
            display: "flex",
            justifyContent: "center",
            gap: 2,
          }}
        >
          <VelocityItem value={panX} value2={panY} label="Mast" />
          <VelocityItem value={panX} label="Wheels" />
          <VelocityItem value={wheels_x} label="Scout" />
        </Box>
      </span>

      {openPane == "ServoManager" && (
        <div
          style={{
            position: "absolute",
            // open above the anchor when the bar is at the bottom of the screen
            ...(openUp ? { bottom: "100%" } : { top: "100%" }),
            left: "50%",
            transform: "translateX(-50%)",
            background: "white",
            border: "1px solid gray",
            padding: "10px",
            minWidth: "450px",
            borderRadius: "12px",
          }}
        >
          <Typography sx={{ color: "black" }} variant="h6">
            SERVO MANAGER
          </Typography>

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
              <HourglassBottomIcon sx={{ fontSize: 30, color: "black" }} />
              <Slider
                step={10}
                marks
                value={panSpeed}
                onChange={handlePanSpeedChange}
                min={10}
                max={100}
                valueLabelDisplay="auto"
                valueLabelFormat={(value) => `Pan Speed: ${value}`}
                sx={{ width: 200 }}
                disabled={controlsLocked}
              />
              <RocketLaunchIcon sx={{ fontSize: 30, color: "black" }} />
            </Stack>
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
                />
              }
              label="AUTO TX"
              componentsProps={{
                typography: {
                  sx: { whiteSpace: "nowrap", color: "black" },
                },
              }}
            />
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
                onClick={handleManualTx}
                sx={{ whiteSpace: "nowrap" }}
                disabled={controlsLocked || !serverConnected}
              >
                MANUAL TX
              </Button>
              <Button
                variant="contained"
                onClick={recenter}
                sx={{ whiteSpace: "nowrap" }}
                disabled={controlsLocked || isZero()}
              >
                RECENTER
              </Button>
            </Box>
          </Box>
        </div>
      )}
    </div>
  );
}
