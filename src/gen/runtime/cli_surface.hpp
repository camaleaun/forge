#pragma once

#include <cstdio>

#include "forge_app.hpp"

namespace forge_app {

// In CLI mode there is no window: setting a state prints its text.
#ifdef FORGE_SURFACE_TABLE
// In a Windows app a Surface is a table of functions (see forge_app.hpp).
struct CliSurface : Surface {
#ifdef FORGE_I18N
  CliSurface() : Surface{[](StateId, const Text& text) { std::puts(render(text).c_str()); }} {}
#else
  CliSurface() : Surface{[](StateId, const char* text) { std::puts(text); }} {}
#endif
};
#else
class CliSurface : public Surface {
 public:
#ifdef FORGE_I18N
  void set_state(StateId, const Text& text) override { std::puts(render(text).c_str()); }
#else
  void set_state(StateId, const char* text) override { std::puts(text); }
#endif
};
#endif

}  // namespace forge_app
