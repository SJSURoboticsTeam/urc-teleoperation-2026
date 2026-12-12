import { Typography, Box } from "@mui/material";
import VideoCameraBackIcon from '@mui/icons-material/VideoCameraBack';
import { useMastCommands } from "../../contexts/MastCommandContext.jsx";




export default function ServoManager({ openPane, setOpenPane, openUp = false }) {

        // until we get a 4th servo with firmware wheels_x will be mapped to scout,
        // while wheels and mast will share the horizontal axis
      const {mastCommands, setMastCommands, panAnglesRef} = useMastCommands();
      const { px: panX, py: panY, wheels_x, panSpeed, setPanAngles } = mastCommands;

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
              minWidth: "250px",
              borderRadius: "12px",
            }}
          >
    
            <Typography  sx={{ color: 'black' }} variant = "h6">SERVO MANAGER</Typography>


          </div>
        )}
      </div>
  );
}
