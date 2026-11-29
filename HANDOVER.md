# LAST STANDING — Handover Notes

## CANONICAL PROJECT (edit here)
**`/storage/emulated/0/project/` is the single source of truth.** Edit
`app/src/main/assets/index.html` here; all future builds/installs are made from
this folder. Do not edit the old Termux copy — it is only a build cache mirror.
- Build: `cd /storage/emulated/0/project && bash gradlew assembleDebug --offline`
  (`./gradlew` has no exec bit on shared storage; use `bash gradlew`).
- Install: `adb -s 127.0.0.1:5555 install -r app/build/outputs/apk/debug/app-debug.apk`
- Bump `versionCode` in `app/build.gradle` every time `index.html` changes, otherwise
  the live WebView keeps its cached copy (`.vc` file in the app's external files dir).
- Verify after opening the game (do not force foreground):
  `adb -s 127.0.0.1:5555 logcat -d -s HERO3D_JS | grep LS_RES`
  Expected on the 1600x720 display: `dpr=2 cv=1600x720 css=800x360`.
- Current installed build: **5.7 / code 50**. Native 2× render + anisotropic GLB textures;
  all `shadowBlur` sites capped at 2px via `fxBlur()`.
  **Lag killer:** rolling 45-frame monitor (`LS_LAG` log) auto-downshifts 3D pixel ratio
  2 → 1.5 → 1.25 and zeroes blur under load, then recovers when frame time drops.
  **Loading system:** HTML boot spinner (`#boot`) + in-canvas island/parkour loading overlay
  with spinner/progress while the map GLB is prepared.
  APK also at `LAST-STANDING-v5.2.apk`.
- **v5.3:** Settings → `GRAPHICS` now opens a dedicated **Graphics page** with quality
  segments (LOW/MED/HIGH), GLOW toggle, LAG KILLER toggle, live 2D/3D/LAG status and BACK.
  Persisted as `SAVE.glow` / `SAVE.lagKiller` (old saves default to ON).
  APK also at `LAST-STANDING-v5.3.apk`.
- **v5.4:** Building flicker/z-fighting fix — gameplay camera near plane raised to `1` (BR),
  far clipped by the new **VIEW DISTANCE** setting (NEAR 720 / MED 1300 / FAR 2100 for BR),
  fog fades geometry before the clip plane, BR bounding spheres computed, polygon offset on
  opaque BR materials. Graphics page gained a `VIEW DISTANCE` row persisted as `SAVE.viewDist`.
  APK also at `LAST-STANDING-v5.4.apk`.
- **v5.5 — real building-glitch root-cause fix:** the island GLB contains 41 cells with
  `HI` groups, `LOD1` meshes and `COL` collision meshes stacked in the same place.
  A LOD controller (`brBuildLOD`/`brUpdateLOD`) now shows only one detail level per cell
  with hysteresis at the GLB's `minDistance=180`, and hides all `COL` meshes.
  `brBuildHF` now uses ground materials only (all `BR2_*` building/collision materials
  excluded) so the camera can no longer ride/clip through rooftops.
  Added Graphics page features: `SHOW FPS` counter (live FPS/LAG/3D/DIST status) and
  `RESET` button restoring all graphics defaults. APK also at `LAST-STANDING-v5.5.apk`.
- **v5.6 — building appearance/LOD fix + Custom HUD:** the GLB's `LOD1` meshes have baked
  world-space vertices and no node transform, so `getWorldPosition()` returned the origin
  for every cell and switched all building LODs together. `brBuildLOD()` now uses the geometry
  bounding-box center (world matrix applied) for per-cell distance hysteresis; the BR group's
  world matrices are updated before LOD setup. Settings gained a dedicated `CUSTOM HUD` page:
  STYLE (CLASSIC/COMPACT/MINIMAL), POSITION (TOP/MID/LOW), SHOW STATS/PROGRESS/CONTROLS,
  OPACITY (FULL/SOFT/FAINT) and RESET. Persisted as `SAVE.hudStyle/hudPos/hudStatsOn/
  hudProgress/hudControls/hudAlpha`; applied live in `drawHud()`/layout. APK: `LAST-STANDING-v5.6.apk`.
- **v5.7 — BACK button + remaining building glitch:** `closeSubPages()` had become
  self-recursive (an earlier global `graphicsOpen=false` replacement rewrote its own body),
  so BACK froze on Graphics/HUD pages; restored to `graphicsOpen=false; hudOpen=false;`.
  The GLB also contains a legacy whole-city building mesh (`BR_Building_Mat` /
  `BR_Concrete_Mat`) overlapping the newer per-cell `BR2` buildings — both hidden at load.
  Blanket `polygonOffset` was removed. `brBuildHF()` now rasterises ground materials only
  (`BR_Terrain_Mat`/`BR_Road_Mat`/`BR_Sand_Mat`), so the camera can no longer snap onto
  rooftops/trees/rocks. Building LOD hysteresis widened to `1.35 / 0.75` to stop flapping.
  APK: `LAST-STANDING-v5.7.apk`.

## Current state
- Android WebView + Three.js game. Package: `com.skybytegames.laststanding`, label `Last Standing`.
- Main game file: `app/src/main/assets/index.html` (single embedded `CYBER_B64` GLB, three inline scripts).
- `MainActivity.java` loads live `index.html` from the app's external files dir via `file://`
  and bridges console messages to logcat tag `HERO3D_JS`.
- Manifest is `sensorLandscape`, fullscreen/immersive flags in Java. Version `5.7` / code `50`.
- Java source lives at `app/src/main/java/com/skybytegames/laststanding/html/MainActivity.java`;
  launcher icons at `app/src/main/res/mipmap-*`. Stale `com/stickman` sources were removed.

## Work already applied
- 2D gameplay path replaced by a real 3D third-person render path (`LobbyWorld3D.renderTPP`) using the supplied GLB runner, pooled platforms/hazards/coins/shadows/bars, smoothed orbit camera and touch-drag camera control (`camOrbit`).
- Original FPP path restored and kept (`SAVE.fpp`, Settings → FIRST PERSON). FPP eye camera now reads `camOrbit.yaw/pitch` so touch drag rotates view.
- Default view switched back to FPP (`fpp:1`) to match the latest project brief.
- Character rig repair, real animation clips, no canvas mirror flip, natural face yaw.
- Smooth hero rotation, joystick/jump/pause separation, Q/E + arrow keyboard camera fallback.
- Defensive hand/arm/leg mesh visibility repair in `Hero3D`.
- Object pooling, shared materials, render throttling, inline JS syntax validated, `CYBER_B64` count = 1, layout guard = 1.

## v3.8 — match polish + first-person hands
- New procedural 3D first-person arms/hands (`buildHands/hands/drawHands` in `LobbyWorld3D`): own scene, camera and lights, drawn in a second pass with depth cleared (never clips into the map). No extra GLB; `CYBER_B64` count still 1.
- Hand animation: equip rise-in at match start, idle breathing + finger flex, run swing/bob, jump snap-up and open hands, fall lift, landing dip + squeeze (spring), look-inertia trailing, strafe lean.
- Used by both the 3D parkour map (`renderMap`) and the side-scroll FPP (`renderFPP`); old 2D canvas gloves only remain as a fallback if WebGL hands fail.
- Map match visuals: lights no longer dimmed to 0.42x (brighter course), distance haze (fog), speed-based FOV kick, strafe camera lean, cached vignette and speed/fall streaks (`drawMatchFX`).

## v3.9 — professional lobby pages
- All lobby pages now use the full-screen page framework (`FULL_PAGES`): STORE, PROFILE (RANK), LEADERBOARD, VAULT plus new/redesigned EVENT, DAILY, MISSION, SPIN, FREE, FRIENDS, NEWS. SETTINGS restyled (switch rows, quality segments).
- Shared widgets: `pageBtn`, `pageTag`, `pageBar`, `pageCheck`, `rewardChip`, `textWrap`; animated page frame (pattern + sheen), slide/fade entry, toasts now drawn above pages.
- Real logic (saved in `SAVE`): Daily Rewards 7-day streak (`dailyStamp/dailyStreak`), one free Lucky Spin per day with animated wheel (`spinStamp`), Missions with claim flags (`mClaim`, `totalRuns`), Special Event claim, Free Rewards hub, Friends = local ghost-runner challenges (no online features).
- Lobby routing: left DAILY/bottom REWARDS -> DAILY, bottom MISSION -> MISSION, right cards -> EVENT / SPIN / FREE. Right-panel progress bars and alert dots are now real.

## v4.0 — sizing + icons
- Text scale `fs()` raises tiny labels (<13px) for phone readability; pages that fit no longer scroll (fixes Store top being cut by a 16px drag).
- 20 new `uiIcon` glyphs (person, users, shirt, palette, bolt, clover, target, trophy, calendar, flame, lock, check, star, note, speaker, eye, monitor, medal, flag); every menu/page/setting/achievement/mission now uses a matching icon (`friends` is now the two-people glyph).
- Store (all tabs) and Vault stretch to the available height; reward chips auto-widen for coin+gem combos. Tested at 1600x720 (VW=1200 logic width).

## v4.1 — Battle Royale island map
- New asset `app/src/main/assets/battleroyale-map.glb` (1000x1000 island, 2 mountains, city, roads, foliage; ~2.7 MB). Parkour map is unchanged.
- Settings → MATCH MAP (PARKOUR / ISLAND), saved in `SAVE.map`. The island GLB loads lazily only when ISLAND is selected.
- `LobbyWorld3D.loadBR/brBuildHF/brHeight`: at load time the visible mesh (water + foliage skipped) is rasterised into a 2 m height field; `brStep()` in index.html walks on it (13 m/s, slope limit blocks tall walls, jump + double jump).
- Water slab is lowered 0.8 m at load (its top face was coplanar with the terrain and hid it). Camera far = 2600, fog 320-1700 on this map.
- Spawn = highest point of the island (mountain peak), looking toward the centre. This is an exploration/preview mode: no checkpoints, enemies or loot yet.
- versionCode 34 / versionName 4.1 (needed so the live copy of assets in the external files dir refreshes).

## Known pending / needs verification
- A blank-screen report appeared while testing in **portrait** on the device. Landscape is the intended mode; verify after installing this build and rotating to landscape.
- FPP touch-look and hand rig need one more real-device pass.
- Full Capacitor/Vite modular rewrite from the latest brief was **not** performed; this remains the existing WebView/Three.js project with the original design preserved.
- Do not add a second character GLB or a second gameplay scene; keep the single embedded `CYBER_B64`. (Map GLBs such as parkour-map.glb / battleroyale-map.glb are separate files.)

## Build / install
```bash
cd /data/data/com.termux/files/home/html_stickman_apk
./gradlew assembleDebug --offline --console=plain
adb -s 127.0.0.1:5555 install -r app/build/outputs/apk/debug/app-debug.apk
adb -s 127.0.0.1:5555 shell "am start -n com.quranly.stickmanhtml/com.stickman.html.MainActivity"
```

## Validation commands
```bash
python - <<'PY'
import re
s=open('app/src/main/assets/index.html',encoding='utf-8').read()
print(s.count("var CYBER_B64='"), s.count("if (R && typeof layoutUI === 'function') layoutUI();"))
PY
node --check <extracted_inline_js>
```
