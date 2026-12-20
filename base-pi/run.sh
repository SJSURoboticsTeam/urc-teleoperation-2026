#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
VENV_DIR="$SCRIPT_DIR/.venv"

if [ ! -x "$VENV_DIR/bin/python" ]; then
    echo "Base Pi virtual environment not found. Run ./install.sh first." >&2
    exit 1
fi
# "$@" passes in all arguments from script to the python server
# ./run.sh --offline --> python3 ./py_server.py --offline
exec "$VENV_DIR/bin/python" "$SCRIPT_DIR/py_server.py" "$@"
