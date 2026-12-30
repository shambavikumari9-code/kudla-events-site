'use strict';
/* Adds a few demo events so a new install does not look empty.  Run:  npm run seed
   Remove them again with:  node seed.js --clear
   Do not run this on the live site. The demo events are posted by a placeholder account that cannot log in. */
const crypto = require('node:crypto');
const { db } = require('./server.js');

const DEMO_PHONE = '0000000000';
db.prepare('INSERT OR IGNORE INTO users(phone, created_at) VALUES(?, ?)').run(DEMO_PHONE, Date.now());
const user = db.prepare('SELECT id FROM users WHERE phone = ?').get(DEMO_PHONE);

if (process.argv.includes('--clear')) {
  const r = db.prepare('DELETE FROM events WHERE owner_id = ?').run(user.id);
  console.log('Removed ' + r.changes + ' demo events.');
  process.exit(0);
}

function day(n) { const d = new Date(Date.now() + 330 * 60000 + n * 86400000); return d.toISOString().slice(0, 10); }
const note = 'Demo listing for testing. Replace with a real event.';
const demo = [
  [1, 'kola', 'Annual Nema at a family daivasthana', '21:00', '05:00', 'Demo daivasthana', 'Bajpe', 1, '', ['Tulu'], 'Dress modestly and ask the organisers before taking photos.'],
  [3, 'music', 'Evening of Karavali folk songs', '18:30', '20:30', 'Demo hall', 'Hampankatta', 1, '', ['Tulu', 'Kannada'], 'Songs in Tulu and Kannada. Seating is first come first served.'],
  [5, 'yakshagana', 'Devi Mahatme Yakshagana', '19:00', '05:00', 'Demo open-air stage', 'Kadri', 0, 'From ₹150', ['Kannada', 'Tulu'], 'Overnight show. The main story begins around 10 PM.'],
  [6, 'kambala', 'Kambala races', '08:00', '17:00', 'Demo Kambala track', 'Moodabidri', 0, '₹50 entry', ['Tulu', 'Kannada'], 'Heats from morning, finals in the afternoon.'],
  [9, 'temple', 'Annual Rathotsava', '17:00', '22:00', 'Demo temple grounds', 'Kadri', 1, '', ['Kannada', 'Tulu'], 'Chariot procession starts at 6 PM.']
];
const ins = db.prepare(`INSERT INTO events(id, owner_id, title, cat, date, start_time, end_time, venue, area, landmark, is_free, price, langs, details, org, phone, created_at, updated_at)
  VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'Demo organiser', '', ?, ?)`);
const now = Date.now();
for (const d of demo) ins.run('e' + crypto.randomBytes(5).toString('hex'), user.id, d[2], d[1], day(d[0]), d[3], d[4], d[5], d[6], d[7], d[8], JSON.stringify(d[9]), d[10] + '\n\n' + note, now, now);
console.log('Added ' + demo.length + ' demo events.');
