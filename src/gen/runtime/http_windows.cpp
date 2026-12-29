// The Windows adapter of forge::remote: one exchange over WinHTTP (TLS and certificates are the system's). The policy
// is in http_common.cpp.
#include <windows.h>

#include <winhttp.h>

#include <algorithm>
#include <cstddef>
#include <string>
#include <vector>

#include "http_adapter.hpp"

namespace forge::remote::adapter {
namespace {

std::wstring wide(const std::string& text) {
  const int size = MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0);
  std::wstring out(static_cast<std::size_t>(size), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), size);
  return out;
}

std::string narrow(const wchar_t* text, std::size_t length) {
  const int size = WideCharToMultiByte(CP_UTF8, 0, text, static_cast<int>(length), nullptr, 0, nullptr, nullptr);
  std::string out(static_cast<std::size_t>(size), '\0');
  WideCharToMultiByte(CP_UTF8, 0, text, static_cast<int>(length), out.data(), size, nullptr, nullptr);
  return out;
}

struct Handle {
  HINTERNET value = nullptr;
  ~Handle() {
    if (value) WinHttpCloseHandle(value);
  }
};

Error last_error() {
  const DWORD code = GetLastError();
  if (code == ERROR_WINHTTP_TIMEOUT) return {"timeout", "the request timed out"};
  switch (code) {
    case ERROR_WINHTTP_SECURE_FAILURE:
    case ERROR_WINHTTP_SECURE_CHANNEL_ERROR:
    case ERROR_WINHTTP_SECURE_INVALID_CA:
    case ERROR_WINHTTP_SECURE_CERT_CN_INVALID:
    case ERROR_WINHTTP_SECURE_CERT_DATE_INVALID:
    case ERROR_WINHTTP_SECURE_CERT_REVOKED:
    case ERROR_WINHTTP_CLIENT_AUTH_CERT_NEEDED:
      return {"tls", "the secure connection failed (WinHTTP error " + std::to_string(code) + ")"};
  }
  return {"network", "the request failed (WinHTTP error " + std::to_string(code) + ")"};
}

std::wstring query(HINTERNET request, DWORD what) {
  DWORD size = 0;
  WinHttpQueryHeaders(request, what, WINHTTP_HEADER_NAME_BY_INDEX, WINHTTP_NO_OUTPUT_BUFFER, &size, WINHTTP_NO_HEADER_INDEX);
  std::wstring out(size / sizeof(wchar_t), L'\0');
  if (out.empty() || !WinHttpQueryHeaders(request, what, WINHTTP_HEADER_NAME_BY_INDEX, out.data(), &size, WINHTTP_NO_HEADER_INDEX)) return L"";
  out.resize(size / sizeof(wchar_t));
  return out;
}

// "HTTP/1.1 200 OK\r\nName: value\r\n...": the lines after the status line.
std::vector<Header> response_headers(HINTERNET request) {
  std::vector<Header> out;
  const std::wstring raw = query(request, WINHTTP_QUERY_RAW_HEADERS_CRLF);
  for (std::size_t start = raw.find(L"\r\n"); start != std::wstring::npos;) {
    start += 2;
    const std::size_t end = raw.find(L"\r\n", start);
    const std::size_t stop = end == std::wstring::npos ? raw.size() : end;
    const std::size_t colon = raw.find(L':', start);
    if (colon < stop) {
      std::size_t value = colon + 1;
      while (value < stop && (raw[value] == L' ' || raw[value] == L'\t')) ++value;
      out.push_back({narrow(raw.data() + start, colon - start), narrow(raw.data() + value, stop - value)});
    }
    start = end;
  }
  return out;
}

}  // namespace

Error exchange(const Exchange& ex) {
  const ULONGLONG deadline = GetTickCount64() + static_cast<ULONGLONG>(std::max(0, ex.resource_ms));
  const std::wstring url = wide(*ex.url);
  URL_COMPONENTS parts = {};
  parts.dwStructSize = sizeof(parts);
  parts.dwSchemeLength = parts.dwHostNameLength = parts.dwUrlPathLength = parts.dwExtraInfoLength = static_cast<DWORD>(-1);
  if (!WinHttpCrackUrl(url.c_str(), static_cast<DWORD>(url.size()), 0, &parts)) return {"network", "the URL is not valid"};
  const bool secure = parts.nScheme == INTERNET_SCHEME_HTTPS;
  const std::wstring host(parts.lpszHostName, parts.dwHostNameLength);
  std::wstring path(parts.lpszUrlPath, parts.dwUrlPathLength);
  path.append(parts.lpszExtraInfo, parts.dwExtraInfoLength);
  if (const std::size_t fragment = path.find(L'#'); fragment != std::wstring::npos) path.resize(fragment);

  std::string agent, lines;
  for (const Header& header : *ex.headers) {
    if (_stricmp(header.name.c_str(), "User-Agent") == 0) agent = header.value;
    else lines += header.name + ": " + header.value + "\r\n";
  }

  // Plain http only goes to this machine (the policy checks it), so it never needs a proxy.
  Handle session{WinHttpOpen(wide(agent).c_str(), secure ? WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY : WINHTTP_ACCESS_TYPE_NO_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0)};
  if (!session.value) return last_error();
  const int step = std::max(1, std::min(ex.timeout_ms, ex.resource_ms));  // 0 would mean "forever"
  WinHttpSetTimeouts(session.value, step, step, step, step);
  Handle connection{WinHttpConnect(session.value, host.c_str(), parts.nPort, 0)};
  if (!connection.value) return last_error();
  Handle request{WinHttpOpenRequest(connection.value, wide(*ex.method).c_str(), path.c_str(), nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
                                    WINHTTP_FLAG_REFRESH | (secure ? WINHTTP_FLAG_SECURE : 0))};
  if (!request.value) return last_error();
  // Every hop is the policy's decision, and nothing of the user's goes along.
  DWORD disabled = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
  if (!WinHttpSetOption(request.value, WINHTTP_OPTION_DISABLE_FEATURE, &disabled, sizeof disabled)) return last_error();
  if (!lines.empty() && !WinHttpAddRequestHeaders(request.value, wide(lines).c_str(), static_cast<DWORD>(-1), WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE)) return last_error();

  const DWORD length = static_cast<DWORD>(ex.body->size());
  void* body = length > 0 ? const_cast<char*>(ex.body->data()) : WINHTTP_NO_REQUEST_DATA;
  if (!WinHttpSendRequest(request.value, WINHTTP_NO_ADDITIONAL_HEADERS, 0, body, length, length, 0) || !WinHttpReceiveResponse(request.value, nullptr)) return last_error();

  DWORD status = 0, size = sizeof status;
  if (!WinHttpQueryHeaders(request.value, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &status, &size, WINHTTP_NO_HEADER_INDEX)) return last_error();
  const std::wstring phrase = query(request.value, WINHTTP_QUERY_STATUS_TEXT);
  if (!ex.on_head(ex.context, static_cast<int>(status), narrow(phrase.data(), phrase.size()), response_headers(request.value))) return {};

  std::vector<char> buffer(16384);
  while (true) {
    DWORD available = 0, read = 0;
    if (!WinHttpQueryDataAvailable(request.value, &available)) return last_error();
    if (available == 0) return {};
    if (!WinHttpReadData(request.value, buffer.data(), std::min(available, static_cast<DWORD>(buffer.size())), &read)) return last_error();
    if (read == 0 || !ex.on_data(ex.context, buffer.data(), read)) return {};
    if (GetTickCount64() > deadline) return {"timeout", "the request timed out"};
  }
}

}  // namespace forge::remote::adapter
