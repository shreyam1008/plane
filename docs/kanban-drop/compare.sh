#!/bin/sh
set -eu
cd "$(dirname "$0")"
ffmpeg -y -loglevel error -i baseline.gif -i candidate.gif -filter_complex '[0:v][1:v]hstack=inputs=2,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle' -loop 0 comparison.gif
ffmpeg -y -loglevel error -i comparison.gif -vf 'select=eq(n\,28),crop=1104:572:0:0' -frames:v 1 comparison-hover.png
ffmpeg -y -loglevel error -i comparison.gif -vf 'select=eq(n\,55),crop=1104:572:0:0' -frames:v 1 comparison-end.png
