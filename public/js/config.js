// Tuneland — shared constants.
// Every visual on the coaster is derived from music data using these rules.

export const GAME_NAME = 'Tuneland';

// Space rules (the core mapping): forward = time, up = pitch.
export const BEAT_LEN = 2;          // world units per beat, fixed for every tempo
export const SEMITONE_H = 0.42;     // world units per semitone of pitch
export const BASE_PITCH = 60;       // C4 sits at TRACK_BASE height
export const TRACK_BASE = 3;        // height of C4 above the ground
export const BEATS_PER_BAR = 4;     // 4/4 only

// Pitches available in the first round: C D E G A pentatonic, two octaves + top C.
export const SCALE = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function noteName(midi) { return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1); }

// One fixed colour per pitch class, plus a symbol so colour is never the only cue (WCAG 1.4.1).
export const PITCH_STYLE = {
  0: { color: '#E4505D', symbol: '■', word: 'square' },   // C
  2: { color: '#F08A2C', symbol: '●', word: 'dot' },      // D
  4: { color: '#E8B923', symbol: '▲', word: 'triangle' }, // E
  7: { color: '#2FA37A', symbol: '✚', word: 'cross' },    // G
  9: { color: '#4B78DB', symbol: '◆', word: 'diamond' },  // A
};
export function pitchStyle(midi) { return PITCH_STYLE[midi % 12] || { color: '#999999', symbol: '○', word: 'ring' }; }

export const TEMPO = { min: 60, max: 160, default: 96 };

export const LENGTHS = [
  { beats: 0.5, name: 'Short', detail: 'half a beat' },
  { beats: 1, name: 'Beat', detail: 'one beat' },
  { beats: 2, name: 'Long', detail: 'two beats' },
  { beats: 4, name: 'Very long', detail: 'four beats' },
];

export const INSTRUMENTS = {
  piano: { label: 'Piano', samples: [53, 57, 61, 65, 69, 73, 77, 81, 85, 89], dir: 'piano', release: 0.25 },
  xylophone: { label: 'Xylophone', samples: [55, 60, 67, 72, 79, 84], dir: 'xylophone', release: 0.12 },
};

export const ENVIRONMENTS = {
  meadow: { label: 'Meadow', available: true },
  water: { label: 'On the water', available: false },
  stars: { label: 'Starry night', available: false },
};

// Palette (editable from the admin page later).
export const PALETTE = {
  // After mesq.me: cobalt-to-sky gradient with a pink haze at the horizon, mint ground, ink and paper.
  skyTop: 0x1f63f2, skyLow: 0x72c6ff, haze: 0xffb8dc, sky: 0x4f95f7, skyHorizon: 0xc9d4ff,
  grass: 0xb7cbff, grassDark: 0xabc1fb, soil: 0x8c7fc0,
  rail: 0x1b1540, plank: 0xfffdf6, sleeper: 0x3a3270, pillar: 0xf6f6f4, restStrip: 0xc9c4da,
  trunk: 0x3a3270, leaf: 0x3fb8a0, leafLight: 0x6fd8c2, stem: 0x2e8f7e, path: 0xfff4e8, car: 0xffd23a,
};

// Accessibility: anything that flashes must stay at or below 3 flashes per second (WCAG 2.3.1).
export const MAX_FLASH_HZ = 3;
