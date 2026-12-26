# SERVER INSTALL INSTRUCTIONS

## Dependencies Install(To Run)

For MacOS and Linux, pip packages work best with a VENV enviroment where each project has 
its own dependencies. Follow your platform below:

#### Mac/Linux

TO INSTALL RUN THE SCRIPTS BELOW (MAC/PI), in base-pi/ directory:

INSTALL: `./install.sh`  
UPDATE: `./update.sh`  
RUN: `./run.sh`  

#### Windows/Non-VENV setups

INSTALL/UPDATE: `pip install -r requirements.txt`  
RUN: `python py_server.py`  

## Fake Input

To fake data you can run the following:  
Mac/Linux: `./run.sh --offline`  
Windows: `python py_server.py --offline`

## Camera Recording

Press `REC` on a camera tile to record that camera on the Base Pi. Recordings are shared: everyone sees the same
status, and anyone can stop one.

### Setup

Recording needs ffmpeg 5 or newer. `./install.sh` installs ffmpeg if it's missing. The Pi's updater doesn't run
`install.sh`, so on a Pi that is already set up, install it once by hand:

```bash
sudo apt-get update && sudo apt-get install -y ffmpeg
ffmpeg -version
```

On a Mac, use `brew install ffmpeg`. On Windows, install ffmpeg and add it to your PATH.
The server runs without ffmpeg, but recordings will fail to start.

MediaMTX must be running on the same machine, with RTSP on port 8554.  
With `--offline`,  a test pattern is recorded instead, so you don't need MediaMTX or cameras to test it.

### Files

Recordings are saved as `~/Recordings/<camera>_<date>_<time>.mkv`, using the Pi's clock. Some file names differ from
the name on the tile: Arm / Science is `module1` and End Effector is `module2`.

Each camera uses about 1.1 GB per hour at the 2.5 Mbit/s set in `scripts/cams/cam.sh`.  
Nothing is deleted automatically, so you may copy recordings off the Pi and clear them out yourself.

To watch or download them in the browser, open **Extras → Recordings**. The server serves them at
`http://<base-pi>:4001/recordings/<file>.mp4` (add `?download` to save the file instead of playing it).

Or copy them all to your computer:

```bash
scp 'robo@192.168.1.2:Recordings/*.mkv' .
ffmpeg -i recording.mkv -c copy recording.mp4
```

### When a recording stops

- Someone presses stop.
- The last browser closes or loses connection, after a 10 second grace period. If the network drops without warning,
  the server can take up to about 45 seconds to notice before the 10 seconds start.
- The Pi has less than 2 GB of free disk space. All recordings stop, and new ones can't start.
- The camera stream is lost. It does **not** restart by itself, so press `REC FAILED` to record again.
- The server or Pi shuts down.

Video saved before the stop is kept. Changing which camera a tile shows doesn't stop a recording, so check that
camera's tile to see if it's still running.

### Troubleshooting

Hover over `REC FAILED` to see the reason. The server log has it too: `sudo journalctl -u updater.service --reverse`

| Message | Fix |
| --- | --- |
| `No such file or directory: 'ffmpeg'` | Install ffmpeg (see Setup) |
| `Connection refused` | Start MediaMTX: `sudo systemctl start mediamtx.service` |
| `404 Not Found` | That camera isn't streaming. Check its Pi |
| `ffmpeg took too long to finish` | Check that the recording plays. Its last few seconds may be missing |
| `less than 2 GB of disk space left` | Copy old recordings off the Pi, then delete them |

To test ffmpeg and MediaMTX without the server, use `scripts/base-pi/record-test.sh` (see `scripts/README.md`).

### Hardware test checklist

Run this on the real Base Pi:

Setup

- [ ] `ffmpeg -version` shows 5 or newer
- [ ] `df -h ~` shows enough free space for the planned recording time
- [ ] `date` is correct on the Pi
- [ ] `./record-test.sh wheels` in `scripts/base-pi/` records a live camera and says `Playable`

Several cameras at once

- [ ] Record one camera for 5 minutes. The file plays and its length matches the timer
- [ ] Record every camera at once for at least 10 minutes. Live video stays smooth and the status chips stay the same
- [ ] While they record, `top` shows spare CPU and driving and the antenna still respond normally
- [ ] All the files play from start to end

Dropped stream

- [ ] Unplug one camera Pi while recording. Its tile changes to `REC FAILED`, and other recordings continue
- [ ] Write down how long that took: ____ seconds
- [ ] The video from before the drop plays
- [ ] Plug it back in. Once live video returns, `REC FAILED` starts a new recording

Browsers

- [ ] Refresh the page while recording. The recording continues and the timer is still right
- [ ] Close every browser. The recording stops about 10 seconds later and plays

Low disk space

- [ ] While recording, leave only 1.5 GB free with the command below. Recordings stop and live video continues
- [ ] Pressing `REC` again shows the low disk space message
- [ ] Delete `~/fill.tmp`. Recording works again

```bash
fallocate -l $(( $(df --output=avail -B1 ~ | tail -1) - 1500000000 )) ~/fill.tmp
```

```bash
rm ~/fill.tmp
```

Shutdown

- [ ] `sudo systemctl restart updater.service` while recording. The file plays, and `ffprobe <file>` shows a duration
      (not `N/A`)
- [ ] Shut down the Base Pi from the website while recording. The file plays after it boots again
- [ ] Pull the Base Pi's power while recording. At most the last few seconds are missing

## SSH setup

### Secrets Install

create a file called .env in base-pi/
with the following:

```bash
SSH_USER=???
SSH_PASSWORD=???
```

### SSH Config

We need to make a few changes to how SSH works to connect.
Doing this by IP allows full functionality on weak encryption without endangering your computer to anything else.

ADD THIS IN YOUR `~/.ssh/config` FILE ON THE BASE-PI SERVER:

```bash
Host 192.168.1.20
    HostKeyAlgorithms +ssh-rsa
    PubkeyAcceptedAlgorithms +ssh-rsa
Host 192.168.1.25
    HostKeyAlgorithms +ssh-rsa
    PubkeyAcceptedAlgorithms +ssh-rsa
Host 192.168.5.20
    HostKeyAlgorithms +ssh-rsa
    PubkeyAcceptedAlgorithms +ssh-rsa
Host 192.168.5.25
    HostKeyAlgorithms +ssh-rsa
    PubkeyAcceptedAlgorithms +ssh-rsa
```
