#!/usr/bin/env bash
# Disposable emulator-only integration APK. Not the Game Hub application.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIXTURE=$ROOT/tests/android-host-harness
: "${ANDROID_SDK_ROOT:?Use the already approved official Android SDK}"
: "${KOTLIN_COMPILER_CLASSPATH:?Classpath for the installed Kotlin 2.1.20 compiler and its dependencies}"
: "${KOTLIN_STDLIB_JAR:?Path to Kotlin 2.1.20 standard library jar}"
: "${LGH_HOST_RUNTIME_ROOT:?Explicitly approved pinned runtime staging directory}"
: "${LGH_HOST_BUNDLE_ROOT:?Compiled test host bundle directory}"
: "${TEST_OUTPUT:?New absolute disposable output directory}"
[[ $TEST_OUTPUT = /* && ! -e $TEST_OUTPUT ]] || { echo 'TEST_OUTPUT must be a new absolute directory'; exit 2; }
SDK=$ANDROID_SDK_ROOT
OUT=$TEST_OUTPUT
SRC=$ROOT/mobile/modules/expo-lan-host/android/src/main/java/com/littlegamehub/lanhost
BUILD=$SDK/build-tools/36.0.0
LLVM=$SDK/ndk/27.3.13750724/toolchains/llvm/prebuilt/linux-x86_64
export LGH_HOST_RUNTIME_ROOT LGH_HOST_BUNDLE_ROOT TEST_OUTPUT
python3 - <<'PY'
import os,pathlib,hashlib,json
runtime=pathlib.Path(os.environ['LGH_HOST_RUNTIME_ROOT']);bundle=pathlib.Path(os.environ['LGH_HOST_BUNDLE_ROOT'])/'gamehub-host'
lib=runtime/'jniLibs/x86_64/libnode.so'
assert hashlib.sha256(lib.read_bytes()).hexdigest()=='dd937abf1e501eefe0f0c39ffe8b89710a2762ca69509ea385b1e7c6135881bb','Runtime mismatch'
m=json.loads((bundle/'bundle-manifest.json').read_text());data=(bundle/'main.cjs').read_bytes()
assert m['schemaVersion']==1 and m['node']=='24.22.1' and m['bytes']==len(data) and m['sha256']==hashlib.sha256(data).hexdigest(),'Bundle mismatch'
PY
mkdir -p "$OUT"/{classes,dex,assets/gamehub-host,lib/x86_64}
cp "$LGH_HOST_BUNDLE_ROOT/gamehub-host/main.cjs" "$LGH_HOST_BUNDLE_ROOT/gamehub-host/bundle-manifest.json" "$OUT/assets/gamehub-host/"
cp "$LGH_HOST_RUNTIME_ROOT/jniLibs/x86_64/libnode.so" "$OUT/lib/x86_64/"
cp "$LLVM/sysroot/usr/lib/x86_64-linux-android/libc++_shared.so" "$OUT/lib/x86_64/"
"$LLVM/bin/x86_64-linux-android26-clang++" -std=c++17 -shared -fPIC -Wall -Wextra -Werror -Wl,-z,max-page-size=16384 "$ROOT/mobile/modules/expo-lan-host/android/src/main/cpp/host.cpp" -L"$OUT/lib/x86_64" -lnode -o "$OUT/lib/x86_64/libgamehub-host.so"
java com.sun.tools.javac.Main -source 17 -target 17 -d "$OUT/classes" "$SRC/FrameCodec.java"
java -cp "$KOTLIN_COMPILER_CLASSPATH" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 17 -classpath "$SDK/platforms/android-36/android.jar:$KOTLIN_STDLIB_JAR:$OUT/classes" -d "$OUT/classes" "$SRC/HostService.kt" "$SRC/HostNetwork.kt" "$SRC/IdentityVault.kt" "$SRC/NodeRuntime.kt" "$FIXTURE/BuildConfig.kt" "$FIXTURE/MainActivity.kt"
mapfile -t classes < <(find "$OUT/classes" -name '*.class' -print)
java -cp "$BUILD/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib "$SDK/platforms/android-36/android.jar" --output "$OUT/dex" "${classes[@]}" "$KOTLIN_STDLIB_JAR"
"$BUILD/aapt2" link -I "$SDK/platforms/android-36/android.jar" --manifest "$FIXTURE/AndroidManifest.xml" -A "$OUT/assets" -o "$OUT/unsigned.apk"
python3 - <<'PY'
from pathlib import Path
import os,zipfile
r=Path(os.environ['TEST_OUTPUT'])
with zipfile.ZipFile(r/'unsigned.apk','a',compression=zipfile.ZIP_DEFLATED) as z:
 for p in (r/'dex').glob('*.dex'):z.write(p,p.name)
 for p in (r/'lib').rglob('*.so'):z.write(p,str(p.relative_to(r)))
PY
"$BUILD/zipalign" -f -P 16 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
keytool -genkeypair -keystore "$OUT/test-only.p12" -storepass android -keypass android -alias isolated-test -keyalg RSA -keysize 2048 -validity 7 -dname 'CN=Disposable Isolated Test'
"$BUILD/apksigner" sign --ks "$OUT/test-only.p12" --ks-pass pass:android --out "$OUT/host-test-only.apk" "$OUT/aligned.apk"
"$BUILD/apksigner" verify "$OUT/host-test-only.apk"
echo "Created disposable emulator-only APK: $OUT/host-test-only.apk"
