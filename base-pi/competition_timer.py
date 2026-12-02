import math
import time


TIMER_PRESETS = (1, 3, 5, 10, 15, 20, 30, 45, 60)


class CompetitionTimer:
    """Stores and updates the shared competition countdown state."""

    def __init__(self, default_minutes=5):
        if default_minutes not in TIMER_PRESETS:
            raise ValueError("Invalid default timer preset")

        self.preset_minutes = default_minutes
        self.mode = "countdown"
        self.duration_seconds = default_minutes * 60
        self.remaining_ms = self.duration_seconds * 1000
        self.remaining_seconds = self.duration_seconds
        self.elapsed_ms = 0
        self.status = "idle"
        self.started_at = None
        self.ends_at = None

    @staticmethod
    def _now_ms():
        """Return the current Unix time in milliseconds."""
        return int(time.time() * 1000)

    def _update_running_state(self):
        """Update the active countdown or stopwatch state."""
        if self.status != "running":
            return

        now = self._now_ms()

        if self.mode == "stopwatch":
            self.elapsed_ms = max(0, now - self.started_at)
            return

        if self.ends_at is None:
            return

        self.remaining_ms = max(0, self.ends_at - now)
        self.remaining_seconds = math.ceil(
            self.remaining_ms / 1000,
        )

        if self.remaining_seconds == 0:
            self.status = "finished"

    def _update_finished_state(self):
        """Update the active timer state."""
        self._update_running_state()

    def get_state(self):
        """Return the current timer state for Socket.IO clients."""
        self._update_finished_state()
        server_now = self._now_ms()

        return {
            "serverNow": server_now,
            "mode": self.mode,
            "status": self.status,
            "presetMinutes": self.preset_minutes,
            "durationSeconds": self.duration_seconds,
            "remainingSeconds": self.remaining_seconds,
            "elapsedSeconds": math.floor(self.elapsed_ms / 1000),
            "elapsedMilliseconds": self.elapsed_ms,
            "startedAt": self.started_at,
            "endsAt": self.ends_at,
        }

    def set_mode(self, mode):
        """Switch between countdown and stopwatch modes."""
        if mode not in ("countdown", "stopwatch"):
            raise ValueError("Invalid timer mode")

        self._update_finished_state()

        if self.status == "running":
            raise ValueError("Cannot change timer mode while running")

        self.mode = mode
        self.remaining_ms = self.duration_seconds * 1000
        self.remaining_seconds = self.duration_seconds
        self.elapsed_ms = 0
        self.status = "idle"
        self.started_at = None
        self.ends_at = None

        return self.get_state()

    def set_preset(self, minutes):
        """Select a preset and reset the timer to that duration."""
        if minutes not in TIMER_PRESETS:
            raise ValueError("Invalid timer preset")

        self._update_finished_state()

        if self.status == "running":
            raise ValueError("Cannot change timer preset while running")

        self.mode = "countdown"
        self.preset_minutes = minutes
        self.duration_seconds = minutes * 60
        self.remaining_ms = self.duration_seconds * 1000
        self.remaining_seconds = self.duration_seconds
        self.elapsed_ms = 0
        self.status = "idle"
        self.started_at = None
        self.ends_at = None

        return self.get_state()

    def start(self):
        """Start or resume the countdown."""
        self._update_finished_state()

        if self.status == "finished":
            raise ValueError("Reset the timer before starting it again")

        if self.status == "running":
            return self.get_state()

        now = self._now_ms()

        if self.mode == "stopwatch":
            self.started_at = now - self.elapsed_ms
            self.ends_at = None
        else:
            self.started_at = now
            self.ends_at = now + self.remaining_ms

        self.status = "running"

        return self.get_state()

    def pause(self):
        """Pause the countdown and preserve the remaining time."""
        self._update_finished_state()

        if self.status != "running":
            return self.get_state()

        self.status = "paused"
        self.ends_at = None

        return self.get_state()

    def reset(self):
        """Reset the timer to the currently selected preset."""
        self.remaining_ms = self.duration_seconds * 1000
        self.remaining_seconds = self.duration_seconds
        self.elapsed_ms = 0
        self.status = "idle"
        self.started_at = None
        self.ends_at = None

        return self.get_state()

def register_timer_events(sio, competition_timer):
    
    async def broadcast_competition_timer():
        """Send the current timer state to every connected client."""
        await sio.emit(
            "competitionTimerUpdated",
            competition_timer.get_state(),
)


    @sio.event
    async def getCompetitionTimer(sid):
        """Return the current timer state to one requesting client."""
        return competition_timer.get_state()


    @sio.event
    async def setCompetitionTimer(sid, data):
        """Set a timer preset and broadcast the updated state."""
        try:
            minutes = data.get("presetMinutes")
            state = competition_timer.set_preset(minutes)
        except (AttributeError, TypeError, ValueError) as exc:
            return {
                "ok": False,
                "error": str(exc),
            }

        await broadcast_competition_timer()

        return {
            "ok": True,
            "state": state,
        }


    @sio.event
    async def setCompetitionTimerMode(sid, data):
        """Switch between countdown and stopwatch modes."""
        try:
            mode = data.get("mode")
            state = competition_timer.set_mode(mode)
        except (AttributeError, TypeError, ValueError) as exc:
            return {
                "ok": False,
                "error": str(exc),
            }

        await broadcast_competition_timer()

        return {
            "ok": True,
            "state": state,
        }


    @sio.event
    async def startCompetitionTimer(sid):
        """Start or resume the competition timer."""
        try:
            state = competition_timer.start()
        except ValueError as exc:
            return {
                "ok": False,
                "error": str(exc),
            }

        await broadcast_competition_timer()

        return {
            "ok": True,
            "state": state,
        }


    @sio.event
    async def pauseCompetitionTimer(sid):
        """Pause the competition timer."""
        state = competition_timer.pause()

        await broadcast_competition_timer()

        return {
            "ok": True,
            "state": state,
        }


    @sio.event
    async def resetCompetitionTimer(sid):
        """Reset the timer to the selected preset."""
        state = competition_timer.reset()

        await broadcast_competition_timer()

        return {
            "ok": True,
            "state": state,
        }
