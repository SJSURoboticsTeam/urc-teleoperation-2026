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
import ServoManager from "../components/ui/Servos";
import { useConnectionStatus } from "../contexts/ConnectionContext";

import Clock from "../components/clock/Clock";

export default function TopAppBar({showbottbar }) {
  const [openPane, setOpenPane] = useState("None");
  const { robotConnected: isRobotConnected } = useConnectionStatus();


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
          <ServoManager openPane={openPane} setOpenPane={setOpenPane} openUp/>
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
