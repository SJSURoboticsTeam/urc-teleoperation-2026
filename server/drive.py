import asyncio
import config
import can_serial
from drive_control import is_drive_controller
from drive_feedback import apply_parsed
from soft_stop import is_soft_stopped


drive_send_ID = {
    "SET_CHASSIS_VELOCITIES": '00C',
    "HEARTBEAT": '00E',
    "HOMING_SEQUENCE": '110',
    "GET_OFFSET": '112',
    "GET_ESTIMATED_VELOCITIES": '114',
    "CONFIG": '119',
    "SET_MAST_GIMBAL_OFFSET": '300',
}

drive_receive_ID = {
    "SET_VELOCITIES_RESPONSE": '00D',
    "HEARTBEAT_REPLY": '00F',
    "HOMING_SEQUENCE_RESPONSE": '111',
    "RETURN_OFFSET": '113',
    "RETURN_ESTIMATED_CHASSIS_VELOCITIES": '115',
    "CONFIG_ACK": '11A',
}
can_msg_count = 0


async def send_drive_command(serial_ports, x_vel, y_vel, rot_vel, module_conflicts):
    """Encode and send a chassis velocity command over CAN."""
    # 16 bit signed integer correlating to the velocity in 2^12x meters/sec
    x_vel_scaled = int(x_vel * (2 ** 12))
    y_vel_scaled = int(y_vel * (2 ** 12))

    # 16 bit signed integer correlating to the clockwise rotational velocity in 2^6x degrees/sec
    rot_vel_scaled = int(rot_vel * (2 ** 6))
    mod_conf_scaled = int(module_conflicts)

    # Convert to 16-bit signed hex
    x_vel_encoded = x_vel_scaled.to_bytes(2, 'big', signed=True).hex()
    y_vel_encoded = y_vel_scaled.to_bytes(2, 'big', signed=True).hex()
    rot_vel_encoded = rot_vel_scaled.to_bytes(2, 'big', signed=True).hex()
    mod_conf_encoded = mod_conf_scaled.to_bytes(1, 'big', signed=True).hex()

    can_msg = (
        f't{drive_send_ID["SET_CHASSIS_VELOCITIES"]}7'
        f'{x_vel_encoded}{y_vel_encoded}{rot_vel_encoded}{mod_conf_encoded}\r'
    )

    # serial_ports["drive"]["port"].write is blocking, run in thread
    await asyncio.to_thread(serial_ports["drive"]["port"].write, can_msg.encode())

    global can_msg_count
    can_msg_count += 1
    print("CAN MESSAGE NUMBER " + str(can_msg_count))

    return can_msg

# =================== Client Drive Event Handlers ====================

def register_drive_events(sio, serial_ports, drive_command_lock, drive_state=None):
    """Register the socket handlers that drive the rover over CAN.

    drive_state is optional so existing callers keep working; when given,
    accepted commands are mirrored into it for the commanded-vs-actual UI.
    """

    @sio.event
    async def driveCommands(sid, data):
        """Socket handler: send one chassis velocity command."""
        if is_soft_stopped():
            print(f'[{sid}] Ignored drive command: soft stop active')
            return
        try:
            async with drive_command_lock:
                if not is_drive_controller(sid):
                    print(f'[{sid}] Ignored drive command: not in control')
                    return

                # Recorded only once the command is accepted, and before the
                # send, which raises and is swallowed when running --offline.
                if drive_state is not None:
                    drive_state.note_command(
                        data['xVel'], data['yVel'], data['rotVel'],
                    )

                can_msg = await send_drive_command(
                    serial_ports,
                    data['xVel'],
                    data['yVel'],
                    data['rotVel'],
                    data['moduleConflicts'],
                )
            print(f'[{sid}] Drive command sent: {can_msg}')
        except Exception as e:
            # if you are testing on a computer without serial, set the bool true to help your console
            if config.silenceSerialErrors == False:
                print(f'Error in driveCommands: {e}')

    @sio.event
    async def driveHoming(sid):
        """Socket handler: start the drive homing sequence."""
        if is_soft_stopped():
            print(f'[{sid}] Ignored homing request: soft stop active')
            return
        if not is_drive_controller(sid):
            print(f'[{sid}] Ignored homing request: not in control')
            return
        try:
            can_msg = f't{drive_send_ID["HOMING_SEQUENCE"]}0\r'
            await asyncio.to_thread(serial_ports["drive"]["port"].write, can_msg.encode())
            print(f'[{sid}] Homing initiated')
        except Exception as e:
            print(f'Error in driveHoming: {e}')


# A CANUSB frame is "t", three id characters and one DLC character, then
# two hex characters for each data byte the DLC counts.
CAN_HEADER_LEN = 5


def _parse_velocities(string_data):
    """Return x, y and rotational velocity from a CANUSB velocity frame.

    Each is a big-endian signed 16-bit value in the first six data bytes,
    still fixed-point. Rotation is exactly four hex digits: a command ack
    carries a seventh byte (module_conflicts) that is not part of it.

    Returns None when the frame is shorter than its own DLC promises. A
    read that times out mid-frame returns only what arrived, and the
    missing fields would otherwise decode as zero and be published as a
    real measurement of the rover sitting still. The UART parser rejects
    short payloads the same way.
    """
    dlc = int(string_data[CAN_HEADER_LEN - 1], 16)
    if dlc < 6 or len(string_data) < CAN_HEADER_LEN + dlc * 2:
        print(f"Ignored truncated velocity frame: {string_data!r}")
        return None

    return tuple(
        int.from_bytes(bytes.fromhex(string_data[start:start + 4]), "big", signed=True)
        for start in (5, 9, 13)
    )


async def parse_drive_data(data, serial_ports):
    """Decode one CANUSB frame.

    Returns a dict the caller feeds to apply_parsed, or None for frames that
    carry no telemetry. Values stay fixed-point here.
    """
    try:
        if not data:
            return

        # CANUSB returns BELL when a command is rejected. For a transmit
        # command this commonly means the CAN transmit FIFO is full.
        if data.startswith(b"\x07"):
            print("CAN error: command rejected; possible transmit FIFO full")
            status_event = serial_ports["drive"]["status_event"]
            if status_event:
                status_event.set()
            return

        string_data = data.decode("ascii").strip()

        # Reading status flag - 8 bits of data
        if string_data.startswith("F"):
            if len(string_data) < 3:
                print(f"Invalid status response: {data!r}")
                return

            flags = int(string_data[1:3], 16)
            if flags:
                print(f"CAN status flags: 0x{flags:02X}")
                for bit_number, description in can_serial.status_flags.items():
                    if flags & (1 << bit_number):
                        print(f"CAN error bit {bit_number}: {description}")

            status_event = serial_ports["drive"]["status_event"]
            if status_event:
                status_event.set()

            return

        if len(string_data) < 5:
            return
        address = string_data[1:4]

        if address == drive_receive_ID['SET_VELOCITIES_RESPONSE']:
            parsed = _parse_velocities(string_data)
            if parsed is None:
                return
            x_vel, y_vel, rot_vel = parsed

            # Firmware sends two different replies on this id, told apart by
            # length: 7 bytes acknowledges our command by echoing it back, and
            # 6 bytes is the velocity estimate (its answer to
            # GET_ESTIMATED_VELOCITIES). Only the estimate measures anything,
            # so the echo must not be shown as the rover's actual velocity.
            if string_data[4] == "7":
                print(f"\nack x vel: {x_vel} \nack y vel: {y_vel} \nack rot vel {rot_vel}")
                return

            print(f"est x vel: {x_vel} \nest y vel: {y_vel} \nest rot vel {rot_vel}")

            # Scaled in apply_parsed().
            return {
                "type": "velocities",
                "xVel": x_vel,
                "yVel": y_vel,
                "rotVel": rot_vel,
            }
        
        elif address == drive_receive_ID['HEARTBEAT_REPLY']:
            print("Heartbeat Reply")

        elif address == drive_receive_ID['HOMING_SEQUENCE_RESPONSE']:
            print("Homing Reply")

        elif address == drive_receive_ID['RETURN_OFFSET']:
            angle_offset = int(string_data[5:13],16)
            print(f"angle offset: {angle_offset} \nmodule position: {string_data[13:15]}")

            return {
                "type": "offset",
                "modulePosition": int(string_data[13:15], 16),
                "rawAngle": angle_offset,
            }

        elif address == drive_receive_ID['RETURN_ESTIMATED_CHASSIS_VELOCITIES']:
            parsed = _parse_velocities(string_data)
            if parsed is None:
                return
            x_vel, y_vel, rot_vel = parsed

            print(f"est x vel: {x_vel} \nest y vel: {y_vel} \nest rot vel {rot_vel}")

            return {
                "type": "velocities",
                "xVel": x_vel,
                "yVel": y_vel,
                "rotVel": rot_vel,
            }
        
        # elif address == drive_receive_ID['CONFIG']:
        #     setting_data = int(string_data[5:13],16)
        #     print(f"setting data: {setting_data} \nsetting ID: {string_data[13:15]}")

    except Exception as e:
        print(f'Error parsing drive data: {e}')

async def read_drive_can_loop(serial_ports, drive_state=None):
    """Read CAN data and feed any decoded telemetry into drive_state."""
    while True:
        drive = serial_ports["drive"]["port"]
        # The task starts when the client connects, but the drive can be
        # connected later through connectDrive.
        if drive is None or serial_ports["drive"]["id"] == "disconnect":
            await asyncio.sleep(0.1)
            continue
        try:
            # read_can is blocking, so run it in a thread.
            # A finite timeout prevents one incomplete/stale response from
            # blocking all later status responses forever.
            data = await asyncio.to_thread(drive.read_can, 0.5)
            if data:
                parsed = await parse_drive_data(data, serial_ports)
                if drive_state is not None:
                    apply_parsed(drive_state, parsed)
        except Exception as e:
            print(f"Drive CAN task error: {e}")
            await asyncio.sleep(0.1)

# Then once in a while send the F command to see if there are any errors (e.g. each 500-1000mS or if you get an error back from the CAN232). 
# If you get to many errors back after sending commands to the unit, send 2-3 [CR] to empty the buffer
async def send_drive_status_request(serial_ports, sio):
    """Continuously query the CAN adapter and report outage state changes."""
    active_drive = None
    overload_reported = False

    while True:
        drive = serial_ports["drive"]["port"]
        if drive is None or serial_ports["drive"]["id"] == "disconnect":
            active_drive = None
            overload_reported = False
            # The drive may be connected later, so keep the monitor alive.
            await asyncio.sleep(5)
            continue

        try:
            if drive is not active_drive:
                active_drive = drive
                overload_reported = False

            status_event = serial_ports["drive"]["status_event"]
            status_event.clear()
            await asyncio.to_thread(drive.write, b'F\r')

            try:
                await asyncio.wait_for(status_event.wait(), timeout=0.25)
            except asyncio.TimeoutError:
                if not overload_reported:
                    overload_reported = True
                    print(
                        "\033[91mCAN not responding; bus full/error\033[0m"
                    )
                    await sio.emit("canoverload", "drive")
            else:
                # Emit recovery once, but continue polling because the fault can
                # return after the adapter automatically clears its buffer.
                if overload_reported:
                    overload_reported = False
                    print("\033[92mDrive CAN responding again\033[0m")
                    await sio.emit("canoverloadclear", "drive")
        except Exception as e:
            # A transient serial/socket failure must not kill status monitoring.
            print(f'Read drive status flag error: {e}')

        # The CANUSB manual recommends polling status every 500-1000 ms.
        await asyncio.sleep(0.75)
