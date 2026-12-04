/* ============================================================
   render/three3d/world3d.js — the 3D range world

   Replaces the 2D-projected scenery with a genuine WebGL scene:
   gradient sky dome, sun, fog, ground, hills, cover boxes,
   distance bands, humanoid targets, bullet tracers, impact
   particles and the muzzle flash of the real rifle model.
   ============================================================ */
(function (root) {
  'use strict';
  const ST = root.ST = root.ST || {};

  /* ---------- small canvas texture helpers ---------- */
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return { c, x: c.getContext('2d') };
  }

  function groundTexture() {
    const { c, x } = makeCanvas(256, 256);
    x.fillStyle = '#4c5742';
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const g = 40 + Math.random() * 60;
      x.fillStyle = `rgba(${g + 20},${g + 26},${g - 8},${0.16 + Math.random() * 0.2})`;
      const s = 1 + Math.random() * 3;
      x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(24, 48);
    return t;
  }

  function ringTexture() {                      /* target plate */
    const { c, x } = makeCanvas(128, 128);
    const cx = 64, cy = 64;
    const rings = [
      { r: 62, fill: '#e8e2d4', stroke: '#3c3c3c' },
      { r: 44, fill: '#c9502e', stroke: '#3c3c3c' },
      { r: 26, fill: '#e8e2d4', stroke: '#3c3c3c' },
      { r: 9,  fill: '#c9502e', stroke: '#3c3c3c' }
    ];
    for (const g of rings) {
      x.beginPath(); x.arc(cx, cy, g.r, 0, Math.PI * 2);
      x.fillStyle = g.fill; x.fill();
      x.lineWidth = 3; x.strokeStyle = g.stroke; x.stroke();
    }
    return new THREE.CanvasTexture(c);
  }

  function textTexture(txt, color) {
    const { c, x } = makeCanvas(128, 64);
    x.font = 'bold 34px sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = color || '#f0c268';
    x.fillText(txt, 64, 32);
    const t = new THREE.CanvasTexture(c);
    return t;
  }

  function glowTexture(inner, outer) {
    const { c, x } = makeCanvas(128, 128);
    const g = x.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  /* ---------- world ---------- */
  function create(renderer) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xa9c3da, 70, 340);

    /* sky dome */
    const skyGeo = new THREE.SphereGeometry(480, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x3f6a9e) },
        bottom: { value: new THREE.Color(0xd9e4ec) }
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.62)), 1.0); }'
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    /* sun sprite + lights */
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(255,244,214,0.95)', 'rgba(255,236,190,0)'),
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sun.position.set(55, 88, 275); sun.scale.set(60, 60, 1);
    scene.add(sun);

    const hemi = new THREE.HemisphereLight(0xbfd7ea, 0x4c5742, 0.85);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfff2d5, 1.1);
    dir.position.set(26, 60, 165);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.left = -14; dir.shadow.camera.right = 14;
    dir.shadow.camera.top = 14; dir.shadow.camera.bottom = -14;
    dir.shadow.camera.near = 1; dir.shadow.camera.far = 260;
    scene.add(dir);
    scene.add(dir.target);

    /* ground */
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 760),
      new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, 180);
    ground.receiveShadow = true;
    scene.add(ground);

    /* hills (far + near ridge silhouettes) */
    const FAR = [
      { x: -96, h: 30, r: 58 }, { x: -55, h: 20, r: 46 }, { x: -8, h: 32, r: 62 },
      { x: 42, h: 24, r: 50 }, { x: 92, h: 36, r: 66 }
    ];
    const NEAR = [
      { x: -70, h: 20, r: 40 }, { x: -30, h: 13, r: 30 }, { x: 24, h: 22, r: 44 },
      { x: 78, h: 26, r: 46 }
    ];
    function hills(list, z, color) {
      for (const hItem of list) {
        const m = new THREE.Mesh(
          new THREE.ConeGeometry(hItem.r, hItem.h, 7),
          new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true })
        );
        m.position.set(hItem.x, hItem.h / 2 - 2, z + (Math.random() - 0.5) * 8);
        scene.add(m);
      }
    }
    hills(FAR, 300, 0x8ba0b0);
    hills(NEAR, 238, 0x445242);

    /* cover boxes + side props */
    function addBox(b, color) {
      const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color, roughness: 0.95 })
      );
      m.position.set((b.minX + b.maxX) / 2, h / 2, (b.minZ + b.maxZ) / 2);
      m.castShadow = true; m.receiveShadow = true;
      scene.add(m);
      return m;
    }
    for (const b of ST.COVER_BOXES) addBox(b, parseInt(b.color.slice(1), 16));
    const SIDE = [
      { x: -12, z: 105, w: 1.5, h: 1.6, d: 1.5, color: 0x6b533b },
      { x: 11, z: 145, w: 1.8, h: 1.5, d: 1.6, color: 0x5c5850 },
      { x: -4.5, z: 96, w: 1.4, h: 1.3, d: 1.2, color: 0x6b533b },
      { x: 4.2, z: 138, w: 1.5, h: 1.4, d: 1.3, color: 0x586153 }
    ];
    for (const p of SIDE) {
      addBox({ minX: p.x - p.w / 2, maxX: p.x + p.w / 2, minY: 0, maxY: p.h,
               minZ: p.z - p.d / 2, maxZ: p.z + p.d / 2 }, p.color);
    }

    /* distance bands */
    for (let z = 50; z <= 300; z += 50) {
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(70, 0.5),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 })
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(0, 0.02, z);
      scene.add(stripe);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: textTexture(z + 'm', '#f0c268'), transparent: true, depthTest: true
      }));
      label.position.set(-18, 1.2, z);
      label.scale.set(4, 2, 1);
      scene.add(label);
    }

    /* ---------- humanoid targets ---------- */
    const targetMatBody = new THREE.MeshStandardMaterial({ color: 0xc9502e, roughness: 0.85 });
    const targetMatHead = new THREE.MeshStandardMaterial({ color: 0x3f5a6b, roughness: 0.8 });
    const targetMatLegs = new THREE.MeshStandardMaterial({ color: 0x364252, roughness: 0.9 });
    const targetPlate = new THREE.MeshStandardMaterial({ map: ringTexture(), roughness: 0.9, side: THREE.DoubleSide });

    const targetPool = [];     /* { id, group, parts... } */

    function buildTarget(t) {
      const g = new THREE.Group();
      const s = t.scale || 1;
      const P = ST.SIM_PHYSICS;
      /* body zones mirror sim/physics: head / torso / legs */
      const legs = new THREE.Mesh(new THREE.BoxGeometry(2 * P.legHalfW * s, P.torsoMinY * s, 0.32 * s), targetMatLegs);
      legs.position.y = (P.torsoMinY * s) / 2;
      const torso = new THREE.Mesh(new THREE.BoxGeometry(2 * P.torsoHalfW * s, (P.torsoMaxY - P.torsoMinY) * s, 0.34 * s), targetMatBody);
      torso.position.y = (P.torsoMinY + P.torsoMaxY) / 2 * s;
      const head = new THREE.Mesh(new THREE.SphereGeometry(P.headRadius * s, 14, 10), targetMatHead);
      head.position.y = P.headCenterY * s;
      /* small ring plate floating in front of the torso — visible aim point */
      const plate = new THREE.Mesh(new THREE.CircleGeometry(0.26 * s, 24), targetPlate);
      plate.position.set(0, P.headCenterY * s - 0.28, -0.19 * s);
      g.add(legs, torso, head, plate);
      for (const m of [legs, torso, head]) { m.castShadow = true; }
      return { group: g, legs, torso, head, plate, id: t.id };
    }

    function syncTargets(state) {
      const list = state.targets || [];
      const ids = list.map((t) => t.id).join('|');
      if (syncTargets._ids !== ids) {
        syncTargets._ids = ids;
        for (const p of targetPool) scene.remove(p.group);
        targetPool.length = 0;
        for (const t of list) {
          const p = buildTarget(t);
          targetPool.push(p);
          scene.add(p.group);
        }
      }
      for (let i = 0; i < list.length; i++) {
        const t = list[i], p = targetPool[i];
        if (!p) continue;
        p.group.position.set(t.x, t.yBase, t.z);
        p.group.visible = !t.eliminated;
        /* knocked: lay flat, sliding on the ground */
        if (t.knocked) {
          p.group.rotation.z = Math.PI / 2 * Math.min(1, t.knockTimer * 3);
          p.group.position.y = 0.3;
        } else {
          p.group.rotation.z = 0;
        }
        /* hit flash */
        const flash = t.hitFlash || 0;
        const em = flash > 0 ? Math.min(1, flash * 4) : 0;
        p.torso.material = targetMatBody;         /* shared mats: emissive on clone */
        if (em > 0 && !p.flashMat) {
          p.flashMat = targetMatBody.clone();
          p.flashMat.emissive = new THREE.Color(0xffffff);
        }
        p.torso.material = em > 0 ? p.flashMat : targetMatBody;
        if (p.flashMat) p.flashMat.emissiveIntensity = em;
      }
    }

    /* ---------- tracers ---------- */
    const tracerGroup = new THREE.Group();
    scene.add(tracerGroup);
    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe896, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    function syncTracers(projectiles) {
      while (tracerGroup.children.length < projectiles.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 3), 3));
        const line = new THREE.Line(geo, tracerMat);
        line.frustumCulled = false;
        tracerGroup.add(line);
      }
      while (tracerGroup.children.length > projectiles.length) {
        tracerGroup.remove(tracerGroup.children[tracerGroup.children.length - 1]);
      }
      for (let i = 0; i < projectiles.length; i++) {
        const pts = projectiles[i].trajectory || [];
        const attr = tracerGroup.children[i].geometry.attributes.position;
        const n = Math.min(pts.length, 600);
        for (let j = 0; j < n; j++) {
          attr.array[j * 3] = pts[j].x;
          attr.array[j * 3 + 1] = pts[j].y;
          attr.array[j * 3 + 2] = pts[j].z;
        }
        attr.needsUpdate = true;
        tracerGroup.children[i].geometry.setDrawRange(0, Math.max(0, n));
        tracerGroup.children[i].visible = n > 1;
      }
    }

    /* ---------- particles ---------- */
    const MAXP = 256;
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    partGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    const points = new THREE.Points(partGeo, new THREE.PointsMaterial({
      size: 0.14, vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    }));
    points.frustumCulled = false;
    scene.add(points);
    const _col = new THREE.Color();
    function syncParticles(particles) {
      const n = Math.min(particles.length, MAXP);
      const pos = partGeo.attributes.position.array;
      const col = partGeo.attributes.color.array;
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        _col.set(p.color || '#ffffff');
        col[i * 3] = _col.r; col[i * 3 + 1] = _col.g; col[i * 3 + 2] = _col.b;
      }
      partGeo.attributes.position.needsUpdate = true;
      partGeo.attributes.color.needsUpdate = true;
      partGeo.setDrawRange(0, n);
    }

    /* ---------- muzzle flash ---------- */
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(255,240,190,1)', 'rgba(255,150,40,0)'),
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true
    }));
    flash.scale.set(0.55, 0.55, 1);
    flash.visible = false;
    scene.add(flash);
    const flashLight = new THREE.PointLight(0xffc36b, 0, 9, 2);
    scene.add(flashLight);

    function setMuzzleFlash(on, worldPos) {
      flash.visible = !!on;
      flashLight.intensity = on ? 2.4 : 0;
      if (on && worldPos) {
        flash.position.copy(worldPos);
        flash.material.rotation = Math.random() * Math.PI * 2;
        flashLight.position.copy(worldPos);
      }
    }

    return {
      scene, syncTargets, syncTracers, syncParticles, setMuzzleFlash,
      sun, dir
    };
  }

  ST.world3d = { create };
})(typeof window !== 'undefined' ? window : globalThis);
