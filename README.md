<div align="center">

<img src=".github/assets/banner.webp" alt="Bun Island: a Dynamic Island for GNOME" width="100%">

<br><br>

**A notch at the top of your GNOME desktop that grows when you need it.**<br>
Focus timer, music, weather, clipboard, and what your AI coding agent is doing right now.

[![CI](https://github.com/Khakimov-Studios/Bun-Island/actions/workflows/ci.yml/badge.svg)](https://github.com/Khakimov-Studios/Bun-Island/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Khakimov-Studios/Bun-Island?color=8b7cf0&label=release)](https://github.com/Khakimov-Studios/Bun-Island/releases/latest)
![Fedora](https://img.shields.io/badge/Fedora-45-51a2da?logo=fedora&logoColor=white)
![GNOME](https://img.shields.io/badge/GNOME-51-4a86cf?logo=gnome&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-1.4-f9f1e1?logo=bun&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)

[![Download for Fedora](https://img.shields.io/badge/Download_for_Fedora-.rpm-51a2da?style=for-the-badge&logo=fedora&logoColor=white)](https://github.com/Khakimov-Studios/Bun-Island/releases/latest)

[Features](#-features) • [Install](#-install) • [AI agents](#-ai-agents) • [Terminal](#️-terminal) • [Privacy](#-privacy) • [Build](#️-build-from-source) • [O'zbekcha](README.uz.md)

<br>

<img src=".github/assets/demo.gif" alt="The island opening, changing pages, and celebrating a finished focus session" width="600">

</div>

---

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/focus.webp" alt="Focus page">

### 🎯 Focus
A timer with breaks and a daily goal. **Deep work** silences notifications, hides the dock, minimizes other windows and blocks the apps you choose, then brings everything back.

</td>
<td width="50%" valign="top">
<img src=".github/assets/music.webp" alt="Music page">

### 🎵 Music
Spotify, browsers, VLC and any other MPRIS player. Seek, shuffle and repeat, with a glow in the colour of the album.

</td>
</tr>
<tr>
<td valign="top">
<img src=".github/assets/claude.webp" alt="Claude Code at work">

### 🤖 AI agents
See what **Claude Code** or **OpenCode** is doing, step by step. The island tells you when it finishes or needs an answer.

</td>
<td valign="top">
<img src=".github/assets/continue.webp" alt="Continue button">

### ▶️ Continue
Stopped your agent? Press **Continue** and it picks up the task again.

</td>
</tr>
<tr>
<td valign="top">
<img src=".github/assets/plan.webp" alt="Today page">

### 📅 Today
Today's tasks beside your GNOME calendar events. Type `Weekly report 15:00 45m` and press Enter.

</td>
<td valign="top">
<img src=".github/assets/clipboard.webp" alt="Clipboard page">

### 📋 Clipboard
The last seven texts you copied, with colour codes shown in colour. Click one to copy it again.

</td>
</tr>
<tr>
<td colspan="2" valign="top">

### 📊 Usage limits
How much of its **Claude Code** and **Codex** limits you have used, a ring for each: the five-hour window, when it resets, and the week. The ring turns red past 90%.

</td>
</tr>
<tr>
<td valign="top">
<img src=".github/assets/weather.webp" alt="Weather page">

### 🌤️ Weather and air
The next hours, four days and air quality. With nothing else going on, the closed island shows them too.

</td>
<td valign="top">
<img src=".github/assets/settings.webp" alt="Settings page">

### ⚙️ Yours to tune
Accent colour, animation speed, bounce, glow, confetti, and a switch for nearly every feature.

</td>
</tr>
</table>

**And also:** Wi-Fi, Bluetooth, Dark Mode, Night Light and Keep Awake switches · processor, memory, disk and network use · animations for headphones, charging and low battery · volume and brightness · Caps Lock and keyboard layout · a privacy dot for microphone, camera and screen recording.

## 📥 Install

You need **Fedora 45 with GNOME 51**. Download the `.rpm` from [Releases](https://github.com/Khakimov-Studios/Bun-Island/releases/latest), then:

```sh
sudo dnf install ./bun-island-*.noarch.rpm
```

Log out and back in, and the island appears by itself. Move the pointer over it to open it.

To remove it: `sudo dnf remove bun-island`. If you connected an AI agent, disconnect it first (see below).

## 🤖 AI agents

```sh
bun-island claude on       # Claude Code
bun-island opencode on     # OpenCode 2
```

Use `off` to disconnect and `status` to check. Restart the agent if it was already running.

The **Limits** page needs nothing more for Codex: it reads the limits Codex writes into its own session logs. For Claude Code, `bun-island claude on` also sets its status line, which is where Claude Code tells the limits (Pro and Max plans only). A status line you had before keeps showing, and `off` gives it back.

| | Claude Code | OpenCode |
|---|---|---|
| Connected through | hooks in `~/.claude/settings.json` (the old file is kept as a backup) | a plugin in `~/.config/opencode/plugins/` |
| Continue button | 2.1.335 or newer; may ask first if you stopped it in the middle of a command | always goes on |

## ⌨️ Terminal

```sh
bun-island start "Deep work" --min 25
bun-island add "Weekly report" --at 15:00 --min 45
bun-island next | pause | done | status | clear
bun-island show party          # play an animation
bun-island on | off
```

## 🔒 Privacy

- **Weather** sends only the coordinates of a city to [MET Norway](https://www.met.no/) and [Open-Meteo](https://open-meteo.com/). The city comes from your time zone, or you type one; your real location is never asked for.
- **Clipboard** history stays in memory and is never written to a file. Texts that a password manager marks as secret are skipped.
- **AI agents** talk to the island over the local D-Bus only.
- **Usage limits** are read from files on this computer: what Claude Code gives its status line, and Codex's session logs. Nothing is sent anywhere, and no sign-in token is read.

Weather and clipboard history can be switched off in Settings → Extras.

## 🛠️ Build from source

```sh
git clone https://github.com/Khakimov-Studios/Bun-Island.git
cd Bun-Island
bun install
bun run setup      # build and install for your user
bun run check      # types and tests
bun run rpm        # build the .rpm (needs rpm-build)
```

It is a GNOME Shell extension, not an Electron app: TypeScript bundled by Bun, drawn with GNOME's own St, Clutter and Cairo. The package is about 2 MB.

| Folder | What is inside |
|---|---|
| `src/core/` | timer, plan, agents, weather: plain logic with tests |
| `src/services/` | music, battery, network, clipboard, weather |
| `src/ui/` | the island, its pages and animations |
| `src/cli/` | the `bun-island` command and the agent connections |

## 🙏 Data

Weather from the Norwegian Meteorological Institute. Air quality from Open-Meteo and CAMS. Claude Code and OpenCode belong to their owners; this project is not affiliated with them.
