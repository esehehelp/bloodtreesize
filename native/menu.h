#pragma once
#include <windows.h>

void cancelShellMenu();
bool forwardShellMessage(UINT msg, WPARAM w, LPARAM l, LRESULT& result);
int shellAction(HWND owner, const wchar_t* path, wchar_t action);
