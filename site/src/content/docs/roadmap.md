---
title: Roadmap
description: "What forge runs on today and what is planned: web and mobile apps, more widgets and signed releases."
order: 7
---

# Roadmap

> Each item says whether it is **available** or **planned**. macOS, Linux and Windows are available today; Linux and Windows as release candidates.

## Targets

- **macOS:** a native AppKit app with a CLI in the same binary, packaged as a `.dmg`. <span class="badge">available</span>
- **Linux:** a GTK 4 app with `.deb`, `.rpm`, `.tar.gz`, snap and AppImage packages, for x86_64 and arm64. <span class="badge">available (release candidate)</span> It builds and tests on real Linux runners; see [Packaging and releases](../packaging-and-releases/#linux). Not on Linux yet: the Liquid Glass icon.
- **Windows:** a Win32 app in a single `.exe` that runs as it is or installs, updates and removes itself for all users (asking for an administrator only then), and an `.msi` for the whole machine, for x86_64 and arm64. <span class="badge">available (release candidate)</span> CI installs, updates and removes the packages on real Windows runners. The app and its install wizard follow the light or dark theme of Windows (10 1903 or later), and the optional Language menu works. Not on Windows yet: signed files.
- **Web:** a classic web output, with an installable PWA as an option. <span class="badge">planned</span>
- **Mobile:** Android and iOS builds. <span class="badge">planned</span> A native "Forge Preview" shell app that loads a project from your network, in the spirit of Expo Go, is an idea and not designed yet.

## Internationalization

Apps detect the language of the system and download that language pack on demand, or carry it inside. Source code uses gettext-style functions (`__`, `_x`, `_n`, `_nx` and `sprintf`), apps can include a language dropdown, and right-to-left languages mirror the window. <span class="badge">available</span> See [Writing an app](../writing-an-app/).

## Look and widgets

- **More widgets** beyond the ones in [Writing an app](../writing-an-app/): list or table, input and checkbox, plus a larger example app. <span class="badge">planned</span>
- **Notarized releases by default**: the steps exist and are optional today; see [Packaging and releases](../packaging-and-releases/).

Priorities can change. The source of truth is the [repository](https://github.com/camaleaun/forge).
