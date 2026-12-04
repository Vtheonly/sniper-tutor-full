# Real 3D models — how they load & how the person holds the rifle

This version of the tutor renders with **real 3D models downloaded from
the internet** instead of the hand-drawn 2D silhouette:

- a **real rigged person** (`assets/models/Soldier.glb`, Idle/Walk/Run
  animations, Mixamo skeleton),
- **real rifles** (`assets/models/sniper-rifle.glb`,
  `assets/models/assault-rifle.glb`, Quaternius, CC0),
- rendered by **three.js r147** (classic build from the jsDelivr CDN),
  while the original 2D canvas renderer remains as a fallback
  (top bar `3D` button toggles between them).

## 1. How the models are loaded

`js/render/three3d/loader3d.js` tries, for every model:

1. **embedded** — `window.ST_EMBEDDED_MODELS[key]`, a base64 GLB baked
     into the page by the single-file build. Decoded straight to an
   `ArrayBuffer` and parsed — no `fetch()`, no server, no internet:
   this is what makes `sniper-tutor-single.html` work offline on phones
   (including Android `content://` pages), then
2. **the local file** `assets/models/<name>.glb` (works when the folder
   is served over HTTP, e.g. `python3 -m http.server`), then
3. **the internet** — the jsDelivr CDN mirror of the original repository
   (CORS-enabled, so it also works when you just double-click
   `index.html`).

The engine itself (three.js r147 + GLTFLoader) follows the same idea:
local `assets/vendor/` copy first, then CDN — and it is fully embedded
in the single-file build.

The "3D Models" panel (top bar → **Models**) shows which source was
actually used for each model (`embedded` / `local` / `internet`).

## 1b. Muzzle direction — the verified convention

Both rifles were **ground-truth checked** by rendering the raw GLBs with
marker spheres at each end: the **muzzle is on the model's +X end**, the
stock on −X. Therefore `MODELS.<SR|AR>.axisFlip` is `false` (the +X long
axis is rotated onto the rig's forward −Z) and the anchor fractions run
**positive toward the muzzle**: `gripFrac` negative (pistol grip near the
butt), `foreFrac` positive (support hand on the handguard), `muzzleFrac = 1`
(barrel tip). A regression test in `tests/run-tests.js` asserts this
convention, so a future model swap cannot silently flip the rifle again.

## 2. How the person holds the weapon (the actual technique)

Implemented in `js/render/three3d/grip3d.js` + `weapon3d.js`:

1. **Bone parenting** — the rifle is added as a *child of the person's
   right-hand bone* (`mixamorig:RightHand`). Whatever the wrist does,
   the weapon follows. This is how real games attach weapons.

2. **Grip anchor at the wrist** — every rifle has three *anchor points*
   on its long axis (`MODELS.<SR|AR>.anchors` in `config3d.js`, positive
   toward the muzzle, see §1b):
   - `gripFrac` — the trigger grip, parked exactly at the right wrist;
   - `foreFrac` — the handguard, where the left support hand lands;
   - `muzzleFrac` — the barrel tip, used for the muzzle flash position.

3. **Barrel aligned to the aim** — every frame the whole rig is rotated
   so the barrel points along your current aim direction (world-aligned,
   so the rifle stays steady instead of swinging with the animation).

4. **Arm-pose override** — right after `mixer.update()` the right-arm
   chain (`RightArm → RightForeArm → RightHand`) is driven to a fixed
   "carry" pose, so the wrist — and therefore the rifle — holds still
   even while the Idle/Walk/Run clips are playing. The spine follows the
   aim pitch, so the shooter leans into the shot.

5. **Left hand on the handguard** — the left *forearm bone is aimed
   mathematically* at the rifle's fore-grip anchor (a quaternion
   "aim the bone at this world point" op), producing a believable
   two-handed hold without any mocap data.

## 3. Tuning the hold ("calibration")

Every number above is live-tunable in the **3D Models** panel
(Grip calibration): sliders for arm rotations, wrist offset, rifle
position/rotation/scale, first-person view-model placement. Changes
apply instantly and are saved in `localStorage`.

- **Reset defaults** restores the shipped values.
- **Copy grip JSON** exports the whole calibration (paste it into the
  URL as `?grip64=<base64>` to share a tuning).
- **defaults**: `js/render/three3d/config3d.js` → `ST.THREE3D.GRIP`.

## 4. Using your own models

Add an entry to `ST.THREE3D.MODELS` (local path + CDN URL +
`targetLength`), drop the `.glb` into `assets/models/`, and the loader
picks it up. Rigged models from Mixamo work out of the box for the
person (bone names are matched tolerantly in `loader3d.findBone`).

## 5. First-person view

When the tutor switches to FPP/unscoped, the *same* rifle is re-parented
to the camera with view-model offsets (`GRIP.view`) — the real rifle
model appears bottom-right, exactly like PUBG's hip-fire view. When
scoped, the classic scope overlay takes over.

## 6. Licenses

See `assets/models/CREDITS.md`. Short version: rifles are **CC0**
(Quaternius), the soldier is the free three.js demo character,
three.js itself is MIT.
