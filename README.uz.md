[English](README.md) · **O'zbekcha**

# Bun Island

Fedora (GNOME 51, Wayland) uchun Dynamic Island. TypeScript'da yozilgan, Bun bilan yig'iladi.

## O'rnatish

```sh
sudo dnf install ./release/bun-island-0.17.1-1.fc45.noarch.rpm
```

`.rpm` faylini repodagi **Releases** bo'limidan yuklab oling va `release/` ichiga qo'ying, yoki o'zingiz yig'ing: `bun install && bun run rpm`.

Tizimdan chiqib, qayta kiring: orolcha o'zi paydo bo'ladi. O'chirish: `sudo dnf remove bun-island`.

### Manbadan

```sh
bun install
bun run setup      # yig'adi, faqat sizga o'rnatadi va yoqadi; olib tashlash: bun run uninstall
bun run rpm        # release/ ichida .rpm yasaydi (rpm-build kerak)
```

Birinchi marta qayta kirish kerak, keyingi `bun run setup` lar darhol ishga tushadi.
`bun run setup` qo'ygan nusxa `.rpm` dagidan ustun turadi. Paketga o'tishda avval `bun run uninstall` qiling.

## Ishlatish

Sichqonchani notch ustiga olib boring. O'nta sahifa bor:

- **Focus** – taymer, pauza, ✓ tugatish, `−5` va `+5 min`. Vaqt tugagach tanaffus boshlanadi.
- **Musiqa** – Spotify, brauzer, VLC va boshqa MPRIS pleyerlar: qo'shiqni istalgan joyiga surish, aralashtirish, takrorlash, pleyerni
  almashtirish. Pleyer nomini bossangiz, uning oynasi ochiladi.
- **Reja** – bugungi vazifalar va GNOME taqvimidagi tadbirlar. Pastdagi maydonga yozing: `Weekly report 15:00 45m`, Enter.
  Escape yoki tashqariga bosish yozishni tugatadi.
- **Ob-havo** – hozirgi holat, havo tozaligi (AQI va PM2.5), keyingi soatlar va to'rt kun. Shahar vaqt mintaqasidan olinadi; boshqasini pastdagi maydonga
  yozing: `Samarkand` yoki `Paris, France`. Bo'sh maydonda Enter bossangiz, o'z shahringizga qaytadi.
- **Boshqaruv** – Wi-Fi, Bluetooth, Do Not Disturb, Dark Mode, Night Light, Keep Awake (ekran o'chmaydi), ovoz va yorug'lik.
- **Clipboard** – oxirgi yettita nusxalangan matn; bossangiz, qayta nusxalanadi.
- **Tizim** – protsessor va uning harorati, xotira, disk, tarmoq tezligi. Faqat sahifa ochiq paytda o'lchanadi.
- **AI** – Claude Code yoki OpenCode hozir nima qilyapti, qancha vaqtdan beri va oxirgi qadamlari. Agent ishlayotganda notch
  shu sahifada ochiladi.
- **Limitlar** – Claude Code va Codex limitlarining qancha qismi ishlatilgani: har biriga bitta halqa, 5 soatlik oyna, u qachon
  yangilanishi va haftalik limit. 90% dan oshsa, halqa qizaradi.
- **Sozlamalar** – taymer, Deep work, orolcha va ko'rinish sozlamalari.

### Deep work

Focus sessiyasi ishlayotganda bildirishnomalar o'chadi, dock va panelning chap tomoni yashirinadi, boshqa oynalar
kichrayadi, bloklangan ilovalar ochilmaydi. Hech qaysi dastur yopilmaydi. Pauza, tanaffus yoki ✓ bosilganda
hammasi qaytadi. Kompyuter uyquda turgan vaqt fokusga qo'shilmaydi. Har birini sozlamalarda alohida o'chirish mumkin. Overview'da (Super) dock ko'rinadi.

### Yopiq notch

Yopiq notch ovoz va yorug'lik o'zgarishini, quvvatlash va kam batareyani (20, 10, 5%) ham ko'rsatadi.
Quloqchin (simli yoki Bluetooth) ulansa, notch kattalashib uni ko'rsatadi; Bluetooth'da batareyasi ham chiqadi.
Fokus oxirigacha yetsa, konfetti sochiladi. Zaryadlashda batareya to'ladi, musiqa sahifasi albom rangida nur taratadi.
Notch ustida scroll qilsangiz, ovoz o'zgaradi. Sensorli ekranda notchga teging; yopish uchun tashqariga teging.
Caps Lock, klaviatura tili, Wi-Fi va qulf ochilishi ham ko'rinadi. Nuqta: to'q sariq – mikrofon, yashil – kamera,
qizil – ekran yozilmoqda.

Hech narsa ishlamayotgan va rejalashtirilmagan bo'lsa, notchda ob-havo va havo tozaligi birga turadi: `Clear · AQI 59 · 2°`. AQI – AQSh indeksi (50 gacha yaxshi), oxirgi
bir kunlik o'rtachaga qaraydi va stansiyadan emas, CAMS modelidan olinadi.

### Maxfiylik

Ob-havo MET Norway (met.no) xizmatidan, GNOME'ning o'z kutubxonasi orqali, havo tozaligi esa Open-Meteo'dan olinadi: ularga faqat shahar koordinatasi yuboriladi,
kompyuterning aniq joylashuvi so'ralmaydi. Nusxalangan matnlar faqat xotirada turadi, faylga yozilmaydi; parol
menejerlari maxfiy deb belgilagan matnlar olinmaydi. Ikkalasini ham Settings → Extras'da o'chirish mumkin.
Limitlar faqat shu kompyuterdagi fayllardan o'qiladi: Claude Code statusline'ga beradigan ma'lumot va Codex'ning session
loglari. Hech qayerga hech narsa yuborilmaydi, login tokeni o'qilmaydi.

### Claude Code

```sh
bun-island claude on       # ulash; uzish: claude off, holati: claude status
```

Claude Code ishlayotganda yopiq notch uning nima qilayotganini ko'rsatadi: `Read index.ts`, `Write Hello.tsx`, `Thinking…`.
Ishini tugatsa yoki sizdan ruxsat kutsa, notch kattalashadi va ovoz chiqadi. Claude bo'sh yoki yopiq bo'lsa, notch
odatdagi holatiga qaytadi. Fokus sessiyasi ketayotgan bo'lsa, o'ngda uning vaqti qoladi.

Ulash Claude Code'ning statusline'ini ham sozlaydi: limitlarni Claude Code shu yerga beradi (faqat Pro va Max tariflarida).
Avvalgi statusline'ingiz ko'rinishda qoladi, `claude off` esa uni qaytaradi. Codex uchun hech narsa qilish shart emas.

Ulash `~/.claude/settings.json` ga hook'lar qo'shadi (eskisi yonida `settings.json.before-bun-island` bo'lib qoladi) va
`bun-island` skill'ini o'rnatadi: Claude'ga "25 daqiqalik fokus boshla" deyish mumkin. Dasturni o'chirishdan oldin
`bun-island claude off` qiling.

### OpenCode

```sh
bun-island opencode on     # ulash; uzish: opencode off, holati: opencode status
opencode service restart   # OpenCode ishlab turgan bo'lsa
```

Xuddi shunday ishlaydi, faqat o'z logosi bilan. Ulash `~/.config/opencode/plugins/bun-island.js` plaginini va skill'ni
qo'shadi, boshqa sozlamalarga tegmaydi. OpenCode 2 kerak.

### Davom ettirish

Claude Code yoki OpenCode'ni Esc bilan to'xtatsangiz, notchda `Claude paused` chiqadi. Ustiga borib **Continue** ni bosing:
agent to'xtagan joyidan davom etadi. Ikki daqiqadan keyin notch odatdagi holatiga qaytadi, tugma esa AI sahifasida qoladi.
Claude Code 2.1.335 yoki yangirog'i kerak.

Claude biror buyruqni bajarayotgan paytda uzilgan bo'lsa, uni qayta ishga tushirishdan oldin terminalda so'rashi mumkin: Claude Code
tugma signalini foydalanuvchining o'z roziligi deb hisoblamaydi. OpenCode'da bunday cheklov yo'q.

### Terminaldan

Paket o'rnatilgan bo'lsa `bun-island …`, manbadan esa `bun run island …`:

```sh
bun-island start "Deep work" --min 25
bun-island add "Weekly report" --at 15:00 --min 45
bun-island extend --min 10     # vaqt qo'shish
bun-island shorten --min 5     # vaqtni kamaytirish
bun-island breaks off          # avtomatik tanaffusni o'chirish
bun-island show party           # animatsiyani ko'rish: connect, disconnect, charging, low, party, unlock, wifi, caps, claude, opencode, asks
bun-island next | pause | done | status | clear
bun-island on | off                # orolchani yoqish yoki o'chirish
```

`--at` faqat tartib va ko'rsatish uchun: vazifa o'zi boshlanib ketmaydi.
Yarim tundan keyin bajarilmagan vazifalar qoladi, lekin soati o'chadi.

## Tuzilishi

- `src/core/` – taymer va kun rejasi, GNOME'ga bog'liq emas (`tests/`)
- `src/services/` – musiqa, batareya, ovoz, taqvim va chalg'itishlarni o'chirish
- `src/core/settings.ts` – sozlamalar va ularning boshlang'ich qiymatlari
- `src/core/agents.ts` – Claude Code va OpenCode xabarlari va nima ko'rsatilishi; `src/cli/claude.ts` – hook'lar va skill; `src/cli/opencode.ts` – plagin
- `src/timer.ts` – bitta kechiktirilgan ish (GLib taymeri ustida)
- `src/ui/island.ts` – notch: o'lcham, ochilish, kiritish; `strip.ts` – tepadagi tablar, `glow.ts` – nur
- `src/ui/pages/` – to'qqizta sahifa
- `src/ui/widgets.ts` – umumiy elementlar (`row`, `column`, `stack`) va burchak radiuslari qoidasi (ichki = tashqi − oraliq)
- `src/ui/motion.ts` – animatsiyalar: prujina, blur, navbatma-navbat chiqish (tezligi `OPEN` / `CLOSE` da)
- `src/ui/` – qolgan ko'rinish va animatsiyalar; ranglar `assets/stylesheet.css` da
- `src/extension.ts` – kichik yuklovchi: `app.js` yangilansa, uni qayta kirmasdan yuklaydi
- `src/app.ts` – dasturning o'zi: xizmatlar va orolchani ulaydi
- `src/cli/` – `bun-island` buyrug'i (gjs), extension bilan D-Bus orqali gaplashadi
- `scripts/`, `packaging/` – yig'ish, o'rnatish va `.rpm`

Holat `~/.local/state/bun-island/state.json` da saqlanadi.
Tekshirish: `bun run check`.

Quloqchin rasmi o'zimizniki: `bun scripts/render-headphones.ts` uni 3D shakllardan chizadi (128 kadr).
