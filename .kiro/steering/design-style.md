---
inclusion: fileMatch
fileMatchPattern: "src/{scene,ui,styles}/**"
---
# Visual design rules (scene + UI)

## Mood
Bright, vivid, cinematic **golden-hour daytime**. A real, natural-looking city: water that reflects the sky, layered trees, warm sunlight, long soft shadows, gentle atmospheric fog toward the horizon. Premium and international, not cartoonish, not a dark "cyber" dashboard.

## Palette tokens (CSS vars in `src/styles/main.css`, mirrored in `src/ui/tokens.ts`)
| Token | Hex | Use |
|---|---|---|
| `--cc-cyan` | `#00C2D1` | primary accent, plan A routes, focus rings |
| `--cc-turquoise` | `#1DE9B6` | operational glow |
| `--cc-gold` | `#FFC94A` | on backup, sunlight accents, verified badge rim |
| `--cc-orange` | `#FF8A3D` | backup low (pulsing), warnings |
| `--cc-coral` | `#FF5E62` | failed / down, plan B routes |
| `--cc-sky-top` | `#4FC3F7` | sky gradient |
| `--cc-sky-horizon` | `#FFD59E` | horizon haze |
| `--cc-ink` | `#12343B` | text (deep teal) |
| `--cc-glass` | `rgba(255,250,240,0.72)` | panel glass |

**Banned:** dark navy backgrounds (#0B1020-ish, #0f172a, #111827...), near-white dominant dashboards, grey corporate UI, neon-on-black. No alcohol imagery anywhere (no bottles, barrels, bars, glasses).

## Overlay rule (hard)
- UI lives only in: left rail (<= 300 px), right rail (<= 300 px), bottom timeline strip (<= 72 px), and small chips. Rails are collapsible to 44 px icon strips.
- >= 60% of the viewport stays clear 3D at 1440x900. No modal over the city during the demo; use chips anchored with `projectNode()`.
- Glass panels: blur 10-14 px, 14 px radius, 1 px gold-tinted border, ink text (AA contrast).

## 3D quality rules
- Well-formed geometry: bevelled boxes (`RoundedBoxGeometry`), lathe/cylinder shapes with enough segments (>= 24), no lumpy noise blobs, no point-cloud planets.
- `MeshStandardMaterial`/`MeshPhysicalMaterial`, PMREM environment, ACES filmic tone mapping, sRGB output.
- Each node kind has a unique silhouette readable from the overview camera; status is shown by emissive accents + small ring gauge, not by recolouring whole buildings.
- Instancing for trees, windows, street lamps. Shadow map <= 2048. Respect quality tiers.
- Motion: ease-in-out, 200-600 ms UI, cascade pulses staggered by depth; honour reduced motion.

## Typography
Inter / system UI. Numbers tabular. Labels <= 4 words. Units always shown.
