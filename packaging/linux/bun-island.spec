# Built by scripts/rpm.ts, which passes the version and the prepared files.
%global uuid bun-island@aetherworld
# Keep the real build time on files: the running extension tells new code from old by it (src/extension.ts).
%global source_date_epoch_from_changelog 0
%global clamp_mtime_to_source_date_epoch 0
%global build_mtime_policy %{nil}

Name:           bun-island
Version:        %{island_version}
Release:        1%{?dist}
Summary:        A Dynamic Island for GNOME
License:        LicenseRef-Bun-Island
BuildArch:      noarch
Source0:        %{name}-%{version}.tar.gz

# The extension is written against this version of GNOME Shell.
Requires:       gnome-shell >= 51
Requires:       gnome-shell < 52
Requires:       gjs
Requires:       libgweather
Requires:       libsoup3
Requires:       hicolor-icon-theme

%description
A notch at the top of the screen that grows when you need it: a focus timer, a
plan for today, music, quick switches, and news such as headphones connecting.
Log out and back in after installing; the island then appears by itself.

%prep
%autosetup

%install
mkdir -p %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}
cp -p extension/* %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -Dpm 0755 bun-island %{buildroot}%{_bindir}/bun-island
install -Dpm 0644 bun-island.desktop %{buildroot}%{_datadir}/applications/bun-island.desktop
install -Dpm 0644 bun-island-first-login.desktop %{buildroot}%{_sysconfdir}/xdg/autostart/bun-island-first-login.desktop
install -Dpm 0644 icon.svg %{buildroot}%{_datadir}/icons/hicolor/scalable/apps/bun-island.svg

%files
%doc README.md
%{_bindir}/bun-island
%{_datadir}/gnome-shell/extensions/%{uuid}/
%{_datadir}/applications/bun-island.desktop
%{_datadir}/icons/hicolor/scalable/apps/bun-island.svg
%config(noreplace) %{_sysconfdir}/xdg/autostart/bun-island-first-login.desktop

%changelog
* Wed Dec 16 2026 Bun Island <noreply@localhost> - 0.18.0-1
- Add a Limits page with the usage limits of Claude Code and Codex
- Fix the font of the island, which GNOME Shell refused as a list of fallbacks

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.17.1-1
- Show air quality together with the weather

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.17.0-1
- Add weather, clipboard history and system pages

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.16.0-1
- Add a Continue button for an agent that was interrupted

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.15.1-1
- A light runs around the OpenCode mark while it works

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.15.0-1
- Add an AI page, on which the notch opens while an agent works
- Tell when a short run of OpenCode finishes

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.14.0-1
- Show what OpenCode is doing as well

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.13.1-1
- The Claude mark flickers in place instead of turning

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.13.0-1
- Show what Claude Code is doing, and tell when it finishes or needs an answer

* Sun Dec 13 2026 Bun Island <noreply@localhost> - 0.12.1-1
- Fix sessions, windows and Keep Awake across screen lock and sleep
- Fix volume steps, touch screens and needless repainting

* Sat Dec 12 2026 Bun Island <noreply@localhost> - 0.12.0-1
- First package for Fedora
