// The windows of a first install: language (when the app has more than one), welcome and what gets installed.
#pragma once

#include <string>
#include <utility>
#include <vector>

struct HWND__;  // HWND of windows.h

namespace forge_app {

struct Wizard {
  enum class Answer { Cancel, Run, Install, InstallForMe };

  std::wstring name;  // what people read
  std::wstring version;
  std::wstring folder;  // where it goes for all users
#ifdef FORGE_PER_USER_INSTALL
  std::wstring own_folder;  // where it goes for one account
#endif
  std::vector<std::pair<std::wstring, std::wstring>> languages;  // tag and name; empty: the language is not asked
  bool standard_user = false;  // not an administrator: may also run it without installing
  // Installs for all users. True: done. False: the wizard stays and `refusal` says why, empty when no administrator came.
  bool (*install)(Wizard& wizard, HWND__* owner) = nullptr;
  std::wstring refusal;
  // The answers; what is here before is what the windows show first.
  std::wstring language;  // a tag
  bool start_menu = true;
  bool desktop = true;
#ifdef FORGE_FIREWALL
  bool firewall = true;  // the exception in the Windows Firewall, which the person may decline
#endif
};

Wizard::Answer run_wizard(Wizard& wizard);
#ifdef FORGE_RTL
bool rtl_language(const std::wstring& tag);  // written right to left
#endif

}  // namespace forge_app
