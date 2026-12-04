# 3D model credits & licenses

The files in this folder are genuine 3D models downloaded from the
internet (all free-license; redistribution is allowed):

| File | What it is | Source | License |
|---|---|---|---|
| `Soldier.glb` | Rigged, animated soldier (person) — skeleton with Idle / Walk / Run / T-pose animations | three.js examples, `examples/models/gltf/Soldier.glb` (Mixamo origin) — https://github.com/mrdoob/three.js | Free demo asset of the three.js project |
| `sniper-rifle.glb` | Bolt sniper rifle | Quaternius "50 Low-poly Guns" (`q-guns50-sniperrifle-2.glb`) — https://github.com/Touhid-HZ/shooter-asset-library (mirror of https://quaternius.com) | CC0 1.0 Universal |
| `assault-rifle.glb` | Automatic assault rifle | Quaternius "50 Low-poly Guns" (`q-guns50-assaultrifle2-1.glb`) — same mirror | CC0 1.0 Universal |

## Runtime sources

The app loads each model **embedded-first** (base64 inside the single-file
build), then the **local file** (`assets/models/...`), then the **internet
CDN** (jsDelivr, CORS-enabled) when the page is opened from `file://` or
the local file is missing:

- Person: `https://cdn.jsdelivr.net/gh/mrdoob/three.js@r147/examples/models/gltf/Soldier.glb`
- Sniper rifle: `https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/assets/weapons/q-guns50-sniperrifle-2.glb`
- Assault rifle: `https://cdn.jsdelivr.net/gh/Touhid-HZ/shooter-asset-library@main/assets/weapons/q-guns50-assaultrifle2-1.glb`

The engine (three.js r147 + GLTFLoader) is kept as a local copy in
`assets/vendor/` (three.js is MIT — see the license header inside
`three.min.js`), falls back to the jsDelivr CDN, and is embedded in full
inside `sniper-tutor-single.html` together with the three models above.

## Thanks

Support the original creators:

- Quaternius — https://quaternius.com (CC0 low-poly packs)
- Kenney — https://kenney.nl (CC0 packs, mirrored in the same library)
- three.js — https://threejs.org (the WebGL engine, also loaded from the jsDelivr CDN)
