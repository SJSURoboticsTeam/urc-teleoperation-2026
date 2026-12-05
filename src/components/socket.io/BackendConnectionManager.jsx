import { basesocket, robotsocket } from "./socket";
import { useState, useEffect } from "react";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { green, red, yellow } from "@mui/material/colors";

// Read shared connection state from the centralized context
import { useConnectionStatus } from "../../contexts/ConnectionContext";

import MapsHomeWorkIcon from "@mui/icons-material/MapsHomeWork";
import SettingsRemoteIcon from "@mui/icons-material/SettingsRemote";
import Box from "@mui/material/Box";
import PeripheralManager from "./PeripheralManager";
import ShutdownManager from "./ShutdownManager";
import SoftwareVersionDetails from "./SoftwareVersionDetails";

const versionStatuses = {
  matching: { label: "Connected versions match", color: "success.dark" },
  mismatch: { label: "Versions differ", color: "error.dark" },
  unknown: { label: "Compatibility unknown", color: "warning.dark" },
  checking: { label: "Checking…", color: "text.secondary" },
  disconnected: { label: "No backends connected", color: "text.secondary" },
};

const panelColumnSx = {
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  border: { md: "1px solid" },
  borderColor: { md: "grey.300" },
  borderRadius: { md: 2 },
  p: { md: 1.5 },
};

export default function NavConnectionStatus({ openPane, setOpenPane, openUp = false }) {
  // Use centralized status instead of registering separate socket listeners here
  const {
    robotConnected: isRobotConnected,
    baseConnected: isBaseConnected,
    versions,
  } = useConnectionStatus();
  const versionStatus = versionStatuses[versions.compatibility];

  // robot
  const [robotLatency, setRobotLatency] = useState(null); // integer of rough estimated latency based on roundtrip ping
  const [robotNumConnections, setRobotNumConnections] = useState(0); // integer with clients that polls from backend
  const [robotConnType, setRobotConnType] = useState("???"); // awaiting data ("checking"), websockets ("Yes"), polling ("No")
  // base
  const [baseLatency, setBaseLatency] = useState(null); // integer of rough estimated latency based on roundtrip ping
  const [baseNumConnections, setBaseNumConnections] = useState(0); // integer with clients that polls from backend
  const [baseConnType, setBaseConnType] = useState("???"); // awaiting data ("checking"), websockets ("Yes"), polling ("No")

  const LATENCY_DEGRADED_THRESHOLD = 300;
  const LATENCY_DANGER_THRESHOLD = 1000;

  // Determine communication health based on connection status and latency
  const getHealthState = ({ isRobotConnected, robotLatency }) => {
    if (!isRobotConnected) return "DANGER";

    // latency may be null when the UI first loads
    if (robotLatency !== null && robotLatency > LATENCY_DANGER_THRESHOLD)
      return "DANGER";
    if (robotLatency !== null && robotLatency > LATENCY_DEGRADED_THRESHOLD)
      return "DEGRADED";

    return "GOOD";
  };

  const healthConfig = {
    GOOD: {
      color: green[500],
      message: "System communication stable",
    },
    DEGRADED: {
      color: yellow[500],
      message: "High latency detected",
    },
    DANGER: {
      color: red[500],
      message: "Critical latency detected",
    },
  };

  // determine the state
  const healthLevel = getHealthState({ isRobotConnected, robotLatency });
  // get the UI config
  const health = healthConfig[healthLevel];

  // server connect, disconnect
  function connectBasePi() {
    basesocket.connect();
  }

  function disconnectBasePI() {
    basesocket.disconnect();
  }

  function connectRobotPi() {
    robotsocket.connect();
  }

  function disconnectRobotPI() {
    robotsocket.disconnect();
  }
  const [robotconnectedIcon, setrobotConnectedIcon] = useState("");

  //icons and if connected
  useEffect(() => {
    setrobotConnectedIcon(
      isRobotConnected ? (
        <SettingsRemoteIcon sx={{ color: green[500], fontSize: 35 }} />
      ) : (
        <SettingsRemoteIcon sx={{ color: red[500], fontSize: 35 }} />
      ),
    );
  }, [isRobotConnected]);

  const [baseconnectedIcon, setbaseConnectedIcon] = useState("");

  useEffect(() => {
    setbaseConnectedIcon(
      isBaseConnected ? (
        <MapsHomeWorkIcon sx={{ color: green[500], fontSize: 35 }} />
      ) : (
        <MapsHomeWorkIcon sx={{ color: red[500], fontSize: 35 }} />
      ),
    );
  }, [isBaseConnected]);

  // polling effects

  // Polls skip ticks while their socket is offline. Socket.IO buffers emits
  // made while disconnected and flushes them all on reconnect, so unguarded
  // polls would send a burst of stale pings when the link comes back.

  // ROBOT

  useEffect(() => {
    let interval;
    // send a ping to the server every 750ms and measure latency
    function checkLatency() {
      if (!robotsocket.connected) return;
      const start = Date.now();
      robotsocket.emit("pingCheck", () => {
        setRobotLatency(Date.now() - start);
      });
    }

    interval = setInterval(checkLatency, 750);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let interval;
    // send a ping to the server every 2s to get number of connected clients from backend
    function numClients() {
      if (!robotsocket.connected) return;
      robotsocket.emit("getConnections", (connections) => {
        setRobotNumConnections(connections);
      });
    }

    interval = setInterval(numClients, 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let interval;
    // see if client is connected optimally (websockets) or not
    function getConnType() {
      const robottransport = robotsocket?.io?.engine?.transport?.name;
      if (robottransport == "websocket") {
        setRobotConnType("Yes");
      } else {
        setRobotConnType("No");
      }
    }
    interval = setInterval(getConnType, 2000);
    return () => clearInterval(interval);
  }, []);

  // BASE

  useEffect(() => {
    let interval;
    // send a ping to the server every 750ms and measure latency
    function checkLatency() {
      if (!basesocket.connected) return;
      const start = Date.now();
      basesocket.emit("pingCheck", () => {
        setBaseLatency(Date.now() - start);
      });
    }
    interval = setInterval(checkLatency, 750);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let interval;
    // send a ping to the server every 2s to get number of connected clients from backend
    function numClients() {
      if (!basesocket.connected) return;
      basesocket.emit("getConnections", (connections) => {
        setBaseNumConnections(connections);
      });
    }

    interval = setInterval(numClients, 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let interval;
    // see if client is connected optimally (websockets) or not
    function getConnType() {
      const basetransport = basesocket?.io?.engine?.transport?.name;
      if (basetransport == "websocket") {
        setBaseConnType("Yes");
      } else {
        setBaseConnType("No");
      }
    }
    interval = setInterval(getConnType, 2000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div
      onMouseEnter={() => setOpenPane("Backend")}
      onMouseLeave={() => setOpenPane("None")}
      style={{
        alignSelf: "stretch",
        display: "flex",
        alignItems: "center",
        cursor: "pointer",
        textAlign: "center",
      }}
    >
      <span
        style={{
          whiteSpace: "pre-wrap",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          marginRight: 10,
        }}
      >
        SERVER{robotconnectedIcon}
        {baseconnectedIcon}
      </span>

      {openPane == "Backend" && (
        <Box
          sx={{
            position: "absolute",
            ...(openUp ? { bottom: "100%" } : { top: "100%" }),
            right: 8,
            background: "white",
            border: "1px solid gray",
            p: "10px",
            width: { xs: 300, md: 640 },
            maxWidth: "calc(100vw - 16px)",
            maxHeight: "80dvh",
            overflowY: "auto",
            borderRadius: "12px",
            display: "grid",
            gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" },
            alignItems: "stretch",
            gap: 2,
          }}
        >
          <Box sx={panelColumnSx}>
            {isBaseConnected || isRobotConnected ? (
              <>
                <div style={{ textAlign: "center", padding: "4px 0" }}>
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
                        backgroundColor: health.color,
                      }}
                    />
                    <Typography sx={{ color: "black", fontWeight: 600 }}>
                      HEALTH: {healthLevel}
                    </Typography>
                  </Box>

                  <Typography variant="caption" color="text.secondary">
                    {health.message}
                  </Typography>
                </div>
                <hr className="border-t border-gray-300 my-4" />
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1.5fr 1fr 1fr",
                    gap: 0.5,
                    backgroundColor: "#ebebeb",
                    p: 1,
                    borderRadius: 2,
                    mt: 1,
                  }}
                >
                  {/* Headers */}
                  <Typography sx={{ color: "black" }} fontWeight={600}>
                    Data Field
                  </Typography>
                  <Typography sx={{ color: "black" }} fontWeight={600}>
                    Robot PI
                  </Typography>
                  <Typography sx={{ color: "black" }} fontWeight={600}>
                    Base PI
                  </Typography>

                  {/* Latency Row */}
                  <Typography sx={{ color: "black" }}>Latency:</Typography>
                  <Typography sx={{ color: "black" }}>
                    {robotLatency} ms
                  </Typography>
                  <Typography sx={{ color: "black" }}>
                    {baseLatency} ms
                  </Typography>

                  {/* Clients Row */}
                  <Typography sx={{ color: "black" }}># of Clients:</Typography>
                  <Typography sx={{ color: "black" }}>
                    {robotNumConnections}
                  </Typography>
                  <Typography sx={{ color: "black" }}>
                    {baseNumConnections}
                  </Typography>
                  {/* Websockets Row */}
                  <Typography sx={{ color: "black" }}>Websockets</Typography>
                  <Typography sx={{ color: "black" }}>{robotConnType}</Typography>
                  <Typography sx={{ color: "black" }}>{baseConnType}</Typography>
                </Box>
                <hr className="border-t border-gray-300 my-4" />
              </>
            ) : null}
            <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 1, mb: 1 }}>
              <Typography sx={{ color: "black" }} fontWeight={600}>Versions</Typography>
              <Typography variant="body2" color={versionStatus.color} role="status">
                {versionStatus.label}
              </Typography>
            </Box>
            <SoftwareVersionDetails versions={versions} />
          </Box>
          <Box
            sx={{
              ...panelColumnSx,
              borderTop: "1px solid",
              borderColor: "grey.300",
              pt: { xs: 2, md: 1.5 },
            }}
          >
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: 2,
              }}
            >
              <Box>
                <Typography
                  sx={{ color: "black", mt: -1 }}
                  variant="h6"
                  fontWeight={600}
                >
                  ROBOT PI
                </Typography>
                <Button
                  color="success"
                  onClick={connectRobotPi}
                  variant="contained"
                  fullWidth
                >
                  CONNECT
                </Button>
                <Button
                  color="error"
                  onClick={disconnectRobotPI}
                  variant="contained"
                  fullWidth
                  sx={{ mt: 1 }}
                >
                  DISCONNECT
                </Button>
              </Box>
              <Box>
                <Typography
                  sx={{ color: "black", mt: -1 }}
                  variant="h6"
                  fontWeight={600}
                >
                  BASE PI
                </Typography>
                <Button
                  color="success"
                  onClick={connectBasePi}
                  variant="contained"
                  fullWidth
                >
                  CONNECT
                </Button>
                <Button
                  color="error"
                  onClick={disconnectBasePI}
                  variant="contained"
                  fullWidth
                  sx={{ mt: 1 }}
                >
                  DISCONNECT
                </Button>
              </Box>
            </Box>
            <hr className="border-t border-gray-300 my-4" />
            <PeripheralManager openPane={openPane} />
            <Box sx={{ mt: "auto" }}>
              <hr className="border-t border-gray-300 my-4" />
              <ShutdownManager />
            </Box>
          </Box>
        </Box>
      )}
    </div>
  );
}
