// React imports
import { useState, useEffect } from "react";
// MUI components
import Box from "@mui/material/Box";
import CssBaseline from "@mui/material/CssBaseline";
// React router components
import { Outlet } from "react-router-dom";

// Local imports
import TopAppBar from "./TopAppBar";
import BottomAppBar from "./BottomAppBar";
import SplitView from "./SplitView";
// PANE IMPORTS, ROUTES HAS MOVED TO MAIN.JSX

// Context imports
import ArmControlProvider from "../providers/ArmControlProvider";
import ArmCommandProvider from "../providers/ArmCommandProvider";
import DriveCommandProvider from "../providers/DriveCommandProvider";
import DriveFeedbackProvider from "../providers/DriveFeedbackProvider";
import MastCommandProvider from "../providers/MastCommandProvider";
import GamepadProvider from "../providers/GamepadProvider";
import GPSProvider from "../providers/GPSProvider";
import RtkProvider from "../providers/RtkProvider";
import AutonomyModeProvider from "../providers/AutonomyModeProvider";
import SoftStopProvider from "../providers/SoftStopProvider";
import PeripheralProvider from "../providers/PeripheralProvider";
import {useSnackbar } from "notistack";
import SerialProvider from "../providers/SerialProvider";
import MetricsProvider from "../providers/MetricsProvider";
import VideoProvider from "../providers/VideoProvider";
import DriveControlProvider from "../providers/DriveControlProvider";
import ScienceProvider from "../providers/ScienceProvider";
import DemoPopup from "../components/ui/DemoPane";
import SoftStopBanner from "../components/ui/SoftStopBanner";
import CompetitionTimerProvider from "../providers/CompetitionTimerProvider";
import VersionWarning from "../components/socket.io/VersionWarning";
import { useConnectionStatus } from "../contexts/ConnectionContext";

function App() {
  const { versions } = useConnectionStatus();
  // Global autonomy state so every view can react to it
  // Start in TELEOP mode on initial load

  //snackbar
  const { enqueueSnackbar } = useSnackbar();

  const [showbottbar, setshowbottbar] = useState(true);

  const addSnackbarMessage = (message, variant) => () => {
    // variant could be success, error, warning, info, or default
    enqueueSnackbar({ message }, { variant });
  };

  // controls whether to render cams, content, or both
  const STORAGE_KEY = "missionControl.splitmode";
  const [selectedElements, setSelectedElements] = useState("both");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const value = typeof parsed === "string" ? parsed : "both";
        const next =
          value === "ui" || value === "both" || value === "cameras"
            ? value
            : "both";
        setSelectedElements(next);
      }
    } catch {
      // ignore storage errors
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(selectedElements));
    } catch {
      // ignore errors
    }
  }, [selectedElements, hydrated]);

  return (
    <Box
      sx={{
        display: "flex",
        flexGrow: 1,
        flexDirection: "column",
        height: "100vh",
        overflow: "hidden",
      }}
    >
      {/* snackbar */}
                <DemoPopup />

                <CompetitionTimerProvider>
                  <SerialProvider>
                    <PeripheralProvider>
                      <GPSProvider>
                        <RtkProvider>
                        <MetricsProvider>
                          <VideoProvider>
                            <AutonomyModeProvider>
                              <SoftStopProvider>
                                <ArmControlProvider>
                                  <ArmCommandProvider>
                                    <GamepadProvider>
                                      <DriveControlProvider>
                                        <ScienceProvider>
                                          <DriveCommandProvider>
                                            <DriveFeedbackProvider>
                                              <MastCommandProvider>
                                                <CssBaseline />

                                                <TopAppBar
                                                  selectedElements={selectedElements}
                                                  setSelectedElements={setSelectedElements}
                                                  addSnackbarMessage={addSnackbarMessage}
                                                  showbottbar={showbottbar}
                                                  setshowbottbar={setshowbottbar}
                                                />

                                                <BottomAppBar
                                                  selectedElements={selectedElements}
                                                  setSelectedElements={setSelectedElements}
                                                  addSnackbarMessage={addSnackbarMessage}
                                                  showbottbar={showbottbar}
                                                  setshowbottbar={setshowbottbar}
                                                />

                                                <Box
                                                  component="main"
                                                  sx={{
                                                    flexGrow: 1,
                                                    p: 2,
                                                    display: "flex",
                                                    flexDirection: "column",
                                                    overflow: "hidden",
                                                    minHeight: 0,
                                                    marginTop: "55px",
                                                    marginBottom: showbottbar
                                                      ? "50px"
                                                      : "0px",
                                                  }}
                                                >
                                                  <SoftStopBanner />
                                                  <SplitView
                                                    selectedElements={selectedElements}
                                                  >
                                                    <Outlet />
                                                  </SplitView>
                                                </Box>
                                              </MastCommandProvider>
                                            </DriveFeedbackProvider>
                                          </DriveCommandProvider>
                                        </ScienceProvider>
                                      </DriveControlProvider>
                                    </GamepadProvider>
                                  </ArmCommandProvider>
                                </ArmControlProvider>
                              </SoftStopProvider>
                            </AutonomyModeProvider>
                          </VideoProvider>
                        </MetricsProvider>
                        </RtkProvider>
                      </GPSProvider>
                    </PeripheralProvider>
                  </SerialProvider>
                </CompetitionTimerProvider>
      <VersionWarning versions={versions} />
    </Box>
  );
}

export default App;