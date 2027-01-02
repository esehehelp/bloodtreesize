set -euo pipefail
export HOME=/tmp
mkdir /tmp/{src,blood,llvm,tools}
export TOOLS_DIR=/tmp/tools
bash ci/tools.sh
cp -r "${SOURCE_DIR:?}"/. /tmp/src/
cd /tmp/src
chmod -R u+w .
tar xzf "$TOOLS_DIR/blood.tar.gz" -C /tmp/blood
export PATH=/tmp/blood:$PATH
tar xf "$TOOLS_DIR/node.tar"
npm run build
npm test
cd backend
blood --version
blood pkg fetch
blood --all-errors check
blood build canopy.main --target windows-x64 --emit-ir -o /tmp/ir
blood test --engine vm
blood lint
tar xJf "$TOOLS_DIR/clang.tar.xz" -C /tmp/llvm --strip-components=1
export PATH=/tmp/llvm/bin:$PATH
cd ..
mkdir -p dist
bash ci/native.sh
x86_64-w64-mingw32-clang++ -O2 -std=c++17 -DUNICODE -D_UNICODE -D_WIN32_WINNT=0x0A00 -static -municode -Inative tests/pipe.cpp native/engine.cpp -o /tmp/src/dist/check-pipe.exe -luser32
cd /tmp/ir
x86_64-w64-mingw32-clang -Wno-override-module -O3 -flto=thin -march=x86-64-v3 *.ll -o /tmp/src/dist/canopy.exe -lws2_32 -lbcrypt -luserenv -lntdll -lsynchronization -lpsapi -lshell32
bash /tmp/src/ci/replay.sh
bash /tmp/src/ci/wine.sh
rm /tmp/src/dist/check-pipe.exe
objdump -p /tmp/src/dist/canopy.exe | grep "DLL Name:"
bash /tmp/src/ci/package.sh
