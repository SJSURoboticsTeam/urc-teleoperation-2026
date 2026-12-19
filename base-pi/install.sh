# creates a virtual enviroment for python packages
python3 -m venv .venv
source .venv/bin/activate
# now install it
pip install -r requirements.txt || exit 1

# ffmpeg records the cameras. It isn't a python package, so pip can't install it
if ! command -v ffmpeg >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
        echo "Installing ffmpeg for camera recording (needs sudo)"
        sudo apt-get update && sudo apt-get install -y ffmpeg
    else
        echo "ffmpeg is missing, so camera recording won't work. On macOS: brew install ffmpeg"
    fi
fi
