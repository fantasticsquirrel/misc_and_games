# Android host runtime provenance and source

## Exact inputs

- Runtime: full (not lite) `fogtape/nodejs-mobile` **24.22.1-0**.
- [Release and binary archive](https://github.com/fogtape/nodejs-mobile/releases/tag/v24.22.1-0).
- Archive SHA-256: `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`.
- Annotated tag object: `421dd797441369a6911989a3d9c3d94a718a4678`.
- Materialized source commit: `b5bcc8d8e70f055333cd5efc317e3eb55bf0c9a5`.
- Recipe commit: `d4aedf536d035bf4eeab7a7a6e18b73d154d0ea5`.
- Source tree reported by tag: `59a1f9b50b39080936dc0e78838b3945da83d8e0`.
- NDK for the app's JNI/shared C++ runtime: r27d (`27.3.13750724`).

The tag is **unsigned**. Pinned hashes establish which downloaded files are
used, not publisher authentication or proof that binaries reproduce from
source. We have not independently rebuilt libnode or demonstrated bit-for-bit
reproducibility. Upstream release metadata links the binary to this tag; that
link is not a cryptographic source-to-binary attestation.

## Notices shipped in the APK

`assets/third-party/nodejs-mobile/` contains:

- `LICENSE.nodejs-mobile.txt`: the complete upstream root LICENSE, unchanged,
  from the materialized source commit above; it includes Node, V8, OpenSSL,
  ICU, libuv, zlib, Brotli and the other aggregated dependency notices.
- `SQLITE-NOTICE.txt`: copyright disclaimer from that commit's SQLite header.
- `NOTICE.android-ndk.txt` and `NOTICE.android-ndk-toolchain.txt`: complete,
  unmodified notices from the official NDK r27d distribution, including
  libc++ and compiler runtime notices. They intentionally overinclude
  toolchain components rather than deleting potentially relevant terms.
- `PROVENANCE.json`: exact per-ABI libnode hashes, source identifiers and
  SHA-256 hashes of the included notice files.

The source copies are in the native module's `android/src/main/assets/` tree.
Use `unzip -l application.apk` to verify packaging and `unzip -p` to read them.
The runtime archive itself did not contain a LICENSE file. This supplies
its exact tagged source's complete aggregate notice, not a claim of an
independent legal audit or a complete application-wide dependency inventory.

## Retrieve the source and reproduce the build procedure

On Linux, obtain the pinned materialized tree (not the moving default branch):

```sh
git clone https://github.com/fogtape/nodejs-mobile.git
cd nodejs-mobile
git checkout --detach b5bcc8d8e70f055333cd5efc317e3eb55bf0c9a5
git rev-parse HEAD
```

The source may also be downloaded at
https://github.com/fogtape/nodejs-mobile/archive/b5bcc8d8e70f055333cd5efc317e3eb55bf0c9a5.tar.gz.
The exact recipe/build documentation is
https://github.com/fogtape/nodejs-mobile/blob/d4aedf536d035bf4eeab7a7a6e18b73d154d0ea5/docs/BUILDING.md
and CI workflow is
https://github.com/fogtape/nodejs-mobile/blob/d4aedf536d035bf4eeab7a7a6e18b73d154d0ea5/.github/workflows/build.yml.

The documented prerequisites are Linux build-essential, git, gcc-multilib,
g++-multilib, Python 3.13 (3.12 also documented), setuptools and official NDK
r27d. Read and accept applicable SDK terms before installing Android tools.
With those prerequisites, from the pinned source tree:

```sh
python3.13 -m venv .venv
. .venv/bin/activate
pip install setuptools
NODEJS_MOBILE_FLAVOR=full ./tools/android_build.sh "$ANDROID_NDK_HOME" 24 arm64
# Output: out_android/arm64-v8a/libnode.so
```

Omit the final architecture to build all three; upstream's ABI names for the
argument are `arm`, `arm64`, `x86_64`. The pinned CI recipe records additional
environment/cache/linker settings; consult it for reproducing its procedure.
The commands above are source-build instructions, not a claim that an
independent local build matches the published binary bytes.

Game Hub validates the known binary SHA-256 values before packaging. A
locally rebuilt or upgraded binary will need a deliberate provenance/hash
review and gate update; do not silently substitute it for the pinned runtime.
