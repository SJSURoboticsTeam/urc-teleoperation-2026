import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputLabel from "@mui/material/InputLabel";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";

import { useGPS } from "../../contexts/GPSContext";
import { useRtk } from "../../contexts/RtkContext";

const SURVEY_MINUTES = [1, 2, 5, 10];
const ACCURACY_LIMITS_M = [2, 3, 5];

const MENU_OPENS_UP = {
  anchorOrigin: { vertical: "top", horizontal: "center" },
  transformOrigin: { vertical: "bottom", horizontal: "center" },
};

const STATE_CHIPS = {
  off: { label: "OFF", color: "default" },
  configuring: { label: "CONFIGURING", color: "info" },
  surveying: { label: "SURVEYING", color: "warning" },
  active: { label: "ACTIVE", color: "success" },
  error: { label: "ERROR", color: "error" },
};

// GGA field 6
const FIX_LABELS = {
  0: { label: "NO FIX", color: "error" },
  1: { label: "3D", color: "default" },
  2: { label: "DGPS", color: "info" },
  4: { label: "RTK FIXED", color: "success" },
  5: { label: "RTK FLOAT", color: "warning" },
};

const formatDuration = (seconds) =>
  seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;

const formatElapsed = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const formatMetres =(metres, digits) => (metres == null ? "-" : `${metres.toFixed(digits)} m`);

function deliveryText(status) {
  const { rover, state } = status;
  const dropped = rover.dropped > 0 ? ` (${rover.dropped} dropped)` : "";
  if (!rover.linked) return { text: `Rover link down${dropped}`, color: "error.main" };
  if (state !== "active") return { text: "Holding until survey is valid", color: "text.secondary" };
  if (!rover.forwarding) return { text: "Waiting for base position", color: "text.secondary" };
  switch (rover.lastResult) {
    case "OK":
      return { text: `Delivered to rover${dropped}`, color: "success.main" };
    case "NO_GPS":
      return { text: `Rover GPS not connected${dropped}`, color: "warning.main" };
    case "ERROR":
      return { text: `Rover rejected corrections${dropped}`, color: "error.main" };
    default:
      return { text: `Waiting for rover${dropped}`, color: "text.secondary" };
  }
}

function Row({ label, children }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, mt: 0.5 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ textAlign: "right" }}>
        {children}
      </Typography>
    </Box>
  );
}

export default function RtkPanel() {
  const {
    status,
    stale,
    pending,
    setBaseMode,
    surveyMinutes,
    setSurveyMinutes,
    accuracyLimitM,
    setAccuracyLimitM,
  } = useRtk();
  const { robotCoordinates } = useGPS();

  let content;
  if (!status) {
    content = <Typography variant="body2">Waiting for RTK status...</Typography>;
  } else if (!status.available) {
    content = <Typography variant="body2">RTK unavailable: run ./update.sh on the Base Pi.</Typography>;
  } else if (!status.gpsConnected) {
    content = <Typography variant="body2">Connect the base GPS above to use base mode.</Typography>;
  } else {
    const { state, survey, rtcm } = status;
    const baseModeOn = state === "surveying" || state === "active";
    const chip = STATE_CHIPS[state] ?? STATE_CHIPS.off;
    const progress = survey.minDurationS
      ? Math.min(100, ((survey.elapsedS ?? 0) / survey.minDurationS) * 100)
      : 0;
    const delivery = baseModeOn ? deliveryText(status) : null;

    content = (
      <>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <FormControlLabel
            label="Base mode"
            control={
              <Switch
                checked={baseModeOn}
                disabled={pending || stale || state === "configuring"}
                onChange={(event) =>
                  event.target.checked ? setBaseMode(true, surveyMinutes * 60, accuracyLimitM) : setBaseMode(false)
                }
              />
            }
          />
          <Chip size="small" label={chip.label} color={chip.color} />
        </Box>

        {stale && (
          <Typography variant="body2" color="warning.main">
            RTK status is not updating
          </Typography>
        )}
        {state === "error" && status.error && (
          <Typography variant="body2" color="error.main">
            {status.error}
          </Typography>
        )}

        {baseModeOn ? (
          <>
            <Row label="Survey time">{formatDuration(survey.minDurationS)}</Row>
            <Row label="Accuracy limit">{formatMetres(survey.accuracyLimitM, 1)}</Row>
          </>
        ) : (
          <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
            <FormControl size="small" sx={{ flex: 1 }} disabled={pending || state === "configuring"}>
              <InputLabel id="rtk-survey-time-label">Survey time</InputLabel>
              <Select
                labelId="rtk-survey-time-label"
                label="Survey time"
                MenuProps={MENU_OPENS_UP}
                value={surveyMinutes}
                onChange={(event) => setSurveyMinutes(event.target.value)}
              >
                {SURVEY_MINUTES.map((value) => (
                  <MenuItem key={value} value={value}>
                    {value} min
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ flex: 1 }} disabled={pending || state === "configuring"}>
              <InputLabel id="rtk-accuracy-limit-label">Accuracy limit</InputLabel>
              <Select
                labelId="rtk-accuracy-limit-label"
                label="Accuracy limit"
                MenuProps={MENU_OPENS_UP}
                value={accuracyLimitM}
                onChange={(event) => setAccuracyLimitM(event.target.value)}
              >
                {ACCURACY_LIMITS_M.map((value) => (
                  <MenuItem key={value} value={value}>
                    {value} m
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
        )}

        {state === "surveying" && (
          <Box sx={{ mt: 1 }}>
            <Typography variant="body2">
              Surveying: {formatMetres(survey.meanAccM, 2)}, target {formatMetres(survey.accuracyLimitM, 1)}
            </Typography>
            <LinearProgress variant="determinate" value={progress} sx={{ my: 0.5 }} />
            <Typography variant="caption" color="text.secondary">
              {formatElapsed(survey.elapsedS ?? 0)} of {formatDuration(survey.minDurationS)} minimum
            </Typography>
          </Box>
        )}
        {state === "active" && (
          <Typography variant="body2" sx={{ mt: 1 }}>
            Base accuracy: {formatMetres(survey.meanAccM, 2)} (limit {formatMetres(survey.accuracyLimitM, 1)})
          </Typography>
        )}

        {baseModeOn && (
          <>
            <Row label="Corrections">
              {rtcm.bytesPerSec} B/s
              {rtcm.lastFrameAgeS != null && `, ${rtcm.lastFrameAgeS.toFixed(1)} s ago`}
            </Row>
            <Row label="Rover">
              <Box component="span" sx={{ color: delivery.color }}>
                {delivery.text}
              </Box>
            </Row>
          </>
        )}
      </>
    );
  }

  const fix = robotCoordinates.receive ? FIX_LABELS[robotCoordinates.fix_quality] : null;

  return (
    <Box sx={{ mt: 1.5, pt: 1, borderTop: "1px solid lightgray", color: "black", textAlign: "left" }}>
      <Typography variant="subtitle2" color="inherit">
        DIFFERENTIAL GPS
      </Typography>
      {content}
      <Row label="Rover fix">
        {!robotCoordinates.receive || robotCoordinates.fix_quality == null ? (
          "-"
        ) : (
          <Chip
            size="small"
            label={fix?.label ?? `FIX ${robotCoordinates.fix_quality}`}
            color={fix?.color ?? "default"}
          />
        )}
      </Row>
    </Box>
  );
}
