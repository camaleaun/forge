// The windows of a first install: language (when the app has more than one), welcome and install location.
#pragma once

#include <string>
#include <utility>
#include <vector>

namespace forge_app {

struct Wizard {
  enum class Answer { Cancel, JustOpen, Install };

  std::wstring name;         // what people read
  std::wstring folder_name;  // what a chosen folder gets appended
  std::wstring version;
  std::vector<std::pair<std::wstring, std::wstring>> languages;  // tag and name; empty: the language is not asked
  // The answers; what is here before is what the windows show first.
  std::wstring language;  // a tag
  std::wstring folder;
  bool start_menu = true;
  bool desktop = true;
};

Wizard::Answer run_wizard(Wizard& wizard);
#ifdef FORGE_RTL
bool rtl_language(const std::wstring& tag);  // written right to left
#endif

}  // namespace forge_app
