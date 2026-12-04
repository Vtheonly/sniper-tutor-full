# PUBG Mobile Sniping Tutor — PC edition

Use your PC to explore lessons about **PUBG Mobile phone gameplay**.

## Open on a PC

Download **sniper-tutor-single.html** and open the downloaded file in Chrome, Edge, or Firefox. The engine and 3D models are embedded; no installation, server, or internet connection is needed. GitHub's file preview does not run the simulator.

Click the range to capture the mouse. **Esc** frees your cursor. If capture is unavailable, use **Mouse: Drag**, drag the range to aim, and use **Space** to fire.

| PC input | Action |
| --- | --- |
| Mouse / arrow keys | Aim |
| Left click while captured / Space | Fire (hold then release in release mode) |
| Right click / F | Scope |
| WASD | Move |
| R | Reload |
| C | Crouch, when enabled by lesson |
| Q / E | Peek, when enabled by lesson |
| V | Switch weapon, when enabled by lesson |
| H | Heal, when enabled by lesson |
| G | Guide |
| M | Switch mouse capture / drag |
| [ / ] | Previous / next lesson |

F and Q/E follow the selected phone Tap, Hold, or Mixed mode. Mixed uses a short press to toggle and a longer press to hold. Esc cancels held inputs and closes the guide or layout editor.

Phone HUD controls, phone settings, and finger placement explanations remain available. **Phone Layout** edits the simulated phone controls with your mouse.

## Development

Serve this directory over HTTP to use `index.html` with local 3D model files, for example `python3 -m http.server 8000`, then open http://localhost:8000/index.html. Opening `index.html` directly can prevent local 3D assets loading due to browser file restrictions; use the single-file edition for offline use.

- `npm ci` — install test tools.
- `npm test` — math, physics, model, and grip checks.
- `npx playwright install --with-deps chromium` then `npm run test:browser` — real browser checks for both editions.
- `npm run build` — regenerate the offline file from `index.html`, CSS, JavaScript, and local GLB models. Edit the modular sources, then rebuild.

Physics and damage are illustrative educational models. Model credits: [assets/models/CREDITS.md](assets/models/CREDITS.md).
