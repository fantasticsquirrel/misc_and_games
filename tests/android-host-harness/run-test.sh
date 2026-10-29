#!/usr/bin/env bash
set -euo pipefail
: "${ANDROID_SDK_ROOT:?}"
: "${TEST_OUTPUT:?}"
: "${TEST_EMULATOR_SERIAL:?An already booted isolated emulator, e.g. emulator-5554}"
[[ $TEST_EMULATOR_SERIAL =~ ^emulator-[0-9]+$ ]] || { echo 'Physical device installation is intentionally unsupported';exit 2; }
ADB=$ANDROID_SDK_ROOT/platform-tools/adb
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell getprop sys.boot_completed | grep -q 1
"$ADB" -s "$TEST_EMULATOR_SERIAL" install -r -t "$TEST_OUTPUT/host-test-only.apk"
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell am force-stop com.littlegamehub.lanhosttest
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell run-as com.littlegamehub.lanhosttest rm -f files/result.txt
"$ADB" -s "$TEST_EMULATOR_SERIAL" shell am start -n com.littlegamehub.lanhosttest/com.littlegamehub.lanhost.MainActivity
for ((i=0;i<36;i++));do
 "$ADB" -s "$TEST_EMULATOR_SERIAL" shell run-as com.littlegamehub.lanhosttest cat files/result.txt > "$TEST_OUTPUT/device-result.txt" 2>/dev/null || true
 if grep -qE 'PASS native service|ERROR' "$TEST_OUTPUT/device-result.txt";then break;fi
 sleep 5
done
cat "$TEST_OUTPUT/device-result.txt"
"$ADB" -s "$TEST_EMULATOR_SERIAL" logcat -d -s LGH_NATIVE_TEST:I AndroidRuntime:E > "$TEST_OUTPUT/device-logcat.txt"
grep -q 'PASS AtomicFile' "$TEST_OUTPUT/device-result.txt"
grep -q 'PASS native service start/status/list/stop/restart/stop' "$TEST_OUTPUT/device-result.txt"
