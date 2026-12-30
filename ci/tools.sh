set -euo pipefail
export HOME=/tmp
out=${TOOLS_DIR:?}
cd /tmp
fetch() {
  curl -fLsS --retry 3 --retry-all-errors "$1" -o "$out/$2"
  echo "$3  $out/$2" | sha256sum -c -
}
fetch https://github.com/anomalyco/blood/releases/download/v0.0.28/blood-0.0.28-linux-x86_64.tar.gz blood.tar.gz 6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b
fetch https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/llvm-mingw-20261215-ucrt-ubuntu-22.04-x86_64.tar.xz clang.tar.xz 7f4e94c4c3a22644d55d161c15c3c0cb4aae2373a83af87e460bb8c0af7058be
cp "${SOURCE_DIR:?}"/package*.json .
npm ci --ignore-scripts --no-audit --no-fund || npm ci --ignore-scripts --no-audit --no-fund
tar cf "$out/node.tar" node_modules
python3 --version
