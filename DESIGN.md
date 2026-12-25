# DESIGN.md — Rara Avis

Status: the phone screens follow this file as approved by the app's author in December 2026. Dark mode, the computer layout, the other exercise screens, and motion were built from it without a separate review.

## Direction

**Direction** · deal 2c728905, material 2/3 azulejo → "a tiled wall that the reader fills in, one word per tile"

- Scene · a reader on the sofa in the evening, book in one hand, phone in the other; ten minutes of study the next morning.
- Built · rank #3 of 7 (road not taken, #1: cream book page, serif, terracotta accent).
- Type · Gentium Book Plus for everything. Reason: entries print IPA, Latin, and Greek, and it has the full IPA set and polytonic Greek. Shortlist was Gentium Book Plus, Alegreya, Literata.
- Palette · committed: white tin glaze ground, cobalt panels, one glaze yellow for the main action and for "right".
- Structure · app shell with today's list as a timeline and the entry as the inspector; the opening screen leads with today's session and the words most likely to slip.
- Signature · every saved word is a square picture tile. The tile is painted blue and white until the word is known, then it takes its real colors. The library is the wall.

## Code tokens

CSS custom properties on `:root` in `css/app.css`, named by role as below. Component code uses no other color, size, or radius values. Dark mode swaps the same roles under `prefers-color-scheme: dark`.

## Fonts

- `--f`: "Gentium Book Plus", "Gentium Plus", Georgia, serif. Weights 400 and 700, real italics. `font-synthesis: none`.

## Type scale

| Role | Size / line | Weight | Use |
| --- | --- | --- | --- |
| display | 38 / 42 | 700 | head word on an entry and in an exercise |
| heading | 22 / 28 | 700 | screen titles, section headings |
| prompt | 22 / 32 | 700 | the sentence in an exercise; typed answer (400) |
| body | 18 / 27 | 400 | meanings, origins, facts, buttons |
| small | 15 / 21 | 400 | sources, credits, labels, nav; the clue above the crossword's keys (15 / 20) |
| number | 11 / 11 | 400 | the number in a crossword square, and nowhere else |

Labels are sentence case and untracked. IPA is set in the same face.

## Color

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--ground` | #F5F7FB | #0C1433 | page |
| `--surface` | #FFFFFF | #141F4A | fields, blank tiles, bars, choices |
| `--line` | #D3DAE8 | #2A3A73 | hairlines, gaps between tiles |
| `--accent` | #1B3C9E | #B7C7FF | links, outline buttons, current nav item, focus ring (light) |
| `--panel` | #1B3C9E | #2A4FC4 | filled panels and primary buttons |
| `--on-panel` | #FFFFFF | #FFFFFF | text on a panel |
| `--wash` | #E6ECF9 | #1B2B63 | quoted sentence, selected segment |
| `--text` | #131A2C | #EEF2FF | text |
| `--text-2` | #48536A | #AAB6DA | secondary text |
| `--yellow` | #F2C230 | #F2C230 | the main action on a panel, "right", focus ring (dark) |
| `--on-yellow` | #131A2C | #131A2C | text on yellow |
| `--no` | #6A2C5B | #F0B4E0 | "not yet", always with a cross icon and the words |
| `--paint` | #1B3C9E | #2A4FC4 | the blue of a tile that is still being learned |
| `--paper` | #FFFFFF | #FFFFFF | behind a drawing with a clear ground, so dark lines can be read in dark mode |

Origin: Portuguese blue-and-white tile, cobalt oxide on white tin glaze, with the antimony yellow and manganese of 17th-century polychrome tiles. State is never shown by color alone: a known tile also has a check, "right" and "not yet" have an icon and words.

## Spacing

4, 8, 12, 16, 24, 32 (`--s1` to `--s6`). Screen side padding 16. Gap between tiles 3.

## Alignment and keylines

One left keyline at 16. List rows: tile at the keyline, text on a second keyline at 16 + 56 + 12. From 900 px wide: a 104 px rail, a 420 px list column, and the entry in a column of at most 640 px.

## Radii

`--r-tile` 3 (tiles, panels, pictures, notices). `--r-ctl` 8 (buttons, fields, segments, choices).

## Borders and depth

1px `--line` hairlines. No shadows.

## Icons

Inline SVG from `src/ui/icons.js`, 24 box, 1.75 stroke, round caps, `currentColor`. No emoji.

## Components

- Button: height 56 (primary) or 48 (`md`), radius 8, body size. Primary is `--panel` with white text. On a panel the main button is yellow. Secondary is a 1px accent outline. Danger is a 1px `--no` outline.
- Field: height 52, surface ground, 1px line, radius 8.
- Picture frame: full width, radius 3, the picture's own shape between 1:1 and 2:1, at most 60% of the screen's height. The picture is shown whole. Space beside a tall picture is `--wash`.
- Tile: square, radius 3, picture cover-cropped around the part that shows the word (`picture.focus`), above the name on the library wall. Not known: grayscale picture screened over `--paint`. Known: full color plus a yellow corner with a check. No picture: surface ground with the word.
- Wall: 3-column grid, gap 3, line-colored ground.
- Choice: surface ground, 1px line, min height 56; right is yellow with bold text, wrong is `--no` outline and text.
- Bottom nav on phones, left rail from 900 px: icon above label, current item bold with a 3px accent bar.
- Crossword: only the squares of the words are drawn, as 38 px tiles (48 px from 900 px wide) with a 1px `--accent` line. The current word is `--wash`, the current square `--panel`. A wrong letter after Check is `--no` with a line through the square; a shown letter has a small corner. A solved grid turns yellow square by square. Below it: the clue on `--wash` with an arrow on each side, then letter keys (48 px high, surface, 1px line, radius 8) on touch screens only, then the list of clues. On the opening screen it is a `feature` row with the grid in small.
- Place card (Progress, the place game): heading row with the stage name and the balance; the room canvas in a `--wash` frame with a 1px line and radius 3; the summary sentence; the daily upkeep in small secondary text; Build (primary, md) and Look closer (secondary, md) in a two-column grid with gap 12.
- Build list: the existing list rows, with a 56 px picture box (surface, 1px line, radius 3, picture contained within 48 px) in the tile column and the price on the right in small text. A row he cannot pay for yet keeps its press feedback, has `aria-disabled`, secondary text, a half-faded picture, and the words "N points more needed." It opens and closes by height.
- Look closer: the canvas fills a `--wash` band of min(70vh, 640 px) in the home's own shape (62% of the screen's height on a phone held upright, from 2026-12-24), opening with the home filling the band's height (`openingZoom` in `src/core/place-draw.js`), with Zoom in and Zoom out icon buttons (48 px, surface, 1px line, accent icon) at the top right; a tapped thing shows in a notice at the bottom of the band; lists of the things below.
- Things in the place: worn things are drawn grey at 45% opacity; things from words not known now take the tile's blue-and-white treatment (grey screened over `--paint`). No other color is added.
- Switch, press feedback, focus ring, text links: the better-design interaction kit (`css/interaction-kit.css`, `src/vendor/interaction-kit.js`), with `--ui-focus-ring` and `--ui-switch-on` mapped to the tokens above.

## Motion

- Every control uses the interaction kit's press: it compresses a few pixels with a fill step and springs back with about 1% overshoot. Text actions dim. Switch thumbs travel.
- A new exercise or feedback screen enters with a 220 ms rise of 8 px (`entryin`), eased `cubic-bezier(0.2, 0, 0, 1)`.
- The time bar's width eases over 260 ms. The 4-second wait bar before choices fills linearly.
- Reduced motion: the rise and the skeleton pulse are removed; press fills, focus rings, and the wait bar remain.
- The place game: Build opens by height over 320 ms with the kit's ease-out. A new or restored thing drops 24 scene units with an ease-out over 400 ms, then squashes about 12% and recovers over 180 ms. The reader at the desk rises and falls 2 scene units on a 4-second cycle. Drawing stops when the canvas is off screen or the page is hidden. Reduced motion: no drop, squash, or rise; Build opens at once.
- A solved crossword: each square turns yellow and grows from 86% over 420 ms, 45 ms later for each step from the top left. Reduced motion: it is yellow at once.
- Not built: the color spreading across a tile when a word becomes known.

## Voice and copy

Plain sentences. No introductions that restate a heading. Every part of an entry names its source. American spelling.

## Prohibited in this project

Cream paper grounds, terracotta accents, tracked capital labels, rows of dots standing for a number, shadows, emoji.

## Discrepancies and exceptions

- `mockups/look-v1.html` uses the older token names (`--glaze`, `--tile`, `--grout`, `--cobalt`) and the spelling "colour". The app is the reference now.
- The motion probe (2026-12-04) reports two errors that are left as they are. The "Skip to the main part" link has no press feedback, because it is off screen until a keyboard focuses it, so a pointer cannot press it. The two fields under "Add the sentence you read it in" show no focus style to the probe, because the disclosure is closed and they cannot take focus until it is opened (checked: `focus()` fails while it is closed).
- Layout was checked from screenshots at 375 by 812 and 1280 by 800. `check_layout.py` was not run.
