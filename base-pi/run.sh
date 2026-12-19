source .venv/bin/activate
# "$@" passes in all arguments from script to the python server
# ./run.sh --offline --> python3 ./py_server.py --offline
# exec replaces this shell, so systemd stops the server directly
# -u sends prints to the log right away
exec python3 -u ./py_server.py "$@"
