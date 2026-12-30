#!/usr/bin/env bash
# Downloads the local keyword-spotting model (~33 MB) from the official sherpa-onnx release.
set -euo pipefail
cd "$(dirname "$0")/.."
name=sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20
sha256=68447f4fbc67e70eee3a93961f36e81e98f47aef73ce7e7ca00885c6cd3616a6
mkdir -p models
if [ -f "models/$name/tokens.txt" ]; then echo "Model already downloaded."; exit 0; fi
curl -fL --retry 3 -o models/kws.tar.bz2 \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/$name.tar.bz2"
if command -v sha256sum >/dev/null; then sum=$(sha256sum models/kws.tar.bz2); else sum=$(shasum -a 256 models/kws.tar.bz2); fi
[ "${sum%% *}" = "$sha256" ] || { echo "Download does not match the expected checksum."; rm models/kws.tar.bz2; exit 1; }
tar -xjf models/kws.tar.bz2 -C models
rm models/kws.tar.bz2
echo "Model ready in models/$name"
