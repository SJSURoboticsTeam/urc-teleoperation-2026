"""Server-authoritative Soft Stop: a software e-stop lockout shared by every client."""

soft_stop_active = False
# Invalidate queued arm commands even if controls resume before their turn.
stop_generation = 0


def is_soft_stopped():
    return soft_stop_active

async def set_soft_stop(sio, active, sid=None):
    global soft_stop_active, stop_generation
    if active and not soft_stop_active:
        stop_generation += 1
    soft_stop_active = active
    await sio.emit("softStopChanged", soft_stop_active, room=sid)
