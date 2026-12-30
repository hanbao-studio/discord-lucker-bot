#!/usr/bin/env bash
# Downloads the local keyword-spotting model (~18 MB) from the official sherpa-onnx release.
set -euo pipefail
cd "$(dirname "$0")/.."
name=sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01
mkdir -p models
if [ -f "models/$name/tokens.txt" ]; then echo "Model already downloaded."; exit 0; fi
curl -fL --retry 3 -o models/kws.tar.bz2 \
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/$name.tar.bz2"
tar -xjf models/kws.tar.bz2 -C models
rm models/kws.tar.bz2
echo "Model ready in models/$name"
