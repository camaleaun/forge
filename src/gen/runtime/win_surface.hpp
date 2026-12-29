// The Surface of a generated Windows app: the states, texts and languages of the app shown in a forge::win::Window.
#pragma once
#include <cstddef>
#include <string>
#include <vector>

#include "forge_app.hpp"
#include "win_ui.hpp"

namespace forge_app {

class WinSurface : public Surface {
 public:
  explicit WinSurface(forge::win::Window& window) : window_(window) {}

#ifdef FORGE_I18N
  // A widget whose text is a fixed message, or follows a state. Without a widget: the window title.
  void bind_text(forge::win::Widget* widget, const Text& text) { bound_.push_back({widget, -1, text}); }
  void bind_state(StateId state, forge::win::Widget* widget) { bound_.push_back({widget, static_cast<int>(state), Text()}); }
  void add_language(forge::win::Widget* select, const char* value, const Text& name) {
    if (dropdowns_.empty() || dropdowns_.back().widget != select) dropdowns_.push_back({select, {}});
    dropdowns_.back().choices.push_back({value, name});
  }
  // A bar that shows the language download (hidden until one runs), and a button that waits for it.
  void add_download_bar(forge::win::Widget* bar) {
    bars_.push_back(bar);
    window_.set_visible(bar, false);
  }
  void add_waiting_button(forge::win::Widget* button) { waiting_.push_back(button); }

  void set_state(StateId id, const Text& text) override {
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = text;
    refresh_all();
  }

  // Renders every text again: before the window opens, when a state changes and when the language changes.
  void refresh_all() {
    for (const Bound& bound : bound_) {
      const std::size_t state = static_cast<std::size_t>(bound.state);
      const std::string value = render(bound.state < 0 ? bound.text : state < states_.size() ? states_[state] : Text());
      if (bound.widget) window_.set_text(bound.widget, value);
      else window_.set_title(value);
    }
    const std::string active = active_language();
    for (const Dropdown& dropdown : dropdowns_) {
      std::vector<std::string> names;
      int selected = 0;
      for (const Choice& choice : dropdown.choices) {
        if (choice.value == active) selected = static_cast<int>(names.size());
        names.push_back(render(choice.name) + (language_offline(choice.value) ? render(Text::tr(" (offline)")) : ""));
      }
      window_.set_choices(dropdown.widget, names, selected);
    }
    const bool downloading = download_active();
    for (forge::win::Widget* bar : bars_) {
      window_.set_visible(bar, downloading);
      if (downloading) window_.set_fraction(bar, download_progress(""));
    }
    for (forge::win::Widget* button : waiting_) window_.set_enabled(button, !downloading);
  }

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
#else
  void bind_state(StateId state, forge::win::Widget* widget) { bound_.push_back({widget, state}); }
  void set_state(StateId id, const char* text) override {
    for (const Bound& bound : bound_)
      if (bound.state == id) window_.set_text(bound.widget, text);
  }
#endif

  // They override the functions of Surface that the app uses; without steps they do nothing.
  void go_next() { window_.show_step(window_.step() + 1); }
  void go_back() {
    if (window_.step() > 0) window_.show_step(window_.step() - 1);
  }
  void quit() { window_.close(); }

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
  std::vector<Dropdown> dropdowns_;
  std::vector<forge::win::Widget*> bars_, waiting_;
  std::vector<Text> states_;
#else
  struct Bound {
    forge::win::Widget* widget;
    StateId state;
  };
#endif
  std::vector<Bound> bound_;
};

}  // namespace forge_app
