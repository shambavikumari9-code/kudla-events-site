# Kudla Events

A website for public events in Mangaluru: Yakshagana, Kola, Nema, temple festivals, Kambala and more.

- **Visitors** open the site with no login. They search, filter by date and type, see events nearest to them (by GPS or by choosing an area), tap "I am interested", add the event to their calendar and share it on WhatsApp.
- **Organisers** log in with a mobile number and an SMS code. They take a photo of a notice or banner, the site reads it and fills the form, and they fix anything it missed. After publishing they get a ready-to-send WhatsApp invite.
- Shared links such as `https://your-site/e/abc123` show a proper preview (title, date, venue) in WhatsApp.

It is one Node program with no npm packages and one SQLite file for data.

## What is in the folder

| Path | What it is |
|---|---|
| `server.js` | The whole back end: web pages, API, SMS login, photo scan, limits |
| `public/` | The website: `index.html`, `style.css`, `app.js`, icon |
| `seed.js` | Adds 5 demo events (`npm run seed`). Remove with `node seed.js --clear` |
| `test/smoke.js` | Automatic checks of the server (`npm test`) |
| `.env.example` | Every setting, with comments |
| `Dockerfile` | For hosts that run containers |

## Run it on your own computer

1. Install Node.js 22.13 or newer (nodejs.org).
2. In this folder run `npm start`. Open http://localhost:3000.
3. Optional: `npm run seed` first, to see demo events.

With the default settings the login code is printed in the terminal and shown on the page, so you can try everything without an SMS account. Photo scanning stays switched off until you add an Anthropic key.

Run `npm test` to check the server. It takes a few seconds and needs no setup.

## Put it on the internet

You need four things: a place to run the program, a web address with HTTPS, an SMS service, and (optionally) an Anthropic API key for photo scanning.

### 1. Hosting

Any host that runs Node 22.13+ works. Two requirements matter:

- **A disk that survives restarts.** The database is a file (`DATA_DIR`). On hosts like Render, Railway or Fly.io, attach a persistent volume and point `DATA_DIR` at it. Without it, every deploy deletes your events.
- **One running copy only.** SQLite is a single file, so do not scale to several copies.

Two simple routes:

- **A small server (VPS):** install Node, copy this folder, create `.env`, run `node server.js` under a process manager (systemd or pm2), and put Caddy or nginx in front for HTTPS.
- **A container host:** build from the `Dockerfile`, mount a volume at `/data`, set the environment variables from `.env.example` in the host's dashboard.

HTTPS is required for GPS ("Use my location") and for copy buttons to work in browsers.

### 2. Settings

Copy `.env.example` to `.env` (or set the same names in your host's dashboard).

| Setting | What to put |
|---|---|
| `NODE_ENV` | `production`. The server then refuses to start without a real `SESSION_SECRET` and a real SMS provider |
| `PUBLIC_URL` | Your address, e.g. `https://events.example.com`. Used in share links and WhatsApp previews |
| `SESSION_SECRET` | A long random string: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DATA_DIR` | Folder on the persistent disk |
| `TRUST_PROXY` | `1` when behind a host or proxy (almost always). Needed so limits count each visitor, not your proxy |
| `SMS_PROVIDER` | `twilio` or `msg91` (see below) |
| `ANTHROPIC_API_KEY` | From console.anthropic.com. Leave empty to turn photo scanning off |
| `ADMIN_PHONES` | Your mobile number(s), comma separated. Admins can remove any event |

### 3. SMS login

- **Twilio:** set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`.
- **MSG91:** set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`. The template must contain the OTP variable.
- In India, SMS to mobile numbers normally needs registration with your provider (DLT: a sender ID and an approved message template). Ask your provider early, because approval can take days.
- Both provider connections were written from their public documentation and have not been run against the real services. Test with your own number before launch. The messages are sent from `sendSms()` in `server.js` if a change is needed.

### 4. Photo scan costs and limits

Each scan sends one photo to the Anthropic API, and you pay per scan. Check current pricing on anthropic.com. Limits are set in `.env`: `SCANS_PER_USER_PER_DAY` (default 10) and `SCANS_PER_DAY_TOTAL` (default 300, a ceiling on your daily spend). `ANTHROPIC_MODEL` sets which Claude model reads the photos.

## Running the site

- **Removing bad posts:** log in with an admin number, open the event, tap "Remove event".
- **Blocking a number:** `UPDATE users SET banned = 1 WHERE phone = '98XXXXXXXX';` in the database (use the `sqlite3` command or DB Browser for SQLite on `kudla.db`).
- **Logging everyone out:** change `SESSION_SECRET` and restart.
- **Backups:** copy the database while the site is quiet, or run `sqlite3 kudla.db ".backup backup.db"`. Do this on a schedule.
- **Past events** disappear from the list after they end but stay in the database.
- **Editing lists:** categories, languages and the area list (with its coordinates) are at the top of `server.js`. Adding an area there adds it to the forms and the distance sorting.

## How the main rules work

- Browsing, "interested" taps and sharing need no login. "Interested" counts one tap per browser.
- Posting needs a verified mobile number. Limits: 3 codes per number per 10 minutes, 10 events per person per day, 60 live events per person, scan limits above.
- Only the person who posted an event can edit it. Owners and admins can remove it.
- An organiser's contact number is shown publicly only if they enter it. Scanned notices that print a number fill it in, and the form tells the organiser.
- Distance is straight-line to the middle of the event's **area**, not the exact venue, rounded to half a kilometre.

## Not verified yet

Everything in `npm test` and the browser checks passed on a development machine, including a fake photo-reading service. These parts have not been run for real, so check them before you announce the site:

- Real SMS delivery (Twilio, MSG91).
- Real photo reading with the Anthropic API, on actual Kannada and Tulu notices. Test with a few of your own banners.
- The Dockerfile build, and your chosen host.
- Phone-specific behaviour: camera capture, GPS and WhatsApp sharing on real phones.
- The area coordinates were placed by hand. A few (for example Jeppu, Pumpwell, Derebail, Vamanjoor) may be a kilometre or so off. Fix them in `AREAS` in `server.js` if you notice.

Also consider before launch: a short privacy notice (the site stores mobile numbers), a way for visitors to report a wrong or harmful event (today only admins can remove events), and whether to approve new events before they go live.

## Look and feel

The site uses a single dark "poster" theme drawn from Yakshagana, Kola and Nema art: a night-black ground, kumkum red and maroon, antique gold, and marigold for buttons. The hero has a marigold garland, a Kola-style halo and a row of flickering lamps. Event cards have gold double borders and arch-topped date boxes.

- All colours and fonts are tokens at the top of `public/style.css` (`--gold`, `--maroon`, `--marigold`, `--f-display`, `--f-body`).
- Fonts load from Google Fonts: Rozha One for headings, Mukta for text, Noto Serif/Sans Kannada for Kannada. If they cannot load, system serif and sans fonts are used and the layout still holds.
- The flame flicker stops for visitors who have asked their device for reduced motion.
- The ornaments are small inline SVGs, so there are no image files to host.

## Keeping the code on GitHub

GitHub stores and versions the code; it does not run the site. The site runs on a server (see "Put it on the internet").

- First time on a fresh Ubuntu server: `git clone` your repository, then `bash deploy/setup-server.sh your-address`, create `.env`, and run `sudo systemctl enable --now kudla`.
- After you change something on GitHub: `bash deploy/update.sh` on the server. Settings (`.env`) and events are not in GitHub and are kept.
