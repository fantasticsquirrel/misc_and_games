#!/usr/bin/env bash
set -euo pipefail
FIXTURE=$(cd "$(dirname "$0")" && pwd)
: "${ANDROID_SDK_ROOT:?Approved installed Android SDK}"
: "${KOTLIN_COMPILER_CLASSPATH:?Installed Kotlin compiler/dependency classpath}"
: "${KOTLIN_STDLIB_JAR:?Installed Kotlin standard library jar}"
: "${LIFECYCLE_COMMON_JAR:?AndroidX lifecycle-common 2.6.2 jar}"
: "${LIFECYCLE_RUNTIME_JAR:?classes.jar from AndroidX lifecycle-runtime 2.6.2 AAR}"
: "${ARCH_CORE_COMMON_JAR:?AndroidX arch-core-common 2.2.0 jar}"
: "${ARCH_CORE_RUNTIME_JAR:?classes.jar from AndroidX arch-core-runtime 2.2.0 AAR}"
: "${HOST_ACTIVITY_GATE_SOURCE:?Actual production HostActivityGate.kt path}"
: "${TEST_OUTPUT:?New absolute disposable output directory}"
[[ $TEST_OUTPUT = /* && ! -e $TEST_OUTPUT ]] || { echo 'TEST_OUTPUT must be a new absolute directory';exit 2; }
SDK=$ANDROID_SDK_ROOT;OUT=$TEST_OUTPUT;BT=$SDK/build-tools/36.0.0
mkdir -p "$OUT"/{classes,dex}
DEPS=("$LIFECYCLE_COMMON_JAR" "$LIFECYCLE_RUNTIME_JAR" "$ARCH_CORE_COMMON_JAR" "$ARCH_CORE_RUNTIME_JAR" "$KOTLIN_STDLIB_JAR")
CP=$(IFS=:;echo "${DEPS[*]}")
java -cp "$KOTLIN_COMPILER_CLASSPATH" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 17 -classpath "$SDK/platforms/android-36/android.jar:$CP" -d "$OUT/classes" "$HOST_ACTIVITY_GATE_SOURCE"
java com.sun.tools.javac.Main -source 17 -target 17 -classpath "$SDK/platforms/android-36/android.jar:$CP:$OUT/classes" -d "$OUT/classes" "$FIXTURE/MainActivity.java"
mapfile -t classes < <(find "$OUT/classes" -name '*.class')
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib "$SDK/platforms/android-36/android.jar" --output "$OUT/dex" "${classes[@]}" "${DEPS[@]}"
"$BT/aapt2" link -I "$SDK/platforms/android-36/android.jar" --manifest "$FIXTURE/AndroidManifest.xml" -o "$OUT/unsigned.apk"
export TEST_OUTPUT
python3 - <<'PY'
import os,pathlib,zipfile
p=pathlib.Path(os.environ['TEST_OUTPUT'])
with zipfile.ZipFile(p/'unsigned.apk','a',compression=zipfile.ZIP_DEFLATED) as z:z.write(p/'dex/classes.dex','classes.dex')
PY
"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
keytool -genkeypair -keystore "$OUT/test-only.p12" -storepass android -keypass android -alias isolated-test -keyalg RSA -keysize 2048 -validity 7 -dname 'CN=Disposable Modal Regression'
"$BT/apksigner" sign --ks "$OUT/test-only.p12" --ks-pass pass:android --out "$OUT/modal-proof.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$OUT/modal-proof.apk"
