import { useEffect } from "react";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import { usePeripherals } from "../../contexts/PeripheralContext";
import { useSerial } from "../../contexts/SerialContext";
import PeripheralDropdown from "./PeripheralDropdown";
import { green } from "@mui/material/colors";

// Read shared connection state from the centralized context
import { useConnectionStatus } from "../../contexts/ConnectionContext";

export default function PeripheralManager({ openPane }) {
  const {
    servercanState,
    basecanState,
    requestCanInfo,
    setservercanState,
    setbasecanState,
    disconnectAllPeripherals,
  } = usePeripherals();
  const { refresh } = useSerial();

  const MappedValues = ["drive", "arm", "science"];

  const { robotConnected: isRobotConnected, baseConnected: isBaseConnected } =
    useConnectionStatus();

  useEffect(() => {
    if (openPane == "Backend") {
      requestCanInfo(); // autoload can serialState
      refresh(); // update serial
    } else {
      setservercanState((prev) => ({
        ...prev,
        // lock so next time so reload has to happen first (and unlock)
        loading: true,
      }));
      setbasecanState((prev) => ({
        ...prev,
        // lock so next time so reload has to happen first (and unlock)
        loading: true,
      }));
    }
  }, [openPane, requestCanInfo, refresh, setbasecanState, setservercanState]);

  return (
    <div>
      <Typography sx={{ color: "black", mt: -1 }} variant="h6">
        PERIPHERAL MANAGER
      </Typography>
      <Box sx={{ display: "flex", flexDirection: "row", gap: 1, mb: 2 }}>
        <Button
          variant="contained"
          loading={
            (isRobotConnected && servercanState.loading) ||
            (isBaseConnected && basecanState.loading)
          }
          onClick={requestCanInfo}
          sx={{ width: 140 }}
          disabled={!isRobotConnected && !isBaseConnected}
        >
          REFRESH
        </Button>
        <Button
          disabled={
            !(
              (isRobotConnected &&
                ["drive", "arm", "science"].some(
                  (id) => servercanState[id].state !== "idle",
                )) ||
              (isBaseConnected &&
                ["antenna"].some((id) => basecanState[id].state !== "idle"))
            )
          }
          color="error"
          variant="contained"
          loading={
            (isRobotConnected && servercanState.loading) ||
            (isBaseConnected && basecanState.loading)
          }
          onClick={disconnectAllPeripherals}
          sx={{ width: 140 }}
        >
          STOP ALL
        </Button>
      </Box>
      {isRobotConnected ? (
        <div>
          {/* DRIVE, ARM, SCIENCE CONNECTION */}
          {MappedValues.map((id) => (
            <PeripheralDropdown key={id} id={id} isRover />
          ))}
        </div>
      ) : (
        <Typography sx={{ color: "black" }}>Robot is offline.</Typography>
      )}
      {isBaseConnected ? (
        <div>
          {/* ANTENNA CAN CONNECTION */}
          <PeripheralDropdown id="antenna" />
        </div>
      ) : (
        <Typography sx={{ color: "black" }}>Base is offline.</Typography>
      )}
      {isRobotConnected ? (
      <div>
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 1,
          marginTop: 1.5,
        }}
      >
        <Box
          sx={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            backgroundColor: green[500],
          }}
        />
        <Typography sx={{ color: "black", fontWeight: 600 }}>
          E-STOP REMOTE: ONLINE
        </Typography>
      </Box>
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 1,
          marginTop: 0.5,
        }}
      >
        <Box
          sx={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            backgroundColor: green[500],
          }}
        />
        <Typography sx={{ color: "black", fontWeight: 600 }}>
          BACKEND LINK: ONLINE
        </Typography>
      </Box>
      </div>
      ): null}
    </div>
  );
}
