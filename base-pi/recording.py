import asyncio
import re
import shutil
import time
from datetime import datetime
from pathlib import Path

from starlette.responses import FileResponse, PlainTextResponse
from starlette.routing import Route

from video import MediaMTXHost, camera_names

MediaMTXRtspPort = 8554
RECORDINGS_DIRECTORY = Path.home() / "Recordings"

StartPollingRate = 0.1
StopTimeout = 5      # seconds ffmpeg gets to finish its file before being killed
LastClientGrace = 10 # seconds to keep recording after the last browser(client) leaves
ErrorTailBytes = 2000
MinVideoBytes = 4096  # a file with only a header and no video is under 1 KB
MinFreeBytes = 2 * 1000**3  # don't record with less than 2 GB of disk space left
DiskPollingRate = 5  # seconds between disk space checks while recording


class RecordingError(Exception):
    """A recording could not be started exception."""


class Recording:
    """For one camera, one ffmpeg process and the output file it writes."""

    def __init__(self, camera):
        self.camera = camera
        self.process = None
        self.path = None
        self.started_at = None           # Unix ms, set once video reaches the disk

        self.started_monotonic = None    # when the file began, on a clock that is never adjusted
                                         # ffmpeg exits with 0 when a stream is lost and 255 when we stop it, so
                                         # its exit code can't tell us whether a recording ended on purpose.
        self.stop_requested = False
        self.stop_reason = None          # shown as an error if we had to stop it
        self.killed = False              # ffmpeg didn't finish the file in time
        self.ready = asyncio.Event()     # recording started, or failed to start
        self.finished = asyncio.Event()  # ffmpeg exited and was cleaned up
        self.task = None

    @property
    def status(self):
        if self.stop_requested:
            return "stopping"
        return "starting" if self.started_at is None else "recording"


class CameraRecorder:
    """Records MediaMTX camera streams to disk, starting one ffmpeg process per camera."""

    def __init__(self, directory=RECORDINGS_DIRECTORY, rtsp_port=MediaMTXRtspPort,
                 offline=False, min_free_bytes=MinFreeBytes):
        self.directory = Path(directory)
        self.rtsp_port = rtsp_port
        self.offline = offline          # this flag records a test pattern instead of a camera
        self.min_free_bytes = min_free_bytes
        self.changed = asyncio.Event()  # set whenever get_state() has something new
        self._active = {}  # camera name -> Recording
        self._errors = {}  # camera name -> why its last recording failed
        self._scheduled_stop = None
        self._stop_task = None

    def get_state(self):
        """Return the JSON-ready recording state of every camera."""
        now = time.monotonic()
        state = {}
        for camera in camera_names:
            recording = self._active.get(camera)
            state[camera] = {
                "status": recording.status if recording else "idle",
                "startedAt": recording.started_at if recording else None,
                # Lets clients show the time without trusting the Pi's clock, which
                # can also jump while recording if the Pi syncs its time.
                "elapsedMs": (
                    int((now - recording.started_monotonic) * 1000)
                    if recording and recording.started_at else None
                ),
                "filename": recording.path.name if recording and recording.path else None,
                "error": self._errors.get(camera),
            }
        return state

    async def start(self, camera):
        """Start recording and return once video is being saved."""
        if camera not in camera_names:
            raise RecordingError("Unknown camera")
        if camera in self._active:
            raise RecordingError(f"{camera} is already being recorded")

        # Reserve the camera before the first await so that when two clients
        # press record together, they can't start two recordings.
        recording = Recording(camera)
        self._active[camera] = recording
        self._errors.pop(camera, None)
        self.changed.set()

        try:
            recording.path = await asyncio.to_thread(self._prepare_path, camera)
            recording.process = await self._launch_ffmpeg(recording)
        except (OSError, RecordingError) as e:
            self._errors[camera] = f"Could not start recording: {e}"
            raise RecordingError(self._errors[camera]) from e
        finally:
            if recording.process is None:
                self._finish(recording)

        recording.task = asyncio.create_task(self._watch(recording))
        if recording.stop_requested:
            # stop() was called while ffmpeg was still launching
            self._signal(recording.process.terminate)

        await recording.ready.wait()
        stopped_by_user = recording.stop_requested and not recording.stop_reason
        if recording.started_at is None and not stopped_by_user:
            raise RecordingError(self._errors.get(camera, "Could not start recording"))

    async def stop(self, camera, reason=None, filename=None):
        """
        Stop recording and return once the output file is finished.
        Does nothing if the camera isn't recording, so two clients can press
        stop together. Give a reason if no user asked for this, and clients will
        see it as the camera's error. Give a filename to stop only that recording,
        so a late request can't stop a newer one on the same camera.
        """
        if camera not in camera_names:
            raise RecordingError("Unknown camera")
        recording = self._active.get(camera)
        if recording is None:
            return
        if filename is not None and (recording.path is None or recording.path.name != filename):
            return
        await self._stop_recording(recording, reason)

    async def _stop_recording(self, recording, reason=None):
        """Stop this exact recording, even if its camera has a newer one by now."""
        if recording.finished.is_set():
            return
        if not recording.stop_requested:
            recording.stop_requested = True
            recording.stop_reason = reason
            self.changed.set()
            if recording.process is not None:
                self._signal(recording.process.terminate)
        try:
            await asyncio.wait_for(recording.finished.wait(), StopTimeout)
        except asyncio.TimeoutError:
            print(f"{recording.camera} recording did not stop in time, killing ffmpeg")
            recording.killed = True
            if recording.process is not None:
                self._signal(recording.process.kill)
            await recording.finished.wait()

    async def stop_all(self, reason=None):
        """Stop every recording and return once all files are finished."""
        await self._stop_recordings(list(self._active.values()), reason)

    async def _stop_recordings(self, recordings, reason=None):
        await asyncio.gather(*(self._stop_recording(r, reason) for r in recordings))

    async def stop_if_disk_low(self):
        """Stop every recording if disk space is low. Doesn't affect live video."""
        if not self._active:
            return
        try:
            await asyncio.to_thread(self._check_disk_space)
        except RecordingError as e:
            print(f"Stopping all recordings: {e}")
            await self.stop_all(f"Recording stopped: {e}")
        except FileNotFoundError:
            pass  # the first recording hasn't created the folder yet

    async def list_files(self):
        """Return every saved recording, newest first."""
        live = {r.path.name for r in self._active.values() if r.path}
        files = await asyncio.to_thread(self._scan_files)
        for file in files:
            file["recording"] = file["name"] in live
        return files

    def _scan_files(self):
        files = []
        for path in self.directory.glob("*.mkv"):  # yields nothing if the folder doesn't exist yet
            try:
                stat = path.stat()
            except OSError:
                continue  # deleted while listing
            files.append({"name": path.name, "size": stat.st_size, "modified": stat.st_mtime})
        files.sort(key=lambda f: f["modified"], reverse=True)
        for file in files:
            del file["modified"]  # the Pi's clock may be wrong, so only use it to sort
        return files

    def file_path(self, name):
        """Return the path of a saved recording, or None if name isn't one."""
        # A bare .mp4 filename can't reach outside the recordings folder.
        if not isinstance(name, str) or Path(name).name != name or not name.endswith(".mkv"):
            return None
        return self.directory / name

    def _check_disk_space(self):
        if shutil.disk_usage(self.directory).free < self.min_free_bytes:
            raise RecordingError(
                f"less than {self.min_free_bytes / 1000**3:g} GB of disk space left on the Base Pi"
            )

    def schedule_stop_all(self, delay=LastClientGrace):
        """
        Stop every recording after a delay, unless it is cancelled first.
        The delay lets a page refresh or brief network drop pass without ending
        recordings.
        """
        self.cancel_scheduled_stop()

        def stop_now():
            self._scheduled_stop = None
            if self._active:
                print("No clients connected, stopping all recordings")
                # Choose the recordings now, so that one started by a client
                # returning before the task runs isn't stopped too.
                recordings = list(self._active.values())
                self._stop_task = asyncio.create_task(self._stop_recordings(recordings))

        self._scheduled_stop = asyncio.get_running_loop().call_later(delay, stop_now)

    def cancel_scheduled_stop(self):
        if self._scheduled_stop is not None:
            self._scheduled_stop.cancel()
            self._scheduled_stop = None

    def _prepare_path(self, camera):
        """Create the output folder and pick an unused, timestamped filename."""
        self.directory.mkdir(parents=True, exist_ok=True)
        self._check_disk_space()
        name = f"{camera}_{datetime.now():%Y-%m-%d_%H-%M-%S}"
        path = self.directory / f"{name}.mkv"
        copy = 2
        while path.exists():
            path = self.directory / f"{name}_{copy}.mkv"
            copy += 1
        return path

    async def _launch_ffmpeg(self, recording):
        # See scripts/base-pi/record-test.sh for what these options do and to
        # try the command by hand. Keep the two in sync.
        if self.offline:
            source = ["-re", "-f", "lavfi", "-i", "testsrc2=size=1240x960:rate=30"]
            codec = [
                "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
                "-pix_fmt", "yuv420p", "-b:v", "2500k", "-g", "30",
            ]
        else:
            source = [
                "-rtsp_transport", "tcp", "-timeout", "5000000",
                "-i", f"rtsp://{MediaMTXHost}:{self.rtsp_port}/{recording.camera}",
            ]
            codec = ["copy"]
        return await asyncio.create_subprocess_exec(
            "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "warning",
            *source, "-map", "0:v:0", "-c:v", *codec,
            "-f", "matroska", "-cluster_time_limit", "1000", "-flush_packets", "1",
            "-n", str(recording.path),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )

    async def _watch(self, recording):
        """Follow one ffmpeg process from launch until it exits."""
        camera = recording.camera
        # Keep reading stderr, otherwise a full pipe would block ffmpeg.
        errors = asyncio.create_task(self._read_error_tail(recording.process.stderr))
        exited = asyncio.create_task(recording.process.wait())
        try:
            has_video = False
            while not has_video and not exited.done():
                await asyncio.wait({exited}, timeout=StartPollingRate)
                size = await asyncio.to_thread(self._file_size, recording.path)
                if size > 0 and recording.started_monotonic is None:
                    # Video is written about a second after the header, so time
                    # it from the header to match the length of the file.
                    recording.started_monotonic = time.monotonic()
                has_video = size >= MinVideoBytes
            if has_video:
                recording.started_at = int(time.time() * 1000)
                recording.ready.set()
                self.changed.set()
                print(f"Recording {camera} to {recording.path}")

            await exited
            reason = await errors
            if recording.stop_requested:
                problems = [recording.stop_reason] if recording.stop_reason else []
                if recording.killed:
                    problems.append("ffmpeg took too long to finish, so the end of the file may be missing")
                if problems:
                    self._errors[camera] = ". ".join(problems)
                print(f"Stopped recording {camera}")
            else:
                problem = "Recording ended unexpectedly" if has_video else "Could not start recording"
                self._errors[camera] = f"{problem}: {reason}"
                print(f"{camera}: {self._errors[camera]}")
        finally:
            self._finish(recording)

    def _finish(self, recording):
        """Free the camera and wake anyone waiting on this recording."""
        self._active.pop(recording.camera, None)
        self.changed.set()
        recording.ready.set()
        recording.finished.set()

    @staticmethod
    def _file_size(path):
        try:
            return path.stat().st_size
        except OSError:
            return 0  # ffmpeg hasn't created it yet

    @staticmethod
    async def _read_error_tail(stream):
        """Read ffmpeg's messages until it exits and return the last useful one."""
        tail = b""
        while chunk := await stream.read(4096):
            tail = (tail + chunk)[-ErrorTailBytes:]
        lines = [
            line.strip() for line in tail.decode(errors="replace").splitlines()
            if line.strip() and "Last message repeated" not in line
        ]
        if not lines:
            return "ffmpeg gave no reason"
        # Drop ffmpeg's internal prefix
        return re.sub(r"^\[[^\]]* @ 0x[0-9a-f]+\] ", "", lines[-1])

    @staticmethod
    def _signal(send):
        try:
            send()
        except ProcessLookupError:
            pass  # ffmpeg already exited


def register_recording_events(sio, recorder):
    """
    Register the Socket.IO events that let clients control recordings.
    Every client learns about changes from recordingsUpdated, which recordingsloop sends.
    """

    @sio.event
    async def getRecordings(sid):
        """Return the recording state of every camera to one client."""
        return recorder.get_state()

    @sio.event
    async def startRecording(sid, camera=None):
        try:
            await recorder.start(camera)
        except RecordingError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True}

    @sio.event
    async def listRecordings(sid):
        """Return the saved recordings, as [{name, size, recording}], newest first."""
        try:
            return {"ok": True, "files": await recorder.list_files()}
        except OSError as e:
            return {"ok": False, "error": f"Could not list recordings: {e}"}

    @sio.event
    async def stopRecording(sid, camera=None, filename=None):
        try:
            await recorder.stop(camera, filename=filename)
        except RecordingError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True}


def recording_routes(recorder):
    """HTTP routes that let browsers play and download saved recordings."""

    async def serve_recording(request):
        """
        Send one recording. FileResponse handles Range requests, so the video
        player can seek without downloading the whole file. ?download saves it
        instead of playing it.
        """
        name = request.path_params["name"]
        path = recorder.file_path(name)
        if path is None or not await asyncio.to_thread(path.is_file):
            return PlainTextResponse("Recording not found", status_code=404)
        download = "download" in request.query_params
        return FileResponse(path, media_type="video/mp4", filename=name if download else None)

    return [Route("/recordings/{name}", serve_recording)]


async def recordingsloop(sio, recorder):
    """Send every client the recording state whenever it changes."""
    while True:
        await recorder.changed.wait()
        # Clear before reading the state so a change during emit isn't missed.
        recorder.changed.clear()
        await sio.emit("recordingsUpdated", recorder.get_state())


async def diskspaceloop(recorder):
    """Keep recordings from filling the disk that the Base Pi runs on."""
    while True:
        try:
            await recorder.stop_if_disk_low()
        except OSError as e:
            print(f"Could not check disk space: {e}")
        await asyncio.sleep(DiskPollingRate)
