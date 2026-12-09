// Player profile, progress and saved coasters.
// v1 keeps everything in the browser; the same interface will be backed by Supabase once keys are set.
import { clampSong, emptySong, toBase64Url, fromBase64Url } from './song.js';
import { defaultLook, defaultGuide } from './avatar.js';

const KEY = 'tuneland.v1';

export const ACHIEVEMENTS = [
  { id: 'first-ticket', name: 'First Ticket', how: 'Finish setting up your rider.', reward: 'Badge' },
  { id: 'station-pitch', name: 'Notes Explorer', how: 'Finish the Notes station.', reward: 'Badge' },
  { id: 'station-tempo', name: 'Fast & Slow Explorer', how: 'Finish the Fast & Slow station.', reward: 'Badge' },
  { id: 'station-dynamics', name: 'Loud & Soft Explorer', how: 'Finish the Loud & Soft station.', reward: 'Badge' },
  { id: 'station-beat', name: 'Beat Explorer', how: 'Finish the Beat station.', reward: 'Badge' },
  { id: 'station-chords', name: 'Chords Explorer', how: 'Finish the Chords station.', reward: 'Badge' },
  { id: 'station-voices', name: 'Voices Explorer', how: 'Finish the Voices station.', reward: 'Badge' },
  { id: 'station-timbre', name: 'Timbre Explorer', how: 'Finish the Timbre station.', reward: 'Badge' },
  { id: 'silent-tunnel', name: 'Silent Tunnel', how: 'Leave a rest longer than one beat so your coaster runs through a tunnel.', reward: 'Badge' },
  { id: 'into-the-blue', name: 'Into the Blue', how: 'Use a gentle (minor) chord.', reward: 'Badge' },
  { id: 'all-five', name: 'All Five', how: 'Use all five notes C, D, E, G and A in one melody.', reward: 'Note crown hat' },
  { id: 'first-ride', name: 'First Ride', how: 'Ride your own coaster from start to finish.', reward: 'Headphones, the drum kit and all seven notes' },
  { id: 'second-song', name: 'Second Song', how: 'Save two coasters to My coasters.', reward: 'Harp' },
  { id: 'night-owl', name: 'Night Owl', how: 'Save three coasters to My coasters.', reward: 'Starry night' },
  { id: 'full-scale', name: 'Full Scale', how: 'Use all seven notes, C D E F G A B, in one melody.', reward: 'Flute' },
  { id: 'remixer', name: 'Remixer', how: 'Remix a coaster someone shared with you.', reward: 'Badge' },
  { id: 'first-share', name: 'First Share', how: 'Create a share link for your coaster.', reward: 'Badge' },
  { id: 'crowd-pleaser', name: 'Crowd Pleaser', how: 'Other riders take your shared coasters for 10 rides in all.', reward: 'Badge' },
];

function riderCode() { return 'Rider-' + String(Math.floor(1000 + Math.random() * 9000)); }

export function freshProfile() {
  return {
    id: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()),
    name: '', code: riderCode(), look: defaultLook(), guide: defaultGuide(), env: 'meadow', created: false,
    song: emptySong(), stations: {}, achievements: [], coasters: [],
    settings: { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, muted: false, musicVol: 70, crowdVol: 100 },
  };
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY); if (!raw) return freshProfile();
    const p = { ...freshProfile(), ...JSON.parse(raw) };
    return tidy(p);
  } catch { return freshProfile(); }
}
// Older saves: badges that no longer exist (Long & Short merged into Notes) are dropped, so counts stay right.
// Coasters made before progress was kept per coaster take the progress you had then.
function legacyProgress(p, s) {
  if (!s || s.progress) return;
  s.progress = {}; for (const [id, v] of Object.entries(p.stations || {})) if (v?.done) s.progress[id] = true;
  s.rode = !!p.stations?.platform?.rode;
}
function tidy(p) { p.song = clampSong(p.song); legacyProgress(p, p.song); (p.coasters || []).forEach(c => legacyProgress(p, c)); p.achievements = (p.achievements || []).filter(id => ACHIEVEMENTS.some(a => a.id === id)); delete p.stations?.length; return p; }
export function save(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full or blocked */ } }

export const displayName = p => (p.name || '').trim() || p.code;

export function unlock(p, id) {
  if (p.achievements.includes(id)) return null;
  p.achievements.push(id); save(p);
  return ACHIEVEMENTS.find(a => a.id === id);
}

export function fromData(d) { const p = { ...freshProfile(), ...(d || {}) }; return tidy(p); }
export function saveCode(p) { return 'TL1.' + toBase64Url(JSON.stringify(p)); }
export function restoreCode(text) {
  const t = text.trim(); if (!t.startsWith('TL1.')) throw new Error('That does not look like a Tuneland save code.');
  const p = { ...freshProfile(), ...JSON.parse(fromBase64Url(t.slice(4))) }; return tidy(p);
}

// Very small word filter for names and titles shown on share pages.
const BLOCK = ['fuck', 'shit', 'bitch', 'cunt', 'nigg', 'fag', 'slut', 'whore', 'dick', 'pussy', 'rape'];
export function cleanText(s, max = 30) {
  let t = String(s || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const low = t.toLowerCase();
  if (BLOCK.some(w => low.includes(w))) t = '';
  return t;
}
