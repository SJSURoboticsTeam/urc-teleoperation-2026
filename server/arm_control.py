"""Arm ownership is independent of drive ownership and rover mode."""

import asyncio

import rover_mode
import soft_stop

controller_sid = None
releasing = False
command_lock = asyncio.Lock()


def get_arm_control_state():
    return {"controllerSid": controller_sid}


def arm_commands_paused(stop_generation):
    return (
        rover_mode.state["mode"] == rover_mode.AUTONOMY
        or soft_stop.is_soft_stopped()
        or soft_stop.stop_generation != stop_generation
    )


def can_send_arm_commands(sid, stop_generation):
    return (
        controller_sid == sid
        and not releasing
        and not arm_commands_paused(stop_generation)
    )


async def release_arm_control(sio, sid):
    """Close command admission and wait for the active write before handing over."""
    global controller_sid, releasing
    if controller_sid is None or controller_sid != sid or releasing:
        return False

    releasing = True
    try:
        async with command_lock:
            controller_sid = None
            await sio.emit("armControlState", get_arm_control_state())
    finally:
        releasing = False
    return True


async def revoke_arm_control(sio):
    return await release_arm_control(sio, controller_sid)


def register_arm_control_events(sio):
    @sio.event
    async def getArmControl(sid):
        return get_arm_control_state()

    @sio.event
    async def requestArmControl(sid):
        global controller_sid
        if rover_mode.state["mode"] == rover_mode.AUTONOMY:
            return {"status": "DENIED", "reason": "Autonomy is running", **get_arm_control_state()}
        if releasing:
            return {"status": "DENIED", "reason": "Arm control is being released", **get_arm_control_state()}
        if controller_sid == sid:
            return {"status": "OK", **get_arm_control_state()}
        if controller_sid is not None or not sio.manager.is_connected(sid, "/"):
            return {"status": "DENIED", **get_arm_control_state()}
        controller_sid = sid
        await sio.emit("armControlState", get_arm_control_state())
        return {"status": "OK", **get_arm_control_state()}

    @sio.event
    async def releaseArmControl(sid):
        released = await release_arm_control(sio, sid)
        return {"status": "OK" if released else "ERROR", **get_arm_control_state()}
