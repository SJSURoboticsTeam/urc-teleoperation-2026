## Overview
This folder is a collection of the scripts running various services on the Pis.
The extensions ending in .service are systemd files. Systemd is a way of taking programs (bash/python in this case)
and converting them into autostarting services.

## To install:
### Move files ending in .sh to the regular home directory (~ which is /home/robo)
- Permissions may be required as an executable (sudo chmod +x filename.sh)
- Test them by running like ./filename.sh when in that folder
### Move files ending in .service into the systemd folder (/etc/systemd/system)
- You will likely need to run this as root with sudo
- To reload systemctl : systemctl daemon-reload
- To install after being moved: sudo systemctl enable file.service
- To start now : sudo systemctl start file.service
- To stop : sudo systemctl stop file.service
- To see logs : sudo journalctl -u file.service --reverse

## To test camera recording:
`base-pi/record-test.sh` records one camera from MediaMTX to `~/Recordings` with ffmpeg, then checks that the file plays.
It needs ffmpeg installed and MediaMTX running. Press Ctrl+C to stop recording.
For recording from the website and the hardware checklist, see `base-pi/README.md`.
- Live camera: ./record-test.sh wheels
- Test with no camera needed (uses a fake pattern): ./record-test.sh --fake wheels (don't use the name of a camera that is live)
