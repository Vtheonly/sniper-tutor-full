# PC simulator delivery and verification — 4 December 2026

## Repository recovery

- Starting `main`: `36cca52afd0fd4525087d25cc71eb1352fdfe938`.
- PR #1 was merged as `6e68251fa578551bc0d45c18cafd21e53d1f5004`.
- `fix/pc-simulator` ended at `00f21502946f101c378a69562bfcdb65adc1d89d`. Its complete history is an ancestor of the starting `main`; it has no unique changes to preserve.
- The latest main commit removed `sniper-tutor-single.html`. Building recreated an untracked file, which the old `git diff` CI step did not detect. The offline edition is restored and tracked.
- No previous simulator checkout, uncommitted changes, or unreachable simulator commits were available in the attached workspace. The reported follow-up panel fixes and controlled-clock tests were absent from the published repository, so they were implemented on top of the existing sources.
- Main's failing Actions run `47418863448` failed at the Mixed peek assertion (`0 !== -1`), after the unit/build checks passed. Its test used wall-clock timing around a 220 ms threshold while slow rendering delayed keyboard events.

## Changes

Published implementation: `08948b551f9bba8e5ce2038ff2be4cc797392db5`. Subsequent verification commits synchronize the capture warmup with the pointer-lock handler. The delivery pull request records all published commit IDs.

- Models now cancels held movement/fire/scope inputs, exits mouse capture, blocks gameplay keyboard/mouse/wheel/gyro input, and closes with Escape or its close button. Closing releases panel focus and restores normal range input.
- Guide, Phone Layout and Models close one another when opened, preventing a hidden panel from retaining control. Focusing menu controls also cancels previously held gameplay inputs.
- Removed three calls to an undefined `syncToggleState` function. Both 3D toggles use the renderer's existing synchronization method. Model status remains populated after calibration resets; closing Models restores automatic animation.
- Touch Mixed peek toggles off on the second short tap. Canceled scope/peek touches release their state. Overlapping Hold/Mixed peek inputs restore the still-held direction when the other direction is released.
- Pressed phone HUD buttons preserve their centering instead of jumping when the pressed scale transform is applied.
- In small landscape viewports, the trajectory inset sits between the two phone-control clusters and no longer covers Scope.
- Bundled the existing KaTeX 0.16.11 renderer and WOFF2 fonts locally. The offline builder embeds them, preserving formatted equations in both editions without CDN access. Its MIT license is included.
- `npm run build:check` compares the existing offline file against the generated content without creating or rewriting it. CI now fails on either a missing or stale artifact.
- Browser tests use a controlled clock to exercise both sides of the 220 ms boundary, retain real keyboard/mouse/touch dispatch, inspect runtime and console errors, and capture screenshots/diagnostics. CI uploads browser results for seven days.

## Verification

| Area | Evidence |
| --- | --- |
| Unit checks | 84 passed: math, raycasts, ballistics, damage, target zones, presets, optics, model registry, control direction, grip parsing/merging/export |
| Local browser result | 960 assertions passed across the complete desktop and mobile suite; no runtime/console errors |
| Desktop editions | Modular HTTP page and standalone `file://` page |
| Desktop interaction | Real mouse capture/fire/scope/Escape, drag aim, arrow aiming, WASD movement, normalized diagonal speed, crouch, AR automatic fire, reload, weapon-switch/release-shot gating |
| Mouse camera | Drag motion is checked end to end. Captured motion is sampled during its real mousemove event because headless CDP adds synthetic reverse cursor-warp events |
| Timing | Tap/Hold/Mixed keyboard and touch behavior, including 219 ms versus 220 ms; overlapping held peek directions; blur and touch cancellation |
| Panels | Models/Guide/editor input isolation, focused-slider Escape, close-button recovery, armed-shot cancellation, mutually exclusive panels |
| 3D | Models finish loading; scene contains geometry; frame count advances; both 3D/2D switches work; Idle/Walk/Run/T-pose/Auto previews and grip calibration/reset work |
| Lessons/content | All ten lessons load in both editions; all mobile lesson guides retain phone gameplay content; phone settings remain interactive |
| Layout | Desktop toolbar at 1024/1366/1920 px; mobile at 844×390 and 667×375; portrait guard and override at 390×844 |
| Phone interactions | Every visible HUD control is unobscured in all ten lessons at both landscape sizes; real simultaneous movement/aim/fire, overlapping peeks, release trigger and cancellation |
| Editor | Mouse dragging changes phone-control positions; defaults restore; closing returns keyboard control |
| Offline/network | Standalone tested with browser networking disabled and zero HTTP(S) requests; modular requests remain on the local server |
| JavaScript/console | No page errors or console errors in the tested scenarios; application/test/build JavaScript syntax checks pass |
| Synchronization | `npm run build:check` passes; rebuilding produces the same committed file |
| CI | The PR and final main commit run the same unit, artifact and browser checks. SHA-bound results are available in GitHub Actions and the delivery PR |

Local browser verification uses Chromium 158 with software WebGL. GitHub Actions installs the Chromium version pinned by Playwright 1.61.1. The full browser runner writes its actual assertion count and tested viewport matrix to `test-results/browser-summary.json`; no scenarios are skipped or retried to hide failures. The first publication run exposed a capture-test setup race: it asserted rotation on the intentionally ignored first captured mouse event. The test now waits for the pointer-lock handler and verifies delivery of that warmup event before asserting camera rotation.

Reproduce with:

```sh
npm ci
npm test
npm run build:check
npx playwright install --with-deps chromium
npm run test:browser
```

After editing sources or assets, run `npm run build` and commit `sniper-tutor-single.html` with the source changes. On hosts with an existing Chromium installation, `CHROMIUM_EXECUTABLE=/path/to/chromium npm run test:browser` selects that executable.

## Search inspection and limits

There is no in-application Search UI, search handler, or lesson-search index in this repository. The earlier “Search / Default / Your branches” text is GitHub's branch interface, so there is no broken application Search feature to repair. Existing lesson navigation is preserved.

Mobile verification uses browser touch/device emulation, not a physical Android/iOS device. Sensor permissions, actual phone gyroscope behavior, and Firefox/WebKit were not tested. The educational physics and damage values remain illustrative; this does not reproduce PUBG Mobile's complete game engine. No new live PUBG gameplay claims were introduced.
