// How something is left for the main loop of each system to run (see program_ui.hpp).
#include "program_ui.hpp"

#if defined(_WIN32)
#include <windows.h>

#include <atomic>

namespace {

void (*g_run)();
// A window that is never seen: unlike a message to the thread, one to a window also arrives while a menu is open.
std::atomic<HWND> g_window{nullptr};

LRESULT CALLBACK on_message(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
  if (message != WM_APP) return DefWindowProcW(window, message, wparam, lparam);
  g_run();
  return 0;
}

}  // namespace

void forge::start_posting(void (*run)()) {
  g_run = run;
  WNDCLASSW kind = {};
  kind.lpfnWndProc = on_message;
  kind.hInstance = GetModuleHandleW(nullptr);
  kind.lpszClassName = L"ForgeProgram";
  RegisterClassW(&kind);
  g_window = CreateWindowExW(0, kind.lpszClassName, nullptr, 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, kind.hInstance, nullptr);
}

void forge::post() { PostMessageW(g_window, WM_APP, 0, 0); }

#elif defined(__APPLE__)
#include <dispatch/dispatch.h>

static void (*g_run)();

void forge::start_posting(void (*run)()) { g_run = run; }

void forge::post() {
  dispatch_async_f(dispatch_get_main_queue(), nullptr, [](void*) { g_run(); });
}

#else
#include <glib.h>

static void (*g_run)();

void forge::start_posting(void (*run)()) { g_run = run; }

// Before drawing, which has a lower priority.
void forge::post() {
  g_idle_add_full(G_PRIORITY_DEFAULT, [](gpointer) -> gboolean {
    g_run();
    return G_SOURCE_REMOVE;
  }, nullptr, nullptr);
}
#endif
