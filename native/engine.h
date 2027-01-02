#pragma once
#include <windows.h>
#include <string>
#include <memory>

constexpr UINT WM_ENGINE = WM_APP+1;
struct Packet { unsigned long long session; std::wstring line; bool closed; };
struct Mailbox;
class Engine {
    std::shared_ptr<Mailbox> queue;
    HANDLE process = nullptr;
    HANDLE writer = nullptr;
public:
    ~Engine();
    Engine() = default;
    Engine(const Engine&) = delete;
    bool start(HWND target, const std::wstring& exe, wchar_t letter, unsigned long long session, unsigned parallel = 0, bool layout = false);
    bool take(Packet& packet);
    bool send(const std::wstring& message);
    void stop();
};
