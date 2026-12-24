#!/bin/bash
# Humanoit's editor on 127.0.0.1:5848, for make_humans.mjs.
H="${KERBSIDE_HUMANOIT:-/Volumes/HP P700 1/Kerbside/humanoit-1223}"
cd "$H/src" && HUMANOIT_HOME="$H/home" exec node_modules/.bin/vite --mode petite --port 5848
