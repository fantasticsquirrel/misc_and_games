#!/usr/bin/env bash
set -euo pipefail
: "${ANDROID_SDK_ROOT:?}"
: "${TEST_OUTPUT:?}"
: "${TEST_EMULATOR_SERIAL:?An already booted isolated emulator}"
[[ $TEST_EMULATOR_SERIAL =~ ^emulator-[0-9]+$ ]] || { echo 'Physical-device installation is unsupported';exit 2; }
ADB=$ANDROID_SDK_ROOT/platform-tools/adb
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell getprop sys.boot_completed | grep -q 1
"$ADB" -s "$TEST_EMULATOR_SERIAL" install -r -t "$TEST_OUTPUT/modal-proof.apk"
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell am force-stop com.littlegamehub.modalproof
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell run-as com.littlegamehub.modalproof rm -f files/result.txt
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell am start -n com.littlegamehub.modalproof/.MainActivity
for ((i=0;i<24;i++));do
 "$ADB" -s "$TEST_EMULATOR_SERIAL" shell run-as com.littlegamehub.modalproof cat files/result.txt > "$TEST_OUTPUT/device-result.txt" 2>/dev/null || true
 if grep -qE '^PASS|^FAIL' "$TEST_OUTPUT/device-result.txt";then break;fi
 sleep 5
done
cat "$TEST_OUTPUT/device-result.txt"
"$ADB" -s "$TEST_EMULATOR_SERIAL" logcat -d -s MODAL_PROOF:I AndroidRuntime:E > "$TEST_OUTPUT/device-logcat.txt"
grep -q '^PASS actual production lifecycle gate' "$TEST_OUTPUT/device-result.txt"
