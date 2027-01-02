#include "engine.h"
#include <thread>
#include <vector>
#include <mutex>
#include <deque>

// Only a wake-up signal crosses the window-message boundary, never pointers.
struct Mailbox {
    std::mutex lock;
    std::deque<Packet> messages;
    void post(HWND target, Packet p) {
        std::lock_guard<std::mutex> guard(lock);
        messages.push_back(std::move(p));
        PostMessageW(target,WM_ENGINE,0,0);
    }
};
bool Engine::take(Packet& p) {
    if (!queue) return false;
    std::lock_guard<std::mutex> guard(queue->lock);
    if (queue->messages.empty()) return false;
    p = std::move(queue->messages.front());
    queue->messages.pop_front();
    return true;
}

namespace {
struct Handle {
    HANDLE value = nullptr;
    ~Handle() { if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value); }
    HANDLE take() { auto h = value; value = nullptr; return h; }
};

// Drain stdout independently of the UI thread, even inside a native menu loop.
void readPipe(HWND target, HANDLE read, unsigned long long session, std::shared_ptr<Mailbox> queue) {
    Handle pipe{read};
    std::string pending;
    char bytes[65536];
    DWORD n = 0;
    while (ReadFile(read, bytes, sizeof(bytes), &n, nullptr) && n) {
        pending.append(bytes,n);
        if (pending.size() > 8*1024*1024) break;
        size_t start = 0, pos;
        while ((pos = pending.find('\n', start)) != std::string::npos) {
            const auto s = pending.data()+start;
            int len = static_cast<int>(pos-start);
            if (len && s[len-1] == '\r') --len;
            start = pos+1;
            int units = MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s,len,nullptr,0);
            if (!units) continue;
            std::wstring line(units,L'\0');
            MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s,len,line.data(),units);
            queue->post(target,{session,std::move(line),false});
        }
        pending.erase(0,start);
    }
    queue->post(target,{session,{},true});
}
}

Engine::~Engine() { stop(); }
void Engine::stop() {
    queue.reset();
    if (writer) CloseHandle(writer);
    if (process) {
        if (WaitForSingleObject(process,0) == WAIT_TIMEOUT) TerminateProcess(process,1);
        CloseHandle(process);
    }
    writer = process = nullptr;
}

bool Engine::send(const std::wstring& message) {
    if (!writer || message.empty() || message.size() > 2048) return false;
    // Never send a renderer-supplied path, newline or arbitrary verb.
    const bool tagged = message.size() >= 2 && message[1] == L' ' &&
        (message[0] == L'w' || message[0] == L's' || message[0] == L'q' || message[0] == L'h');
    const auto start = tagged ? 2u : 0u;
    if (message.find_first_not_of(L"0123456789 ",start) != std::wstring::npos) return false;
    std::string line(message.begin(),message.end());
    line.push_back('\n');
    DWORD n = 0;
    return WriteFile(writer,line.data(),static_cast<DWORD>(line.size()),&n,nullptr) && n == line.size();
}

bool Engine::start(HWND target, const std::wstring& exe, wchar_t letter, unsigned long long session, unsigned parallel, bool layout) {
    if (parallel > 64) return false;
    stop();
    SECURITY_ATTRIBUTES sa{sizeof(sa),nullptr,TRUE};
    Handle input, output, read, write, errors;
    if (!CreatePipe(&input.value,&write.value,&sa,65536) ||
        !CreatePipe(&read.value,&output.value,&sa,262144)) return false;
    errors.value = CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_WRITE|FILE_SHARE_READ,&sa,OPEN_EXISTING,0,nullptr);
    if (errors.value == INVALID_HANDLE_VALUE) return false;
    STARTUPINFOEXW si{};
    si.StartupInfo.cb = sizeof(si);
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = input.value;
    si.StartupInfo.hStdOutput = output.value;
    si.StartupInfo.hStdError = errors.value;
    HANDLE handles[] = {input.value,output.value,errors.value};
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(nullptr,1,0,&size);
    std::vector<BYTE> attrs(size);
    si.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attrs.data());
    if (!InitializeProcThreadAttributeList(si.lpAttributeList,1,0,&size)) return false;
    PROCESS_INFORMATION pi{};
    std::wstring cmd = L"\"" + exe + L"\" ";
    if (letter) {
        cmd += L"scan ";
        cmd += letter;
        if (parallel) cmd += L" " + std::to_wstring(parallel);
        if (layout) cmd += L" --layout";
    } else cmd += L"drives";
    const bool ok = UpdateProcThreadAttribute(si.lpAttributeList,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
        handles,sizeof(handles),nullptr,nullptr) && CreateProcessW(exe.c_str(),cmd.data(),nullptr,nullptr,TRUE,
        CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,nullptr,nullptr,&si.StartupInfo,&pi);
    DeleteProcThreadAttributeList(si.lpAttributeList);
    if (!ok) return false;
    CloseHandle(pi.hThread);
    process = pi.hProcess;
    writer = write.take();
    queue = std::make_shared<Mailbox>();
    std::thread(readPipe,target,read.take(),session,queue).detach();
    return true;
}
