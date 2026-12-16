# Tuneland

Build a song one station at a time and watch it turn into a 3D roller coaster you can ride and share.
Every hill, colour, lamp and tree on the coaster comes from the music.

Live: https://tuneland.vercel.app/ (the earlier block-style look is kept at `/classic/` and on the `voxel-style` branch).

## Run locally

```
npm start
```

Then open http://localhost:4173. Nothing to install: Three.js is vendored in `public/vendor/`.
`npm run check` syntax-checks every script.

## Deploy (Vercel)

1. Vercel → Add New → Project → Import Git Repository → `tuneland`
2. Framework preset: **Other**. `vercel.json` already sets `public` as the output folder.
3. Deploy. Every push to `main` deploys again.

## Cloud (Supabase)

Optional. Without it the game saves in the browser and share links carry the whole song.

1. Create a Supabase project and turn on **Authentication → Sign In / Providers → Allow anonymous sign-ins**.
2. Run `supabase/schema.sql` in the SQL editor (tables, row level security, the ride counter).
3. Put the project URL and the publishable key in `public/js/cloud.js`. Never put the service role key in the site.

With it, progress syncs to an anonymous account, share links are short (`#/c/<id>`), and rides by other people are counted.

## The stations

| Station | What you change | What it changes on the coaster |
| --- | --- | --- |
| Notes | Pitch and length of each note (eighth to whole notes, dotted values) and rests; drag a note's right edge, or press Shift + Left/Right on the selected note, to make it any length in half beats (stretching over later notes covers them) | Track height and length of each stretch |
| Fast & Slow | Tempo (60–160 BPM) | Car speed, how fast trees sway (stars twinkle) |
| Loud & Soft | Each bar soft, medium or loud | Trees, rabbits, boats, the Milky Way; long rests become tunnels |
| Beat | Claps or a drum kit, or your own kick/snare/hi-hat pattern | Lamps beside the track (constellations at night) |
| Chords | A chord per bar | Colour blocks on the bar sleepers, the colour of the sky haze |
| Voices | Bass, accompaniment, harmony | Extra tracks with a partner riding each |
| Timbre | Piano, xylophone, harp, flute | What the melody track is made of |
| Platform | Name, ride, share, save | Ride the coaster and step off at the exit platform |

Environments: meadow, water and starry night. The music rules are the same everywhere; only what shows them changes.

## Also in the park

- **Loading screen**: from the first paint until the park is drawn, the start of the demo song's track with the car and its rider on plain #E5F3FF, drawn beforehand with the game's own models (`tools/loader-render.html`, run by `tools/render-loader.mjs`, packed by `tools/pack-loader.py` into `public/img/loader/`; rendered at 4x and halved for clean edges, with the opening 3 bars only so the track ends cleanly). A percentage shows how much has loaded, and the car sits that far along the track, reaching the end at 100%. Then it fades out.
- **Title screen**: the Tuneland logo over the live 3D park. All five rides turn, and a train of four riders loops a demo coaster (it holds still with Reduce motion on). Press Play, or Enter muted. The line under the buttons reads "No scores and no wrong answers. Just make music and have fun." The browser tab icon is the guide's face. Once you are in, the same logo sits in the top left corner. The title screen's light parts (the Play button, the Enter muted outline) use #E5F3FF, and the demo coaster shows no name sign.
- **Make your rider**: a new rider starts plain, with face, body and legs in #E5F3FF. Random look picks one open choice from every group (never the plain colours).
- **Wardrobe**: change your rider's clothes any time and dress up the guide (colour, eyes, something on top, a name).
- **Explore**: drag to look around the park, scroll or pinch to zoom, Shift-drag to slide; the view buttons do the same.
- **A park of coasters**: every saved coaster is its own land, built in the environment it was made for, with its own stations, path and track. The lands stand roughly in a ring around a central plaza with a fountain, each turned so its entrance faces the middle, with a little randomness so the park is not a perfect circle. The ground and sky blend naturally between lands.
- **Free roaming**: walk anywhere with the arrow keys or WASD, hold **Shift** to run, press **Space** to jump (jumps clear the fences), and press **E** or **Enter** next to a station, its booth or the platform to go in. Out on the plaza the guide stays quiet; inside another coaster's land it talks about that coaster.
- **Compare versions**: in every station a Before / After switch beside the play controls appears once you change something. Before plays your coaster as it was when you came in, After plays it with your changes; switching morphs the track from one shape into the other (or raises the new version into place). The ⏮ button plays from the start.
- **Ride summary**: name your song at the top, then press **Play song** to hear it with a line following the music, or **Download** to save the whole song as a WAV sound file named after it.
- **Since your last ride**: after each ride the summary compares with the previous ride of that coaster: the old track is drawn dashed on the chart and the changes are listed in plain words.
- **Chords you can see**: every bar with a chord gets a carpet of tiny things lying flat under it, warm gold for bright chords and cool blue for gentle ones: little flowers in the meadow, little ripples on the water, specks of light under the stars; when that bar plays, they glow and the sunlight and sky turn warm or cool.
- **Park map**: inside a land the station route shows that coaster's stations; out on the plaza it gives way to a minimap, and the Previous stop / Next stop bar hides too. The map is a picture of the park from above (environments, tracks, booths and rides), turned so up is the way you face. Click it or press **M** for the full map, then pick the central plaza, a coaster or a ride and the guide flies you there. In flight the camera stays locked on you and the guide.
- **Progress per coaster**: Notes, Fast & Slow and Loud & Soft come in order, then the guide flies you to the platform for a test ride. After that first ride the summary has a single Next button, and the guide flies you from the exit platform to Beat and explains that every other station is open in any order. Later rides show the full summary (ride again, save, share). Once you have ridden a coaster, a new one has every station open from the start, but its route shows only the stations you have visited for it. The park music fades out while you board.
- **Rides and music mini-games**: the plaza starts with 2 rides and adds one for each extra coaster, up to 5. Each game is about the music the ride moves to, and your choices change how it moves: Carousel (pick a dance and a speed; the horses jump on the beat, highest on beat 1; then a tap-the-tempo challenge), Ferris wheel (your gold cabin rides as high as the note; then up, down or same), Drop tower (pick the height and speed; the seats climb a rising scale, then you press Drop after four silent beats), Teacups (each cup is a chord; build a waltz and watch each cup spin as its chord plays; then bright or gentle), Swing ride (the louder the music, the further the chairs fly; then louder, softer or the same).
- **Menu**: three parts. Sound and motion (mute, reduce motion, park music and crowd volume); My coasters (the one you are building first, then every saved coaster, each with its name and environment editable in place, plus Load, Copy link and Delete); and Save code (copy, restore or start over).
- **Share links**: a coaster you have shared keeps its link, so you can copy it again from the Platform, the ride summary or My coasters.

## Files

- `public/js/song.js`: song model, demo song, share-link encoding
- `public/js/audio.js`: sampled instruments, the beat clock (the single source of time) and the park music
- `public/js/track.js`: builds the coaster from the song
- `public/js/world.js`: the 3D park, environments and cameras
- `public/js/soft.js`: helpers for the soft low-poly look
- `public/js/avatar.js`: the rider, the guide, the car and the voice partners
- `public/js/parkdecor.js`: park decoration and landmarks
- `public/js/main.js`: screens, stations, rides, sharing, wardrobe and menu
- `public/js/cloud.js`: Supabase auth, profile sync, shared coasters
- `public/js/grid.js`: the keyboard-friendly note grid
- `public/js/store.js`: saving, badges and the word filter
- `public/audio/`: CC0 samples, see `CREDITS.txt`

## Accessibility

Target: WCAG 2.2 AA. Everything works with a keyboard, focus is always visible, every colour comes with a symbol,
targets are at least 24px, reduced motion is honoured (rides use the side view), nothing flashes more than three
times a second, and changes are announced to screen readers. Screens are checked with axe-core.
