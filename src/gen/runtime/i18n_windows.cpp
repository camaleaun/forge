// The Windows platform adapter of the language loader: the registry for settings, Win32 for folders and threads. The
// logic is in i18n_common.cpp. The app manifest sets the UTF-8 code page, so the narrow functions take UTF-8.
#include <windows.h>

#include <cstdlib>
#include <string>
#include <vector>

#include "i18n_loader.hpp"
#include "i18n_platform.hpp"

namespace forge_app::platform {
namespace {

// HKEY_CURRENT_USER\Software\<APP_ID>: the values "language" and "download".
std::string settings_key() { return std::string("Software\\") + APP_ID; }

struct Task {
  void (*work)(void*);
  void (*done)(void*);
  void* context;
};

// A window that is never shown carries work to the UI thread; it lives as long as the program.
HWND g_mailbox = nullptr;
constexpr UINT kRun = WM_APP;

LRESULT CALLBACK mailbox_procedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
  if (message != kRun) return DefWindowProcA(window, message, wparam, lparam);
  Task* task = reinterpret_cast<Task*>(lparam);
  task->done(task->context);
  delete task;
  return 0;
}

// On the UI thread, before the first worker starts.
void open_mailbox() {
  if (g_mailbox) return;
  WNDCLASSEXA type = {};
  type.cbSize = sizeof(type);
  type.lpfnWndProc = mailbox_procedure;
  type.hInstance = GetModuleHandleA(nullptr);
  type.lpszClassName = "forge-mailbox";
  RegisterClassExA(&type);
  g_mailbox = CreateWindowExA(0, type.lpszClassName, "", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, type.hInstance, nullptr);
}

DWORD WINAPI thread_main(void* data) {
  Task* task = static_cast<Task*>(data);
  task->work(task->context);
  if (!PostMessageA(g_mailbox, kRun, 0, reinterpret_cast<LPARAM>(task))) delete task;  // the app is closing
  return 0;
}

}  // namespace

bool read_setting(const char* key, std::string& value) {
  char buffer[256];
  DWORD size = sizeof buffer;
  if (RegGetValueA(HKEY_CURRENT_USER, settings_key().c_str(), key, RRF_RT_REG_SZ, nullptr, buffer, &size) != ERROR_SUCCESS) return false;
  value = buffer;
  return true;
}

void write_setting(const char* key, const std::string& value) {
  if (value.empty()) RegDeleteKeyValueA(HKEY_CURRENT_USER, settings_key().c_str(), key);
  else RegSetKeyValueA(HKEY_CURRENT_USER, settings_key().c_str(), key, REG_SZ, value.c_str(), static_cast<DWORD>(value.size() + 1));
}

std::vector<std::string> system_languages() {
  std::vector<std::string> out;
  ULONG count = 0, size = 0;
  if (!GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &count, nullptr, &size)) return out;
  std::wstring names(size, L'\0');  // "pt-BR\0en-US\0\0"
  if (!GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &count, names.data(), &size)) return out;
  std::string name;
  for (const wchar_t c : names) {
    if (c != L'\0') name += static_cast<char>(c);  // language tags are ASCII
    else if (!name.empty()) {
      out.push_back(name);
      name.clear();
    }
  }
  return out;
}

std::string cache_base() {
  const char* local = std::getenv("LOCALAPPDATA");
  return std::string(local ? local : ".") + "\\" + APP_ID + "\\lang";
}

void post_to_main(void (*fn)(void*), void* context) {
  Task* task = new Task{nullptr, fn, context};
  if (!PostMessageA(g_mailbox, kRun, 0, reinterpret_cast<LPARAM>(task))) delete task;
}

void run_in_background(void (*work)(void*), void (*done)(void*), void* context) {
  open_mailbox();
  Task* task = new Task{work, done, context};
  if (const HANDLE thread = CreateThread(nullptr, 0, thread_main, task, 0, nullptr)) CloseHandle(thread);
  else thread_main(task);
}

}  // namespace forge_app::platform
