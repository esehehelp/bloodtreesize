# Staging-only Win64 binary. It reads length-prefixed synthetic API buffers
# in lieu of DeviceIoControl; never copy it to the distribution directory.
set -euo pipefail
cp -r /tmp/src/backend /tmp/replay
cp /tmp/src/tests/replay.blood /tmp/replay/layout_io.blood
cd /tmp/replay
sed -i 's/"DeviceIoControl"/"ReadFile"/' package.blood
blood build canopy.main --target windows-x64 --emit-ir -o /tmp/replay-ir
cd /tmp/replay-ir
x86_64-w64-mingw32-clang -Wno-override-module -O3 -flto=thin -march=x86-64-v3 *.ll -o /tmp/layout-replay.exe -lws2_32 -lbcrypt -luserenv -lntdll -lsynchronization -lpsapi -lshell32
