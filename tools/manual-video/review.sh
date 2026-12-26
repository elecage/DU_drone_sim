#!/bin/bash
# 시험 실행(--dry) 화면을 한 장으로 모은다: review.sh <폴더>
cd "$1" || exit 1
n=$(ls shot*.jpg | wc -l)
ffmpeg -v error -y -framerate 1 -pattern_type glob -i 'shot*.jpg' -vf "scale=800:-1,tile=3x$(((n + 2) / 3))" -frames:v 1 sheet.jpg
