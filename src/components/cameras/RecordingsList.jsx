import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import { basesocket, baseurl } from "../socket.io/socket";

function formatSize(bytes) {
  if (bytes >= 1000 ** 3) return `${(bytes / 1000 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1000 ** 2).toFixed(1)} MB`;
}

function fileUrl(name, download = false) {
  return `${baseurl}/recordings/${encodeURIComponent(name)}${download ? "?download" : ""}`;
}

// Lists the recordings saved on the Base Pi, and plays or downloads them.
export default function RecordingsList() {
  // null means unknown: not connected, or no reply yet
  const [files, setFiles] = useState(null);
  const [error, setError] = useState(null);
  const [playing, setPlaying] = useState(null);

  const refresh = useCallback(() => {
    if (!basesocket.connected) return;
    basesocket.timeout(10000).emit("listRecordings", (timeoutError, response) => {
      if (timeoutError) {
        setError("Base Pi did not respond");
      } else if (response.ok) {
        setFiles(response.files);
        setError(null);
      } else {
        setError(response.error);
      }
    });
  }, []);

  useEffect(() => {
    const handleDisconnect = () => setFiles(null);
    basesocket.on("connect", refresh);
    basesocket.on("disconnect", handleDisconnect);
    // A recording starting or stopping adds a file or changes whether it's live.
    basesocket.on("recordingsUpdated", refresh);
    refresh();
    return () => {
      basesocket.off("connect", refresh);
      basesocket.off("disconnect", handleDisconnect);
      basesocket.off("recordingsUpdated", refresh);
    };
  }, [refresh]);

  return (
    <div className="flex-1 flex flex-col min-h-0 p-2 gap-2">
      {playing && (
        <div className="flex flex-col items-center gap-1">
          {/* key reloads the player when another file is picked */}
          <video
            key={playing}
            src={fileUrl(playing)}
            controls
            autoPlay
            style={{ maxHeight: "50vh", maxWidth: "100%", background: "black" }}
          />
          <div className="flex items-center gap-2">
            <span>{playing}</span>
            <Button size="small" onClick={() => setPlaying(null)}>
              Close
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button size="small" variant="outlined" onClick={refresh}>
          Refresh
        </Button>
        {files === null && !error && <span>Base Pi is not connected</span>}
        {error && <span style={{ color: "#f44336" }}>{error}</span>}
      </div>

      {files && files.length === 0 && <span>No recordings yet</span>}
      {files && files.length > 0 && (
        <TableContainer className="flex-1 min-h-0">
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell>File</TableCell>
                <TableCell align="right">Size</TableCell>
                <TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {files.map((file) => (
                <TableRow key={file.name} selected={file.name === playing}>
                  <TableCell>
                    {file.name}
                    {file.recording && (
                      <Chip label="Recording" color="error" size="small" sx={{ ml: 1 }} />
                    )}
                  </TableCell>
                  <TableCell align="right">{formatSize(file.size)}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => setPlaying(file.name)}>
                      Play
                    </Button>
                    <Button size="small" href={fileUrl(file.name, true)}>
                      Download
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </div>
  );
}
