#!/bin/sh
set -eu

# Use the Base Pi environment explicitly; bare `pip` can point at another project.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
VENV_DIR="$SCRIPT_DIR/.venv"

if [ ! -x "$VENV_DIR/bin/python" ]; then
    echo "Base Pi virtual environment not found. Run ./install.sh first." >&2
    exit 1
fi

"$VENV_DIR/bin/python" -m pip install -r "$SCRIPT_DIR/requirements.txt"
