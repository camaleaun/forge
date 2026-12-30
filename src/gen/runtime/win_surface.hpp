// The Surface of a generated Windows app: the states, texts and languages of the app shown in a forge::win::Window.
#pragma once
#include <cstddef>

#include "forge_app.hpp"
#include "win_ui.hpp"
#if FORGE_HAS_LINK
#include <shellapi.h>  // ShellExecuteA: <windows.h> leaves it out with WIN32_LEAN_AND_MEAN
#endif
#ifdef FORGE_I18N
#include <string>
#include <vector>
#endif

namespace forge_app {

class WinSurface : public Surface {
 public:
  explicit WinSurface(forge::win::Window& window) : window_(window) {}

#ifdef FORGE_I18N
  // A widget whose text is a fixed message, or follows a state. Without a widget: the window title.
  void bind_text(forge::win::Widget* widget, const Text& text) { bound_.push_back({widget, -1, text}); }
  void bind_state(StateId state, forge::win::Widget* widget) { bound_.push_back({widget, static_cast<int>(state), Text()}); }
#if FORGE_HAS_SELECT
  void add_language(forge::win::Widget* select, const char* value, const Text& name) {
    if (dropdowns_.empty() || dropdowns_.back().widget != select) dropdowns_.push_back({select, {}});
    dropdowns_.back().choices.push_back({value, name});
  }
#endif
#if FORGE_HAS_MENU
  // An item of the Language menu; "" follows the system.
  void add_menu_language(const char* value, const Text& name) { menu_.push_back({value, name}); }
#endif
  // A bar that shows the language download (hidden until one runs), and a button that waits for it.
  void add_download_bar(forge::win::Widget* bar) {
    bars_.push_back(bar);
    window_.set_visible(bar, false);
  }
  void add_waiting_button(forge::win::Widget* button) { waiting_.push_back(button); }
  // when="language-failed": hidden until the download of the chosen language fails.
  void add_failed_view(forge::win::Widget* view) {
    failed_.push_back(view);
    window_.set_visible(view, false);
  }
  // when="language-downloading": shown while a pack is being fetched.
  void add_downloading_view(forge::win::Widget* view) {
    fetching_.push_back(view);
    window_.set_visible(view, false);
  }

  void set_state(StateId id, const Text& text) override {
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = text;
    refresh_all();
  }

  // Renders every text again: before the window opens, when a state changes and when the language changes.
  void refresh_all() {
#ifdef FORGE_RTL
    window_.set_rtl(active_rtl());
#endif
    for (const Bound& bound : bound_) {
      const std::size_t state = static_cast<std::size_t>(bound.state);
      const Text text = bound.state < 0 ? bound.text : state < states_.size() ? states_[state] : Text();
#ifdef FORGE_MNEMONICS
      if (bound.widget && bound.widget->kind == forge::win::Kind::Button) {  // Alt and the underlined letter
        bound.widget->mnemonics = true;
        window_.set_text(bound.widget, render_marked(text).c_str());
        continue;
      }
#endif
      const std::string value = render(text);
      if (bound.widget) window_.set_text(bound.widget, value.c_str());
      else window_.set_title(value.c_str());
    }
#if FORGE_HAS_SELECT
    const std::string active = active_language();
    for (const Dropdown& dropdown : dropdowns_) {
      std::vector<std::string> names;
      int selected = 0;
      for (const Choice& choice : dropdown.choices) {
        if (choice.value == active) selected = static_cast<int>(names.size());
        names.push_back(name_of(choice));
      }
      std::vector<const char*> shown;
      for (const std::string& name : names) shown.push_back(name.c_str());
      window_.set_choices(dropdown.widget, shown.data(), static_cast<int>(shown.size()), selected);
    }
#endif
#if FORGE_HAS_MENU
    if (!menu_.empty()) {
      const std::string stored = stored_language();
      std::vector<std::string> names;
      for (const Choice& choice : menu_) names.push_back(name_of(choice));
      std::vector<forge::win::MenuEntry> entries;
      for (std::size_t i = 0; i < menu_.size(); ++i)
        entries.push_back({names[i].c_str(), menu_[i].value == stored, menu_[i].value.empty() || !language_offline(menu_[i].value)});
      window_.set_menu(render(Text::tr("Language")).c_str(), entries.data(), static_cast<int>(entries.size()));
    }
#endif
    const bool downloading = download_active();
    for (forge::win::Widget* bar : bars_) {
      window_.set_visible(bar, downloading);
#if FORGE_HAS_PROGRESS
      if (downloading) window_.set_fraction(bar, download_progress(""));
#endif
    }
    for (forge::win::Widget* button : waiting_) window_.set_enabled(button, !downloading);
    for (forge::win::Widget* view : failed_) window_.set_visible(view, download_failed());
    for (forge::win::Widget* view : fetching_) window_.set_visible(view, downloading);
  }

#if FORGE_HAS_MENU
  void menu_selected(int index) { choose_language(menu_[static_cast<std::size_t>(index)].value); }
#endif

#if FORGE_HAS_SELECT
  // The user picked a language: an offline one goes back to the active one.
  void language_selected(const forge::win::Widget* select, int index) {
    for (const Dropdown& dropdown : dropdowns_) {
      if (dropdown.widget != select || index < 0 || index >= static_cast<int>(dropdown.choices.size())) continue;
      const std::string value = dropdown.choices[static_cast<std::size_t>(index)].value;
      if (language_offline(value)) refresh_all();
      else choose_language(value);
      return;
    }
  }
#endif
#else
  void bind_state(StateId state, forge::win::Widget* widget) { widget->state = static_cast<int>(state); }
  void set_state(StateId id, const char* text) override { window_.set_state_text(static_cast<int>(id), text); }
#endif

  // They override the functions of Surface that the app uses; without steps they do nothing.
  void go_next() { window_.show_step(window_.step() + 1); }
  void go_back() {
    if (window_.step() > 0) window_.show_step(window_.step() - 1);
  }
  void quit() { window_.close(); }
#if FORGE_HAS_LINK
  // Only an https address written in the app's source gets here (see build.ts).
  void open_url(const char* url) override { ShellExecuteA(nullptr, "open", url, nullptr, nullptr, SW_SHOWNORMAL); }
#endif

 protected:
  forge::win::Window& window_;

 private:
#ifdef FORGE_I18N
  struct Bound {
    forge::win::Widget* widget;
    int state;
    Text text;
  };
  struct Choice {
    std::string value;
    Text name;
  };
  struct Dropdown {
    forge::win::Widget* widget;
    std::vector<Choice> choices;
  };
  [[maybe_unused]] static std::string name_of(const Choice& choice) {
    return render(choice.name) + (!choice.value.empty() && language_offline(choice.value) ? render(Text::tr(" (offline)")) : "");
  }
#if FORGE_HAS_SELECT
  std::vector<Dropdown> dropdowns_;
#endif
#if FORGE_HAS_MENU
  std::vector<Choice> menu_;
#endif
  std::vector<forge::win::Widget*> bars_, waiting_, failed_, fetching_;
  std::vector<Text> states_;
  std::vector<Bound> bound_;
#endif
};

}  // namespace forge_app
