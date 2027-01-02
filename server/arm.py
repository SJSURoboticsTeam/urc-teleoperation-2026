# Arm CAN module
# Handles:
# - sending arm joint commands (manual + AUTO TX)
# - parsing CAN responses from firmware
# - optional filtering for joint-by-joint testing
# - emitting feedback to frontend

import asyncio
import time
import datetime
import math
from collections import deque

import can_serial
import arm_control
import soft_stop

_session_log = deque(maxlen=5000)

def log_frame(direction, raw):
    """direction: 'TX' or 'RX'"""
    _session_log.append({
        "t": datetime.datetime.now().isoformat(),
        "dir": direction,
        "raw": raw,
    })

def dump_session_log(path="arm_session.log"):
    with open(path, "w") as f:
        for entry in _session_log:
            f.write(f"{entry['t']} {entry['dir']} {entry['raw']}\n")
    print(f"[ARM] Session log saved to {path}")

ARM_DEBUG = True
ARM_DEBUG_RATE_LIMIT_SEC = 1.0

_last_arm_log_times = {}

def arm_debug_log(key, message):
    """
    Rate-limited debug logging for noisy arm TX/RX paths
    Errors should still use normal print()
    """
    if not ARM_DEBUG:
        return

    now = time.time()
    last = _last_arm_log_times.get(key, 0)

    if now - last >= ARM_DEBUG_RATE_LIMIT_SEC:
        print(message)
        _last_arm_log_times[key] = now

# Track Servo Address: 0x121 
# Shoulder Servo Address: 0x122,
# Elbow Servo Address: 0x123,
# Wrist EF1 Servo Address: 0x124,
# Wrist EF2 Servo Address: 0x125,
# Clamp Servo Address: 0x126

# Receive = Servo Address + 0x100
arm_send_ID = {
    "STOP": '00C',
    "HEARTBEAT": '00E',
    "HOMING_SEQUENCE": '111',
    # Will handle set and read servo position and velocity
    # PID (send in case defaults are wrong) when getting pid constants, if the defaults are not good, we can callibrate
    "TRACK": '121',
    "SHOULDER": '122',
    "ELBOW": '123',
    "WRIST_EF1": '124',
    "WRIST_EF2": '125',
    "CLAMP": '126',
}

arm_receive_ID = {
    # ACK is send address + 0x100 = 0x00C + 0x100 = 0x10C
    "RECEIVE_STOP": "10C",
    # Heartbeat response, Homing response, return ack, position, velocity, PID acks
    "TRACK": '221',
    "SHOULDER": '222',
    "ELBOW": '223',
    "WRIST_EF1": '224',
    "WRIST_EF2": '225',
    "CLAMP": '226',
} 

JOINT_TO_CAN_KEY = {
    "track": "TRACK",
    "shoulder": "SHOULDER",
    "elbow": "ELBOW",
    "pitch": "WRIST_EF1",
    "roll": "WRIST_EF2",
    "clamp": "CLAMP",
}

RECEIVE_ID_TO_JOINT = {
    "221": "track",
    "222": "shoulder",
    "223": "elbow",
    "224": "pitch",
    "225": "roll",
    "226": "clamp",
}

# Optional temporary test filter for hardware bring-up
# Limits which joints are actually sent to CAN
# Ex: {"track"}, {"shoulder"}, {"elbow"}, {"pitch"}, {"roll"}, {"clamp"}
# Set to None to send all joints normally
ARM_TEST_JOINTS = {"track", "shoulder", "elbow", "pitch", "roll", "clamp"}
WRIST_AXES = ("pitch", "roll")
WRIST_READ_TIMEOUT_SEC = 2

def should_send_wrist():
    """Either wrist axis enables both motors for commands and position reads."""
    return ARM_TEST_JOINTS is None or any(axis in ARM_TEST_JOINTS for axis in WRIST_AXES)

def should_send_joint(joint_name):
    if joint_name in WRIST_AXES:
        return should_send_wrist()
    return ARM_TEST_JOINTS is None or joint_name in ARM_TEST_JOINTS

def invalidate_arm_connection(serial_ports, reason, failed_port):
    """
    Clear a failed connection only if it is still the current arm port.
    """
    # An outstanding read/write on an old port may fail after a reconnect.
    if serial_ports["arm"]["port"] is not failed_port:
        return
    try:
        arm_serial = serial_ports["arm"]["port"]
        if arm_serial is not None:
            arm_serial.close()
    except Exception:
        pass

    serial_ports["arm"]["port"] = None
    serial_ports["arm"]["id"] = "disconnect"
    print(f"[ARM] Connection invalidated: {reason}")

# ---------------------------------------------------------------------------
# Position encoding
#
# position is a fraction of full rotation
#   fraction = degrees / 360.0   (or cm / 30.0 for track)
#   mantissa = int(fraction * 2^EXPONENT)  →  2-byte signed big-endian
#
# wire format for Set Servo Target Position (DLC=4):
#   Data[0] = 0x12
#   Data[1] = Exponent (14)
#   Data[2] = mantissa MSB
#   Data[3] = mantissa LSB
# ---------------------------------------------------------------------------
POSITION_EXPONENT = 14
POSITION_SCALE    = 2 ** POSITION_EXPONENT  # 16384

# full physical range per joint, used to convert to fraction-of-rotation
JOINT_FULL_RANGE = {
    "track":    30.0,   # cm
    "shoulder": 360.0,  # deg
    "elbow":    360.0,
    "pitch":    360.0,
    "roll":     360.0,
    "clamp":    360.0,
}

def encode_arm_value(value, joint_name="unknown"):
    """
    Encode a physical joint value into the 3-byte payload for Data[1..3]
    Returns a 6-char hex string: EE HHHH (exponent byte + 2-byte mantissa)
    The full Data field sent on wire is: 0x12 + this output
    """
    try:
        full_range = JOINT_FULL_RANGE.get(joint_name, 360.0)
        fraction   = float(value) / full_range
        mantissa   = int(fraction * POSITION_SCALE)
        mantissa   = max(-2147483648, min(2147483647, mantissa))  # clamp to int16

        exp_hex      = f"{POSITION_EXPONENT:02X}"
        # 4-byte mantissa
        mantissa_hex = mantissa.to_bytes(4, "big", signed=True).hex()

        arm_debug_log(
            f"encode:{joint_name}",
            f"[ARM DEBUG] {joint_name} val={value} frac={fraction:.4f} "
            f"mant={mantissa} wire={exp_hex}{mantissa_hex}",
        )
        return exp_hex + mantissa_hex

    except (TypeError, ValueError, OverflowError) as exc:
        print(f"[ARM] Invalid {joint_name} position {value!r}: {exc}")
        return None

def decode_canusb_frame(data):
    """
    Parse CANUSB / SLCAN-style frame:
      t + 3-char CAN ID + 1-char DLC + payload bytes as hex

    Examples:
      t222162
      t222870F3800000000000
    """
    try:
        string_data = data.decode().strip()

        if not string_data or string_data[0] != "t":
            return None

        if len(string_data) < 5:
            return None

        can_id = string_data[1:4]
        dlc = int(string_data[4], 16)
        payload_hex = string_data[5:]
        payload_bytes = bytes.fromhex(payload_hex) if payload_hex else b""

        log_frame("RX", string_data)
        return {
            "frame": string_data,
            "id": can_id,
            "dlc": dlc,
            "payload_hex": payload_hex,
            "payload_bytes": payload_bytes,
        }

    except Exception as e:
        print(f"[ARM RX] Failed to decode frame: {e}")
        return None
    
async def send_arm_joint(serial_ports, joint_name, value):
    """
    Send a single joint set-position command over CAN.

    PDF spec (CAN_Frames.pdf p.2) — Set Servo Target Position:
      ID      = servo address (0x12X)
      Len/DLC = 4
      Data[0] = 0x12
      Data[1] = Exponent (14)
      Data[2] = Position MSB  } 2-byte signed mantissa
      Data[3] = Position LSB  }   = (degrees/360) * 2^14

    WRIST NOTE (confirmed with firmware 2025-06-11):
      Wrist is a differential drive — both motors must be sent together.
      Pitch/roll are decomposed into motor values before sending:
        WRIST_EF1 (0x124) = pitch + roll
        WRIST_EF2 (0x125) = -pitch + roll
      This function handles one motor at a time; call send_wrist_joints()
      instead when you have both pitch and roll values available.
    """
    arm_serial = serial_ports["arm"]["port"]
    if arm_serial is None:
        print(f"[ARM] {joint_name} ignored: arm not connected")
        return False

    if joint_name not in JOINT_TO_CAN_KEY:
        print(f"[ARM] Unknown joint: {joint_name}")
        return False

    payload = encode_arm_value(value, joint_name)
    can_key = JOINT_TO_CAN_KEY[joint_name]
    # DLC=6: cmd(1) + exponent(1) + mantissa(4)
    can_msg = f"t{arm_send_ID[can_key]}612{payload}\r"

    try:
        arm_debug_log(
            f"send:{joint_name}",
            f"[ARM TX] {joint_name}: {can_msg.strip()}",
        )
        log_frame("TX", can_msg.strip())
        await asyncio.to_thread(arm_serial.write, can_msg.encode())
        return True
    except Exception as e:
        print(f"[ARM] {joint_name} send failed: {e}")
        invalidate_arm_connection(serial_ports, f"send failure on {joint_name}", arm_serial)
        return False


_wrist_lock = asyncio.Lock()

async def send_wrist_joints(serial_ports, pitch, roll):
    """
    Send both differential wrist motor targets under one lock.

      WRIST_EF1 (0x124) = pitch + roll
      WRIST_EF2 (0x125) = -pitch + roll

    Callers check Soft Stop before starting the pair. If it activates
    during the first write, still attempt the second because the firmware
    applies each target immediately and a partial update can move both axes.
    """
    ef1 = pitch + roll
    ef2 = -pitch + roll

    arm_debug_log(
        "wrist",
        f"[ARM TX] wrist pitch={pitch} roll={roll} → EF1={ef1} EF2={ef2}",
    )

    async with _wrist_lock:
        ok1 = await send_arm_joint(serial_ports, "pitch", ef1)
        ok2 = await send_arm_joint(serial_ports, "roll", ef2)
    print(f"[WRIST] pitch={pitch} roll={roll} → EF1={ef1} EF2={ef2}")
    return ok1 and ok2
    
async def request_arm_joint_position(serial_ports, joint_name):
    """
    Send a read-position request over CAN.

    Read Servo Position Reading:
      ID      = servo address (0x12X)
      Len/DLC = 1
      Data[0] = 0x23   (actual encoder value; 0x22 would read target position)
    """
    arm_serial = serial_ports["arm"]["port"]
    if arm_serial is None:
        return False

    if joint_name not in JOINT_TO_CAN_KEY:
        print(f"[ARM] Unknown joint for read request: {joint_name}")
        return False

    can_key = JOINT_TO_CAN_KEY[joint_name]
    # command byte is 0x23
    can_msg = f"t{arm_send_ID[can_key]}123\r"

    try:
        await asyncio.to_thread(arm_serial.write, can_msg.encode())
        return True
    except Exception as e:
        print(f"[ARM] {joint_name} read request failed: {e}")
        invalidate_arm_connection(serial_ports, f"read request failure on {joint_name}", arm_serial)
        return False

def parse_receive_stop():
    print("[ARM] Received stop ACK")
    return None

def parse_arm_ack(frame_info):
    """
    ACK for set-position command

    Return ACK for 0x12:
      ID      = servo address + 0x100
      Len/DLC = 4
      Data[0] = 0x12  (echoed command byte)
      Data[1..3]      (echoed exponent + mantissa)

    echoes full frame
    """
    joint_name = RECEIVE_ID_TO_JOINT.get(frame_info["id"], "unknown")
    payload = frame_info["payload_bytes"]

    if frame_info["dlc"] == 4 and len(payload) >= 1 and payload[0] == 0x12:
        arm_debug_log(
            f"ack:{joint_name}",
            f"[ARM ACK] {joint_name}: set-position ACK -> {frame_info['frame']}",
        )
        return {
            "type": "ack",
            "joint": joint_name,
            "frame": frame_info["frame"],
        }

    print(f"[ARM RX] {joint_name}: unexpected ACK frame -> {frame_info['frame']}")
    return None


def parse_arm_position_response(frame_info):
    """
    Position reading response

    Return Servo Position Reading:
      ID      = servo address + 0x100
      Len/DLC = 4
      Data[0] = 0x23
      Data[1] = Exponent
      Data[2] = Position MSB  } 2-byte signed mantissa
      Data[3] = Position LSB  }   physical = (mantissa / 2^exponent) * full_range
    """
    joint_name = RECEIVE_ID_TO_JOINT.get(frame_info["id"], "unknown")
    payload = frame_info["payload_bytes"]

    if frame_info["dlc"] != 4 or len(payload) < 4:
        print(f"[ARM RX] {joint_name}: invalid position frame -> {frame_info['frame']}")
        return None

    if payload[0] != 0x23:
        arm_debug_log(
            f"rx_unknown:{joint_name}",
            f"[ARM RX] {joint_name}: unhandled 4-byte cmd=0x{payload[0]:02X} -> {frame_info['frame']}",
        )
        return None

    exponent     = payload[1]
    mantissa     = int.from_bytes(payload[2:4], byteorder="big", signed=True)
    fraction     = mantissa / (2 ** exponent)
    full_range   = JOINT_FULL_RANGE.get(joint_name, 360.0)
    motor_approx = round(fraction * full_range, 2)

    arm_debug_log(
        f"pos:{joint_name}",
        f"[ARM RX] {joint_name} exp={exponent} mant={mantissa} "
        f"approx={motor_approx}, frame={frame_info['frame']}",
    )

    return {
        "type": "position",
        "joint": joint_name,
        "approx": motor_approx,
        "frame": frame_info["frame"],
    }


class WristFeedback:
    """CAN replies identify only the motor, so each port can have one read in flight."""

    def __init__(self, port):
        self.port = port
        self.motors = {}
        self.pending = None
        self.deadline = None

    def read_error(self):
        """An expired read still owns any late motor replies until the pair completes."""
        if self.deadline is not None and time.monotonic() >= self.deadline:
            return "TIMEOUT"
        return "ERROR"

    def finish(self, result):
        if self.pending is not None and not self.pending.done():
            self.pending.set_result(result)
        self.pending = None
        self.deadline = None

    def receive(self, position):
        self.motors[position["joint"]] = position
        if len(self.motors) < 2:
            return []

        ef1 = self.motors.pop("pitch")
        ef2 = self.motors.pop("roll")
        pitch = round((ef1["approx"] - ef2["approx"]) / 2, 2)
        roll = round((ef1["approx"] + ef2["approx"]) / 2, 2)
        self.finish({"pitch": pitch, "roll": roll})
        return [{**ef1, "approx": pitch}, {**ef2, "approx": roll}]


def wrist_feedback_for(arm):
    wrist = arm.get("wrist_feedback")
    if wrist is None or wrist.port is not arm["port"]:
        if wrist is not None:
            wrist.finish(None)
        wrist = WristFeedback(arm["port"])
        arm["wrist_feedback"] = wrist
    return wrist


async def start_wrist_read(serial_ports, *, controller_sid=None, stop_generation=None):
    """Reserve the pair before writing and release the command lock before waiting."""
    arm = serial_ports["arm"]
    wrist = wrist_feedback_for(arm)
    async with arm_control.command_lock:
        if wrist.port is None or wrist.port is not arm["port"] or wrist.pending is not None:
            return None
        if controller_sid is not None and not arm_control.can_send_arm_commands(
            controller_sid, stop_generation
        ):
            return None

        wrist.motors.clear()
        result = asyncio.get_running_loop().create_future()
        wrist.pending = result
        for axis in WRIST_AXES:
            if arm["port"] is not wrist.port:
                return None
            if not await request_arm_joint_position(serial_ports, axis):
                return None
        if arm["port"] is not wrist.port:
            return None
        if wrist.pending is result:
            wrist.deadline = time.monotonic() + WRIST_READ_TIMEOUT_SEC
        return result


def parse_arm_data(data, serial_ports):
    """
    Route incoming CAN frame to the appropriate parser.
    """
    if not data:
        return None

    # Adapter-level responses are not CAN frames, so handle them before
    # decode_canusb_frame(), which intentionally accepts only `t...` frames.
    if data.startswith(b"\x07"):
        print("Arm CAN error: command rejected; possible transmit FIFO full")
        status_event = serial_ports["arm"]["status_event"]
        if status_event:
            status_event.set()
        return None

    if data.startswith(b"F"):
        try:
            string_data = data.decode("ascii").strip()
            if len(string_data) < 3:
                raise ValueError("response is too short")
            flags = int(string_data[1:3], 16)
        except (UnicodeDecodeError, ValueError):
            print(f"Invalid arm status response: {data!r}")
            return None

        if flags:
            print(f"Arm CAN status flags: 0x{flags:02X}")
            for bit_number, description in can_serial.status_flags.items():
                if flags & (1 << bit_number):
                    print(f"Arm CAN error bit {bit_number}: {description}")

        status_event = serial_ports["arm"]["status_event"]
        if status_event:
            status_event.set()
        return None

    frame_info = decode_canusb_frame(data)
    if frame_info is None:
        return None

    can_id = frame_info["id"]

    if can_id == arm_receive_ID["RECEIVE_STOP"]:
        return parse_receive_stop()

    if can_id in RECEIVE_ID_TO_JOINT:
        # both ACK and position are DLC=4; route by Data[0]
        if frame_info["dlc"] == 4:
            payload = frame_info["payload_bytes"]
            if payload and payload[0] == 0x12:
                return parse_arm_ack(frame_info)
            if payload and payload[0] == 0x23:
                return parse_arm_position_response(frame_info)

        print(f"[ARM RX] Unhandled servo frame -> {frame_info['frame']}")
        return None

    # Ignore unrelated CAN traffic for now
    return None

def valid_wrist_target(data):
    """Check that both motor targets stay finite through position encoding."""
    pitch, roll = data.get("pitch"), data.get("roll")
    if type(pitch) not in (int, float) or type(roll) not in (int, float):
        return False
    try:
        return all(
            math.isfinite(value / JOINT_FULL_RANGE[axis] * POSITION_SCALE)
            for axis, value in (("pitch", pitch + roll), ("roll", -pitch + roll))
        )
    except OverflowError:
        return False


def register_arm_events(sio, serial_ports):
    @sio.event
    async def armCommands(sid, data):
        """
        MANUAL TX: send all joints from one payload
        """
        stop_generation = soft_stop.stop_generation
        if not arm_control.can_send_arm_commands(sid, stop_generation):
            return "ERROR"

        async with arm_control.command_lock:
            if not arm_control.can_send_arm_commands(sid, stop_generation):
                return "ERROR"
            if serial_ports["arm"]["port"] is None:
                print(f"[{sid}] armCommands ignored: arm not connected")
                return "ERROR"

            send_wrist = should_send_wrist()
            if not isinstance(data, dict) or (send_wrist and not valid_wrist_target(data)):
                return "ERROR"

            arm_debug_log(f"manual:{sid}", f"[{sid}] armCommands payload: {data}")

            joint_order = ["track", "shoulder", "elbow", "clamp"]  # wrist handled separately

            for joint_name in joint_order:
                if not should_send_joint(joint_name):
                    continue
                if arm_control.arm_commands_paused(stop_generation):
                    return "ERROR"
                value = data.get(joint_name, 0)
                ok = await send_arm_joint(serial_ports, joint_name, value)
                if not ok:
                    return "ERROR"

            if send_wrist:
                if arm_control.arm_commands_paused(stop_generation):
                    return "ERROR"
                ok = await send_wrist_joints(serial_ports, data["pitch"], data["roll"])
                if not ok:
                    return "ERROR"

            arm_debug_log(f"manual_ok:{sid}", f"[{sid}] armCommands sent successfully")
            return "OK"

    @sio.event
    async def armJointCommand(sid, data):
        """
        AUTO TX: send only the updated joint
        Wrist updates include both pitch and roll from the current owner.
        """
        stop_generation = soft_stop.stop_generation
        if not arm_control.can_send_arm_commands(sid, stop_generation):
            return "ERROR"

        async with arm_control.command_lock:
            if not arm_control.can_send_arm_commands(sid, stop_generation):
                return "ERROR"
            if serial_ports["arm"]["port"] is None:
                print(f"[{sid}] armJointCommand ignored: arm not connected")
                return "ERROR"

            if not isinstance(data, dict):
                return "ERROR"
            joint_name = data.get("joint")
            value = data.get("value", 0)

            arm_debug_log(f"joint:{joint_name}", f"[{sid}] armJointCommand payload: {data}")

            if not should_send_joint(joint_name):
                print(f"[{sid}] armJointCommand skipped by test filter: {joint_name}")
                return "OK"

            if joint_name in WRIST_AXES:
                if not valid_wrist_target(data):
                    return "ERROR"
                ok = await send_wrist_joints(serial_ports, data["pitch"], data["roll"])
            else:
                ok = await send_arm_joint(serial_ports, joint_name, value)

            return "OK" if ok else "ERROR"

    @sio.event
    async def armReadWrist(sid):
        """Return a paired Auto TX baseline only to the requesting controller."""
        stop_generation = soft_stop.stop_generation
        if not arm_control.can_send_arm_commands(sid, stop_generation):
            return "ERROR"

        port = serial_ports["arm"]["port"]
        result = await start_wrist_read(
            serial_ports, controller_sid=sid, stop_generation=stop_generation
        )
        if result is None:
            return wrist_feedback_for(serial_ports["arm"]).read_error()

        try:
            pair = await asyncio.wait_for(result, timeout=WRIST_READ_TIMEOUT_SEC)
        except asyncio.TimeoutError:
            return "TIMEOUT"

        if port is not serial_ports["arm"]["port"] or pair is None:
            return "ERROR"
        if not arm_control.can_send_arm_commands(sid, stop_generation):
            return "ERROR"
        return pair

    @sio.event
    async def armReadPosition(sid, data):
        """
        Optional explicit read-position request from frontend or test tools
        Expects: { "joint": "elbow" }
        Either wrist axis requests a fresh pair of motor readings.
        """
        if serial_ports["arm"]["port"] is None:
            print(f"[{sid}] armReadPosition ignored: arm not connected")
            return "ERROR"

        joint_name = data.get("joint")
        if not joint_name:
            return "ERROR"

        if joint_name in WRIST_AXES:
            result = await start_wrist_read(serial_ports)
            if result is None:
                return wrist_feedback_for(serial_ports["arm"]).read_error()
            return "OK"

        ok = await request_arm_joint_position(serial_ports, joint_name)
        return "OK" if ok else "ERROR"

async def request_arm_position_loop(serial_ports):
    """
    Periodically request servo position for all enabled joints

    Sends 0x23 (Read Servo Position Reading) to each servo in round-robin
    NOTE: 
    firmware is exploring auto-push on settle — this loop may be reduced or removed once that lands
    """
    joint_order = ["track", "shoulder", "elbow", "pitch", "clamp"]

    while True:
        try:
            arm_serial = serial_ports["arm"]["port"]

            if arm_serial is None:
                await asyncio.sleep(0.1)
                continue

            for joint_name in joint_order:
                if not should_send_joint(joint_name):
                    continue

                if joint_name in WRIST_AXES:
                    await start_wrist_read(serial_ports)
                else:
                    await request_arm_joint_position(serial_ports, joint_name)
                await asyncio.sleep(0.01)

            await asyncio.sleep(0.1)

        except Exception as e:
            print(f"[ARM] position request loop error: {e}")
            invalidate_arm_connection(serial_ports, "position request loop failure", arm_serial)
            await asyncio.sleep(0.25)

async def read_arm_can_loop(serial_ports, sio):
    """
    Background task that continuously reads CAN data from the arm.
    Parses responses and emits position feedback to frontend.
    """
    while True:
        try:
            arm_serial = serial_ports["arm"]["port"]
            wrist = wrist_feedback_for(serial_ports["arm"])

            # Keep the read loop alive even when the arm is disconnected
            if arm_serial is None:
                await asyncio.sleep(0.1)
                continue

            # A finite timeout prevents an incomplete/stale response from
            # blocking all later CAN and status responses forever.
            data = await asyncio.to_thread(arm_serial.read_can, 0.5)
            if serial_ports["arm"]["port"] is not arm_serial:
                continue
            if data:
                parsed = parse_arm_data(data, serial_ports)
                if isinstance(parsed, dict) and parsed.get("type") == "position":
                    readings = wrist.receive(parsed) if parsed["joint"] in WRIST_AXES else [parsed]
                    for feedback in readings:
                        await sio.emit("armFeedback", feedback)

            # time.sleep(0.01)
            await asyncio.sleep(0.01)

        except Exception as e:
            print(f"Arm CAN thread error: {e}")
            invalidate_arm_connection(serial_ports, "read loop failure", arm_serial)
            await asyncio.sleep(0.25)


async def send_arm_status_request(serial_ports, sio):
    """Continuously query the CAN adapter and report outage state changes."""
    active_arm = None
    overload_reported = False

    while True:
        arm = serial_ports["arm"]["port"]
        if arm is None or serial_ports["arm"]["id"] == "disconnect":
            active_arm = None
            overload_reported = False
            # The arm may be connected later, so keep the monitor alive.
            await asyncio.sleep(5)
            continue

        try:
            if arm is not active_arm:
                active_arm = arm
                overload_reported = False

            status_event = serial_ports["arm"]["status_event"]
            status_event.clear()
            await asyncio.to_thread(arm.write, b"F\r")

            try:
                await asyncio.wait_for(status_event.wait(), timeout=0.25)
            except asyncio.TimeoutError:
                if not overload_reported:
                    overload_reported = True
                    print(
                        "\033[91mCAN not responding; bus full/error\033[0m"
                    )
                    await sio.emit("canoverload", "arm")
            else:
                # Emit recovery once, but continue polling because the fault can
                # return after the adapter automatically clears its buffer.
                if overload_reported:
                    overload_reported = False
                    print("\033[92mArm CAN responding again\033[0m")
                    await sio.emit("canoverloadclear", "arm")
        except Exception as e:
            # A transient serial/socket failure must not kill status monitoring.
            print(f'Read arm status flag error: {e}')

        # The CANUSB manual recommends polling status every 500-1000 ms.
        await asyncio.sleep(0.75)
