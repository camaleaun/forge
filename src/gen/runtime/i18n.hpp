// Portable i18n runtime for generated apps: plain C++20, standard library only,
// no exceptions (errors are return values), no iostream/regex/locale.
#pragma once
#include <string>
#include <string_view>
#include <vector>

namespace forge_i18n {

constexpr std::size_t kMaxPackBytes = 1024 * 1024;

std::string normalize_tag(std::string_view raw);
std::string pick_locale(const std::vector<std::string>& preferred, const std::vector<std::string>& available);
int plural_index(std::string_view formula, long n);

struct Pack {
  struct Entry {
    std::string context;
    std::string text;
    std::vector<std::string> forms;
  };
  std::string tag, app, version, plural_formula;
  int nplurals = 0;
  std::vector<Entry> entries;  // sorted by (context, text) after parse_pack
};

bool parse_pack(std::string_view bytes, Pack& out, std::string& error);
std::string lookup(const Pack& pack, std::string_view context, std::string_view text, long count, bool plural);
// With `isolate` each argument sits between U+2068 and U+2069 (a right-to-left language).
std::string format(std::string_view pattern, const std::vector<std::string>& args, bool isolate = false);
bool rtl_tag(std::string_view tag);  // the language is written right to left
std::string sha256_hex(std::string_view bytes);

// Shortcut letters (mirrors src/i18n/mnemonic.ts): "&x" marks x, "&&" is one "&", a lone "&" joins words.
inline bool marks_letter(std::string_view s, std::size_t i) {
  return i + 1 < s.size() && s[i] == '&' && s[i + 1] != '&' && s[i + 1] != ' ' && s[i + 1] != '\t' && s[i + 1] != '\n';
}

// Without the marks, for places that have no shortcut letter; "(&N)" goes away whole.
inline std::string plain_mnemonic(std::string_view s) {
  std::string out;
  for (std::size_t i = 0; i < s.size(); ++i) {
    if (s[i] == '(' && i + 3 < s.size() && marks_letter(s, i + 1) && s[i + 3] == ')') {
      if (!out.empty() && out.back() == ' ') out.pop_back();
      i += 3;
    } else if (s[i] != '&') {
      out += s[i];
    } else if (i + 1 < s.size() && s[i + 1] == '&') {
      out += s[i++];
    } else if (!marks_letter(s, i)) {
      out += s[i];
    }
  }
  return out;
}

// The form a Windows button reads: every "&" that is not a mark is doubled.
inline std::string marked_mnemonic(std::string_view s) {
  std::string out;
  for (std::size_t i = 0; i < s.size(); ++i) {
    out += s[i];
    if (s[i] != '&' || marks_letter(s, i)) continue;
    out += '&';
    if (i + 1 < s.size() && s[i + 1] == '&') ++i;
  }
  return out;
}

// Every "&" doubled: text that is data, to go into a marked one.
inline std::string escape_mnemonic(std::string_view s) {
  std::string out;
  for (const char c : s) out.append(c == '&' ? 2 : 1, c);
  return out;
}

// The GTK form of a marked text: "_x" for the mark (the first one), "__" for an underscore.
inline std::string underline_mnemonic(std::string_view s) {
  std::string out;
  bool marked = false;
  for (std::size_t i = 0; i < s.size(); ++i) {
    if (s[i] == '_') out += "__";
    else if (s[i] != '&') out += s[i];
    else if (i + 1 < s.size() && s[i + 1] == '&') out += s[i++];
    else if (!marked) marked = true, out += '_';
  }
  return out;
}

}  // namespace forge_i18n
