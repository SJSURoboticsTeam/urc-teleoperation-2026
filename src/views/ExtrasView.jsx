import "react-resizable/css/styles.css";

import MetricsGraph from "../components/metrics/metricsGraph";
import { Outlet, Link } from "react-router-dom";
import Button from "@mui/material/Button";
import RecordingsList from "../components/cameras/RecordingsList";

const SPEED_TEST_URL = "http://192.168.5.49:3000";
const FILES_URL = "http://192.168.5.49:80";

// Extras view for large map, metrics graphs, recordings/files, and speed test.
export default function ExtrasView() {
  // WE DO ROUTE SWITCHING IN MAIN.JSX NOW

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex flex-row items-center justify-center">

        <Button
          style={{ marginRight: 5, marginLeft: 5 }}
          component={Link}
          to="serial"
          variant="contained"
        >
          Serial Console
        </Button>

        <Button
          style={{ marginRight: 5, marginLeft: 5 }}
                    component={Link}
          to="files"
          variant="contained"
        >
          Files
        </Button>

        <Button
          style={{ marginRight: 5, marginLeft: 5 }}
          component={Link}
          to="recordings"
          variant="contained"
        >
          Recordings
        </Button>

        <Button
          style={{ marginRight: 5, marginLeft: 5 }}
          component={Link}
          to="speedtest"
          variant="contained"
        >
          SpeedTest
        </Button>


      </div>

      <div className="flex-1 flex flex-col min-h-0">
        <Outlet />
      </div>
    </div>
  );
}

export function SpeedTestView() {
  return (
    <iframe
      style={{
        flex: 1,
        minHeight: 0,
        width: "100%",
        border: "none",
      }}
      src={SPEED_TEST_URL}
      title="Speed Test"
      allow="fullscreen; autoplay"
    />
  );
}

export function Files() {
  return (
    <iframe
      style={{
        flex: 1,
        minHeight: 0,
        width: "100%",
        border: "none",
      }}
      src={FILES_URL}
      title="Files"
      allow="fullscreen; autoplay"
    />
  );
}

export function Recordings() {
  return <RecordingsList />;
}

export function Graphs() {
  return <MetricsGraph />;
}
