/* ============================================================
   render/three3d/loader3d.js — loads the REAL 3D models

   Resolution order for each model:
     0. embedded  ST_EMBEDDED_MODELS[key] — base64 GLB baked into the
        page by the single-file build (works fully offline, also from
        content:// URIs on Android phones, no server and no internet)
     1. local file  assets/models/*.glb   (when served over HTTP)
     2. internet CDN (jsDelivr mirror of the original repository,
        CORS-enabled, works even when the page is opened from file://)
   The 3D models are genuine internet assets (see docs/3d-models.md).
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};
  const T3 = ST.THREE3D;

  function injectScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve(src);
      s.onerror = () => reject(new Error('failed to load ' + src));
      document.head.appendChild(s);
    });
  }

  /* Loads three.js r147 (classic global build) + GLTFLoader.
     Order: already-embedded (single-file build) → local vendor copy
     (works offline over HTTP) → internet CDN. Resolves once
     window.THREE & THREE.GLTFLoader exist. */
  let libPromise = null;
  function ensureLibs() {
    if (libPromise) return libPromise;
    libPromise = (async () => {
      if (!root.THREE) {
        for (const src of ['assets/vendor/three.min.js', T3.LIB.three]) {
          try { await injectScript(src); } catch (e) { /* next source */ }
          if (root.THREE) break;
        }
      }
      if (!root.THREE) throw new Error('three.js failed to initialize');
      if (!THREE.GLTFLoader) {
        for (const src of ['assets/vendor/GLTFLoader.js', T3.LIB.gltfLoader]) {
          try { await injectScript(src); } catch (e) { /* next source */ }
          if (THREE.GLTFLoader) break;
        }
      }
      if (!THREE.GLTFLoader) throw new Error('GLTFLoader failed to initialize');
    })();
    return libPromise;
  }

  /* -------- Geometry helpers -------- */
  function bboxOf(object) {
    const box = new THREE.Box3().setFromObject(object);
    return box.isEmpty() ? null : box;
  }

  /* Flatten a model's node transforms into its geometry (positions &
     normals). Needed because weapon GLBs often carry a 0.01 cm→m node
     scale: matrixWorld is IDENTITY until the first render, so measuring
     before baking would misread the size by 100×. After baking, all
     vertices live in one flat frame and every node is identity. */
  function bakeNodeTransforms(root) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (o.isMesh && !o.isSkinnedMesh) {
        o.updateWorldMatrix(true, false);
        o.geometry.applyMatrix4(o.matrixWorld);
      }
    });
    root.traverse((o) => {
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      o.scale.set(1, 1, 1);
      o.updateMatrix();
    });
    root.updateMatrixWorld(true);
  }

  /* Normalize a model so it becomes a REAL-SIZE, Y-UP, FORWARD=-Z asset:
     - person: glTF assets are authored +Y-up, so scale uniformly so the
       vertical (Y) extent matches targetHeight — no rotation guessing
       (T-pose arm span ≈ height, so "dominant axis" detection is wrong
       for people; Y is authoritative)
     - rifle : scaled so its long axis matches targetLength, and the
               long axis is rotated onto the forward (-Z) axis
     Returns the applied container transform for inspection. */
  function normalizeModel(gltfScene, spec) {
    /* measure with real node transforms applied */
    gltfScene.updateMatrixWorld(true);
    const box = bboxOf(gltfScene);
    if (!box) throw new Error('model has no geometry: ' + spec.key);
    const size = new THREE.Vector3();
    box.getSize(size);

    const isPerson = spec.key === 'person';
    const forward = new THREE.Vector3(0, 0, -1);

    let scale, rot;
    if (isPerson) {
      scale = spec.targetHeight / Math.max(0.01, size.y);
      rot = new THREE.Quaternion();            /* trust glTF Y-up */
    } else {
      /* rifle long axis = the largest extent (X for these models) */
      const longIdx = size.x > size.y && size.x > size.z ? 0 : (size.y > size.z ? 1 : 2);
      const long = new THREE.Vector3(
        longIdx === 0 ? 1 : 0, longIdx === 1 ? 1 : 0, longIdx === 2 ? 1 : 0);
      if (spec.axisFlip) long.negate();
      scale = spec.targetLength / Math.max(size.getComponent(longIdx), 0.01);
      rot = new THREE.Quaternion().setFromUnitVectors(long, forward);
    }

    const inner = new THREE.Object3D();
    inner.quaternion.copy(rot);
    inner.scale.setScalar(scale);
    inner.add(gltfScene);
    return { inner, scale, rot, box, size };
  }

  /* Decode a base64 GLB straight into an ArrayBuffer and parse it —
     no fetch(), no URL resolution, no CORS: works on content:// pages. */
  function parseGlbBase64(loader, b64) {
    return new Promise((resolve, reject) => {
      try {
        const bin = typeof atob === 'function' ? atob(b64) : null;
        if (!bin) throw new Error('atob unavailable');
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        loader.parse(buf.buffer, '', resolve, reject);
      } catch (e) { reject(e); }
    });
  }

  /* -------- GLTF loading with embedded -> local -> CDN fallback -------- */
  const cache = {};

  function loadOne(spec, onProgress) {
    if (cache[spec.key]) return cache[spec.key];
    cache[spec.key] = (async () => {
      await ensureLibs();
      const loader = new THREE.GLTFLoader();
      const sources = [];
      const embedded = root.ST_EMBEDDED_MODELS && root.ST_EMBEDDED_MODELS[spec.key];
      if (embedded) sources.push({ tag: 'embedded', data: embedded });
      sources.push({ url: spec.local, tag: 'local' });
      sources.push({ url: spec.cdn, tag: 'internet' });
      let lastErr = null;
      for (const src of sources) {
        try {
          let gltf;
          if (src.data) {
            if (onProgress) onProgress(spec.key, 'embedded', null);
            gltf = await parseGlbBase64(loader, src.data);
          } else {
            if (!src.url) continue;
            const url = src.url + (src.tag === 'internet'
              ? (src.url.includes('?') ? '&' : '?') + 'cachebust=' + T3.VERSION
              : '');
            gltf = await loader.loadAsync(url, (ev) => {
              if (onProgress) onProgress(spec.key, src.tag, ev);
            });
          }
          /* weapons: flatten baked node scales (e.g. 0.01) into the
             geometry BEFORE normalization, so real size math is honest */
          if (spec.key !== 'person') bakeNodeTransforms(gltf.scene);
          const norm = normalizeModel(gltf.scene, spec);
          return {
            spec, scene: gltf.scene, animations: gltf.animations || [],
            sourceUsed: src.tag, normalized: norm
          };
        } catch (e) {
          lastErr = e;
          /* try the next source */
        }
      }
      throw new Error('could not load model "' + spec.key + '": ' +
        ((lastErr && lastErr.message) || 'all sources failed'));
    })();
    return cache[spec.key];
  }

  function loadModels(onProgress) {
    return Promise.all([
      loadOne(T3.MODELS.person, onProgress),
      loadOne(T3.MODELS.SR, onProgress),
      loadOne(T3.MODELS.AR, onProgress)
    ]).then(([person, sr, ar]) => ({ person, SR: sr, AR: ar }));
  }

  /* Tolerant bone lookup: matches "mixamorig:RightHand" and other
     naming conventions (Right_Hand, RightHand ...). */
  function findBone(root, anyOfNames) {
    let found = null;
    root.traverse((o) => {
      if (found || !o.isBone) return;
      for (const wanted of anyOfNames) {
        const n = (o.name || '').replace(/[:_\- ]/g, '').toLowerCase();
        const w = String(wanted).replace(/[:_\- ]/g, '').toLowerCase();
        if (n === w) { found = o; return; }
      }
    });
    return found;
  }

  ST.loader3d = { ensureLibs, loadModels, loadOne, normalizeModel, bakeNodeTransforms, findBone, bboxOf, parseGlbBase64 };
})(typeof window !== 'undefined' ? window : globalThis);
