/* =====================================================================
   LAST STANDING - ANIM EXTRAS v1 (window.AX)
   Adds the weapon-animation pieces the game did not have yet:
     - shell casing ejection (physical, bounces, fades)
     - magazine drop on reload (falls, bounces, fades)
     - haptic feedback (fire, land, reload done, weapon swap)
   It does NOT touch movement logic. It is driven by five guarded hooks
   in index.html (onFire / onReloadStart / onReloadDone / onLand / tick),
   so if this file is missing or throws, the game runs exactly as before.
   Quality gating: casings + magazine are skipped when the lag killer
   is active (LAG >= 1) or graphics = LOW (SAVE.graphic === 0).
   ===================================================================== */
(function (root) {
  'use strict';
  var T = null, scene = null, group = null;
  var casings = [], mags = [], cIdx = 0, ready = false;
  var pending = null;                       /* scheduled mag drop: {t, w} */
  var reloadT = 0, reloadLen = 0;
  var lastVib = 0;
  var _p = null, _r = null, _u = null, _f = null;

  function lagLevel() { try { return typeof LAG !== 'undefined' ? LAG : 0; } catch (e) { return 0; } }
  function gfx() { try { return (typeof SAVE !== 'undefined' && SAVE && SAVE.graphic !== undefined) ? SAVE.graphic : 2; } catch (e) { return 2; } }
  function fxOK() { return lagLevel() < 1 && gfx() >= 1; }
  function hapticsOn() { try { return !(typeof SAVE !== 'undefined' && SAVE && SAVE.haptics === 0); } catch (e) { return true; } }

  /* ------------------------------ haptics ------------------------------ */
  function haptic(pattern, minGap) {
    if (!hapticsOn()) return;
    var now = Date.now();
    if (now - lastVib < (minGap || 0)) return;
    lastVib = now;
    try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate(pattern); } catch (e) {}
  }

  /* ------------------------------ setup -------------------------------- */
  function init() {
    if (ready) return true;
    T = root.THREE;
    var LW = root.LobbyWorld3D;
    if (!T || !LW || !LW.getScene) return false;
    scene = LW.getScene();
    if (!scene) return false;
    group = scene.getObjectByName('BRXRoot');          /* visibility follows the match renderer */
    if (!group) return false;
    var mobile = !!root.__IS_MOBILE;
    var nC = mobile ? 8 : 16, i, m;
    var cg = new T.CylinderGeometry(.009, .009, .045, 6);
    var cm = new T.MeshStandardMaterial({ color: 0xd9a441, metalness: .85, roughness: .35, transparent: true });
    for (i = 0; i < nC; i++) {
      m = new T.Mesh(cg, cm.clone());
      m.visible = false; m.frustumCulled = false;
      m.userData = { life: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, b: 0 };
      group.add(m); casings.push(m);
    }
    var mg = new T.BoxGeometry(.05, .16, .085);
    var mm = new T.MeshStandardMaterial({ color: 0x222831, metalness: .6, roughness: .5, transparent: true });
    for (i = 0; i < 3; i++) {
      m = new T.Mesh(mg, mm.clone());
      m.visible = false; m.frustumCulled = false;
      m.userData = { life: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, b: 0 };
      group.add(m); mags.push(m);
    }
    _p = new T.Vector3(); _r = new T.Vector3(); _u = new T.Vector3(); _f = new T.Vector3();
    ready = true;
    return true;
  }

  /* camera basis in world space (muzzle position is already world space) */
  function basis() {
    var X = root.LobbyWorld3D && root.LobbyWorld3D.X, cam = X && X.cam && X.cam();
    if (!cam) { _r.set(1, 0, 0); _u.set(0, 1, 0); _f.set(0, 0, -1); return false; }
    cam.updateMatrixWorld(true);
    var e = cam.matrixWorld.elements;
    _r.set(e[0], e[1], e[2]).normalize();
    _u.set(e[4], e[5], e[6]).normalize();
    _f.set(-e[8], -e[9], -e[10]).normalize();
    return true;
  }

  function launch(m, px, py, pz, vx, vy, vz, life) {
    var u = m.userData;
    m.position.set(px, py, pz);
    m.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    u.vx = vx; u.vy = vy; u.vz = vz; u.life = u.max = life; u.b = 0;
    u.sx = (Math.random() - .5) * 26; u.sy = (Math.random() - .5) * 26; u.sz = (Math.random() - .5) * 26;
    m.material.opacity = 1; m.visible = true;
  }

  /* ------------------------------ events ------------------------------- */
  function onFire(w, X) {
    if (!ready && !init()) return;
    var big = w && w.pel > 1 ? 40 : (w && w.dmg > 30 ? 28 : 12);
    haptic(big > 30 ? 22 : 9, 45);
    if (!fxOK()) return;
    if (w && w.pel > 1) { /* shotgun: shells eject on pump, skip per-pellet spam */ }
    var LW = root.LobbyWorld3D;
    if (!LW || !LW.X || !LW.X.muzzleWorld(_p)) return;
    basis();
    var m = casings[cIdx = (cIdx + 1) % casings.length];
    var k = (Math.random() - .5) * .8;
    /* eject right + up, slightly back, with randomised spin; port sits ~12cm behind the muzzle */
    _p.addScaledVector(_f, -.30).addScaledVector(_r, .05).addScaledVector(_u, .015);
    launch(m, _p.x, _p.y, _p.z,
      _r.x * (2.1 + k) + _u.x * (1.5 + Math.random() * .8) - _f.x * .5,
      _r.y * (2.1 + k) + _u.y * (1.5 + Math.random() * .8) - _f.y * .5,
      _r.z * (2.1 + k) + _u.z * (1.5 + Math.random() * .8) - _f.z * .5, 1.1);
  }

  function onReloadStart(w) {
    if (!ready) init();
    reloadLen = (w && w.rel) || 1.2; reloadT = 0;
    haptic([12, 40, 8], 0);
    pending = fxOK() ? { t: .22 * reloadLen } : null;       /* magazine leaves the gun ~22% in */
  }

  function onReloadDone() {
    pending = null;
    haptic([10, 30, 22], 0);                                   /* mag seated + bolt */
  }

  function onLand(impact) {
    var p = Math.max(10, Math.min(55, Math.round((impact || 6) * 2.2)));
    haptic(p, 80);
  }

  function dropMag() {
    if (!ready) return;
    var LW = root.LobbyWorld3D;
    if (!LW || !LW.X || !LW.X.muzzleWorld(_p)) return;
    basis();
    var m = null, i;
    for (i = 0; i < mags.length; i++) if (!mags[i].visible) { m = mags[i]; break; }
    if (!m) m = mags[0];
    _p.addScaledVector(_f, -.55).addScaledVector(_u, -.14).addScaledVector(_r, .03);
    launch(m, _p.x, _p.y, _p.z, _r.x * .35 - _f.x * .2, _r.y * .35 - .6, _r.z * .35 - _f.z * .2, 1.6);
  }

  /* ------------------------------- tick -------------------------------- */
  var GRAV = 14;
  function step(m, dt) {
    var u = m.userData;
    if (!m.visible) return;
    u.life -= dt;
    if (u.life <= 0) { m.visible = false; return; }
    u.vy -= GRAV * dt;
    m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt;
    m.rotation.x += u.sx * dt; m.rotation.y += u.sy * dt; m.rotation.z += u.sz * dt;
    var LW = root.LobbyWorld3D, gy = (LW && LW.brHeight) ? LW.brHeight(m.position.x, m.position.z) : -1e9;
    if (m.position.y < gy + .02 && u.vy < 0) {
      m.position.y = gy + .02;
      if (u.b < 2) { u.vy = -u.vy * .38; u.vx *= .6; u.vz *= .6; u.sx *= .5; u.sy *= .5; u.sz *= .5; u.b++; }
      else { u.vy = 0; u.vx *= .8; u.vz *= .8; u.sx = u.sy = u.sz = 0; }
    }
    if (u.life < .35) m.material.opacity = Math.max(0, u.life / .35);
  }

  function tick(dt, gun) {
    if (!ready) { if (!init()) return; }
    if (dt > .05) dt = .05;
    var i;
    for (i = 0; i < casings.length; i++) step(casings[i], dt);
    for (i = 0; i < mags.length; i++) step(mags[i], dt);
    if (pending && gun && gun.reload <= 0) pending = null;   /* reload cancelled (sprint) */
    if (pending) {
      reloadT += dt;
      if (reloadT >= pending.t) { pending = null; dropMag(); }
    }
    if (gun && gun.reload <= 0 && reloadT > 0 && !pending) reloadT = 0;
  }

  root.AX = { init: init, onFire: onFire, onReloadStart: onReloadStart, onReloadDone: onReloadDone, onLand: onLand, tick: tick, haptic: haptic };
})(typeof window !== 'undefined' ? window : this);
