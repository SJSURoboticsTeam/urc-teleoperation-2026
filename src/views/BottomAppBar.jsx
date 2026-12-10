import { useState } from "react";
import {
  AppBar,
  Toolbar,
  Box,
  Typography
} from "@mui/material";
import { orange } from "@mui/material/colors";
import AntennaRotation from "../components/antenna/antennarotation";
import Metrics from "../components/metrics/metricsPanel";
import StateMachine from "../components/statemachine/statemachine";
import BatteryDisplay from "../components/battery/batteryDisplay";
import CameraManager from "../components/cameras/CameraManager"
import GPSManager from "../components/gps/gpsManager";
import { useConnectionStatus } from "../contexts/ConnectionContext";

import Clock from "../components/clock/Clock";

export default function TopAppBar({showbottbar }) {
  const [openPane, setOpenPane] = useState("None");
  const { robotConnected: isRobotConnected } = useConnectionStatus();

  const VelocityItem = ({ value, value2, label, locked }) => (

      <Box
        sx={{
          minWidth: 84,
          width: "max-content",
          height: 40,
          border: "2px solid white",
          borderRadius: 2,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 0.5,
          px: 0.75,
          whiteSpace: "nowrap",
          opacity: locked ? 0.55 : 1,
        }}
      >
        <Typography variant="caption">{label}</Typography>
        <Box sx={{ display: "flex", gap: 0.75, whiteSpace: "nowrap" }}>
          <Typography variant="body1">{value}</Typography>
          {value2 !== undefined && (
            <Typography variant="body1">| {value2}</Typography>
          )}
        </Box>
      </Box>

  );

  return (
    showbottbar? (
      <AppBar
        sx={{
          bgcolor: import.meta.env.MODE === "prod" ? orange[700] : undefined,
          top: 'auto', bottom: 0
        }}
      >
        <Toolbar>
          <BatteryDisplay/>
                    <Clock
            openPane={openPane}
            setOpenPane={setOpenPane}
            openUp
          />
          <div style={{ flexGrow: 1 }} /> 
          {/* Keep the velocity group within the toolbar's existing height. */}
          <Box
            sx={{
              display: "flex",
              justifyContent: "center",
              gap: 2,
            }}
          >
            <VelocityItem value={0} value2={180} label="Mast " />
            <VelocityItem value={90} label="Wheels " />
            <VelocityItem value={90} label="Scout " />
          </Box>
          {/* fill the space between the buttons and the connection status */}
          <div style={{ flexGrow: 1 }} />
          <GPSManager openPane={openPane} setOpenPane={setOpenPane} openUp/>
          <CameraManager openPane={openPane} setOpenPane={setOpenPane} openUp/>
          <AntennaRotation openPane={openPane} setOpenPane={setOpenPane} openUp/> 
          <Metrics openPane={openPane} setOpenPane={setOpenPane} openUp />
          <StateMachine openPane={openPane} setOpenPane={setOpenPane} isRobotConnected={isRobotConnected} openUp />
        </Toolbar>
      </AppBar>
    ):null
  );
}
