#!/bin/bash
# Deneme videosu (iPhone gibi: HEVC, .mov, moov sonda) ve yerel sunucu. $1: saniye
set -e
ffmpeg -v error -y -f lavfi -i "testsrc2=s=1920x1080:r=30:d=$1" -f lavfi -i "sine=440:d=$1" -vf noise=alls=40:allf=t -c:v hevc_videotoolbox -b:v 40M -tag:v hvc1 -pix_fmt yuv420p -c:a aac deneme.mov \
 || ffmpeg -v error -y -f lavfi -i "testsrc2=s=1920x1080:r=30:d=$1" -vf noise=alls=40:allf=t -c:v libx265 -preset ultrafast -x265-params log-level=error -b:v 40M -tag:v hvc1 -pix_fmt yuv420p deneme.mov
ls -la deneme.mov; ffprobe -v error -show_entries stream=codec_name,width,height -of csv=p=0 deneme.mov
# Yalnızca bu deneme makinesinde geçerli uydurma kodlar
printf 'DAVET_KODU=yerel-davet\nKASA_KODU=yerel-kasa\nIMZA_ANAHTARI=%s\n' "$(openssl rand -hex 24)" > .dev.vars
export WRANGLER_SEND_METRICS=false CI=1
nohup npx wrangler dev --port 8788 --ip 127.0.0.1 > sunucu.log 2>&1 &
for i in $(seq 1 60); do curl -s -m 2 -o /dev/null http://localhost:8788/ && break; sleep 1; done
curl -s -o /dev/null -w 'sunucu %{http_code}\n' http://localhost:8788/yerel-davet
