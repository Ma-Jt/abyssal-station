#!/bin/bash
cd "$(dirname "$0")"
PORT=8892
(sleep 1 && open "http://127.0.0.1:$PORT") &
python3 -m http.server "$PORT" --bind 127.0.0.1
