#!/bin/bash
# Gelen dosyaların özetini seçilen dosyayla karşılaştırır.
L=http://localhost:8788
C=$(curl -s -m 10 -D - -o /dev/null $L/kasa/yerel-kasa | tr -d '\r' | grep -i '^set-cookie' | sed -E 's/.*(__Host-kasa=[^;]+).*/\1/')
shasum -a 256 deneme.mov
curl -s -m 10 -H "cookie: $C" $L/kasa/liste; echo
for K in $(curl -s -m 10 -H "cookie: $C" $L/kasa/liste | grep -oE '"k":"[^"]+' | cut -d'"' -f4); do
  curl -s -H "cookie: $C" "$L/kasa/dosya/$K" -o gelen.bin; shasum -a 256 gelen.bin; ffprobe -v error -show_entries stream=codec_name,width,height -of csv=p=0 gelen.bin
done
