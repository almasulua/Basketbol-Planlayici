#!/bin/sh
# Uygulama simgelerini üretir (rsvg-convert gerekir: librsvg). Kullanım: sh dev/simge-uret.sh
# Çıktılar public/ altına yazılır; simge değişmedikçe yeniden çalıştırmak gerekmez.
set -e
cd "$(dirname "$0")/../public"
BALL='<g><circle cx="256" cy="256" r="150" fill="#f97316" stroke="#1f1308" stroke-width="12"/><path d="M106 256H406M256 106V406" stroke="#1f1308" stroke-width="10" fill="none"/><path d="M148 148C196 196 196 316 148 364M364 148C316 196 316 316 364 364" stroke="#1f1308" stroke-width="10" fill="none"/></g>'
T=$(mktemp -d)
rsvg-convert -w 192 -h 192 icon.svg -o icon-192.png
rsvg-convert -w 512 -h 512 icon.svg -o icon-512.png
rsvg-convert -w 96 -h 96 icon.svg -o icon-96.png
echo "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'><rect width='512' height='512' fill='#7c2d12'/><g transform='translate(56 56) scale(.78)'>$BALL</g></svg>" > "$T/mask.svg"
rsvg-convert -w 512 -h 512 "$T/mask.svg" -o icon-maskable-512.png
rsvg-convert -w 192 -h 192 "$T/mask.svg" -o icon-maskable-192.png
echo "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'><rect width='512' height='512' fill='#7c2d12'/><g transform='translate(31 31) scale(.88)'>$BALL</g></svg>" > "$T/apple.svg"
rsvg-convert -w 180 -h 180 "$T/apple.svg" -o apple-touch-icon.png
# Bildirim rozeti (Android durum çubuğu): tek renk, saydam zemin
echo "<svg xmlns='http://www.w3.org/2000/svg' viewBox='96 96 320 320'><circle cx='256' cy='256' r='150' fill='#fff'/></svg>" > "$T/badge.svg"
rsvg-convert -w 96 -h 96 -a "$T/badge.svg" -o badge-96.png
rm -rf "$T"
ls -la *.png
