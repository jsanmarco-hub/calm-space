# Breathing Room

A small, calm companion for anxious moments. No build step, no dependencies.

## Run it

```bash
python3 -m http.server 8942 --directory calm
```

Then open http://127.0.0.1:8942. (It needs a local server because it loads `content.json`.)

## Sections

- **Now**: a rotating affirmation, an "I'm feeling anxious right now" button (one minute of calming breaths, then grounding), quick picks and your bookmarks.
- **Breathe**: animated breathing patterns (box, physiological sigh, 4-7-8, coherent).
- **Exercises**: step-by-step guided practices (5-4-3-2-1 grounding, muscle relaxation, body scan, worry reframing, quick reset).
- **Sounds**: ambient sounds generated in the browser (rain, ocean, brown noise, wind, drone). Mix them and set a fade-out timer.
- **Watch & listen**: your own library of links. YouTube videos and playlists play inside the app; anything else opens in a new tab.
- **Saved**: everything you bookmarked.
- **Me**: your calm-down plan (warning signs, what helps, people to call, a note to yourself), your feelings history with "what helps you most", calendar reminders (.ics) and export/import of all your data.

Also: a "How are you feeling?" check-in on the Now tab, optional before/after ratings in every breathing pattern and exercise, and a **Voice** toggle that reads the guidance out loud.

## Moving data between devices

**Me → Send…** makes a sync link (and QR code) holding your bookmarks, links, plan and, optionally, your history. The data is compressed into the part of the link after `#`, which browsers never send to a server. Opening the link on the other device asks before adding anything. Merging only adds, so deleting something on one device won't delete it on the other.

On iPhone, an app opened from the Home Screen keeps its data separate from Safari. Scanning a QR code opens Safari, so to send data into the Home Screen app, copy the link on your Mac and use **Me → Receive → Paste from clipboard** on the iPhone (Universal Clipboard).

## Install / offline

The app has a web manifest and a service worker, so once it has been opened it works offline (except YouTube) and can be installed: in Chrome use the install icon in the address bar; in Safari use *File → Add to Dock*. To install it on a phone it must be served over HTTPS (for example GitHub Pages or Netlify), then use *Add to Home Screen*.

## Adding content

Edit `content.json`. Each section is a list of items with a unique `id`:

- `breathing`: `phases` is a list of `{ label, secs, scale }`, where `scale` is 1 for full lungs and 0 for empty.
- `exercises`: `steps` is a list of `{ text, secs?, input? }`. `secs` auto-advances after a countdown; `input` shows that many text boxes.
- `sounds`: `generator` is one of `rain`, `ocean`, `brown`, `wind`, `drone`.
- `media`: `{ id, title, url, kind: "video" | "music" | "other", tags }`.
- `affirmations`: plain strings.
- `quickPicks` (optional): ids to show on the Now tab.

Everything personal (bookmarks, links, volumes, check-ins, plan, settings) is stored in `localStorage` under `br.*` keys and never leaves the browser.
