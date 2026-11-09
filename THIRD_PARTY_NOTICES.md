# Third-party notices

## chess.js 1.4.0

https://github.com/jhlywa/chess.js/ — BSD-2-Clause.

Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.

## Azgaar Fantasy Map Generator 1.114.1 / runtime 1.114.2

https://github.com/fantasticsquirrel/EDURPG at pinned commit
`df28d5bc781614ec97fa6165337239b2ec011966` — MIT.

Shattered Reaches includes generated derivative geography from the pinned
Azgaar Fantasy Map Generator source. No upstream runtime source is bundled in
the application. Reproduction provenance is in
`authoring/capture-globe-azgaar/NOTICE.md`; the complete pinned license is in
`authoring/capture-globe-azgaar/LICENSE-AZGAAAR-FMG.txt`.

MIT License

Copyright 2017-2024 Max Haniyeu (Azgaar), azgaar.fmg@yandex.com

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Expo Camera 56.0.8

https://github.com/expo/expo/tree/main/packages/expo-camera — MIT.

Used for the explicitly opened Android QR scanner. The native implementation uses Android CameraX and bundled Google ML Kit Barcode Scanning 17.3.0. Google states that camera inputs and decoded outputs stay on-device; the SDK may send performance/utilization metrics and contact Google for updates or compatibility information. See https://developers.google.com/ml-kit/terms. The application does not record camera images or audio, or upload camera inputs or decoded QR credentials to Google or other third parties. After explicit confirmation, the one-time pairing credential is sent only to the selected certificate-pinned LAN host. This is not a claim that the SDK has no telemetry.

The MIT License (MIT)

Copyright (c) 2015-present 650 Industries, Inc. (aka Expo)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Expo Screen Orientation 56.0.5

https://github.com/expo/expo/tree/main/packages/expo-screen-orientation — MIT.

Used to request and restore native screen-orientation locks while watching a network Battleship match. It adds no remote service or runtime network request.

The MIT License (MIT)

Copyright (c) 2015-present 650 Industries, Inc. (aka Expo)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Ubuntu QR encoder dependency

The graphical host depends on Ubuntu’s `python3-qrcode` (7.4.2 or newer) package to generate QR matrices locally. It is installed and licensed as an Ubuntu dependency, not fetched from a QR web service or vendored in this repository. Its installed notices are in `/usr/share/doc/python3-qrcode/copyright`; upstream: https://github.com/lincolnloop/python-qrcode (BSD-3-Clause, with its upstream notices).

## toqr 0.1.1

Local Android-host QR encoding. https://github.com/kitten/toqr — MIT.

MIT License

Copyright (c) Phil Pluckthun,
Copyright (c) 650 Industries, Inc. (aka Expo),

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## Android-host test tooling

`esbuild` 0.28.2 and `zxing-wasm` 3.1.6 are MIT-licensed development dependencies used for isolated test compilation and independent QR decoding. Their complete package licenses remain in the installed packages. They are not downloaded at app runtime.

An enabled embedded Node runtime requires the matching Node and bundled third-party notices to accompany any future distribution. The prerelease runtime is not vendored in this source tree. See `mobile/modules/expo-lan-host/README.md` for the pinned candidate and verification boundary.

## Android embedded host: nodejs-mobile 24.22.1-0

The Android host embeds the full Node.js mobile runtime from
[fogtape/nodejs-mobile](https://github.com/fogtape/nodejs-mobile/releases/tag/v24.22.1-0).
Node.js is MIT-licensed and contains components under additional licenses.
The complete, unmodified upstream `LICENSE`, including bundled dependency
notices, is included at
`mobile/modules/expo-lan-host/android/src/main/assets/third-party/nodejs-mobile/LICENSE.nodejs-mobile.txt`.
The adjacent SQLite notice preserves its source's copyright disclaimer.
The Android NDK r27d `NOTICE` and `NOTICE.toolchain` are included unchanged
for the shared C++ runtime and toolchain runtime code; these broad notices
also cover components not necessarily present in this application.

These files and `PROVENANCE.json` are packaged inside the APK under
`assets/third-party/nodejs-mobile/`. The original runtime archive omitted
license files; the Node notices here are retrieved from its exact source tag.
See [source provenance and rebuild instructions](docs/android-host-runtime-provenance.md).
This section concerns the embedded native host runtime, not a complete
inventory of every npm/Expo dependency used by the application.
