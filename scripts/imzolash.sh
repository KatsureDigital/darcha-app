#!/usr/bin/env bash
# GitHub Actions: imzolanmagan APK’ni doimiy kalit bilan imzolaydi. Kalit faqat shu qadamga beriladi va oxirida o‘chiriladi.
# DARCHA_SIGNING = "parol:base64(p12)" (scripts/kalit.mjs tayyorlaydi)
set -euo pipefail
input=$1 output=$2
tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -n "${DARCHA_SIGNING:-}" ]; then
  permanent=true
  export KEY_PASSWORD="${DARCHA_SIGNING%%:*}"
  echo "::add-mask::$KEY_PASSWORD"
  printf %s "${DARCHA_SIGNING#*:}" | base64 -d > "$work/key.p12"
else
  permanent=false
  export KEY_PASSWORD=sinov-uchun
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=Sinov -keyout "$work/k.pem" -out "$work/c.pem" 2>/dev/null
  openssl pkcs12 -export -name darcha -inkey "$work/k.pem" -in "$work/c.pem" -passout env:KEY_PASSWORD -out "$work/key.p12"
fi
unset DARCHA_SIGNING

"$tools/zipalign" -P 16 -f 4 "$input" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$work/key.p12" --ks-type PKCS12 --ks-key-alias darcha --ks-pass env:KEY_PASSWORD --out "$output" "$work/aligned.apk"
print=$("$tools/apksigner" verify --print-certs "$output" | sed -n 's/^.*certificate SHA-256 digest: //p' | head -1)
echo "Sertifikat izi: $print"

if $permanent; then
  if [ "$print" != "$(tr -d '[:space:]' < imzo.sha256)" ]; then
    echo "::error title=Imzo::APK boshqa kalit bilan imzolandi, imzo.sha256 ga mos emas"
    exit 1
  fi
  echo "::notice title=Imzo::Doimiy kalit bilan imzolandi"
else
  echo "::warning title=Imzo::DARCHA_SIGNING kiritilmagan. APK bir martalik kalit bilan faqat sinaladi, reliz chiqmaydi"
fi
echo "permanent=$permanent" >> "$GITHUB_OUTPUT"
