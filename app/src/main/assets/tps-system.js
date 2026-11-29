/* =====================================================================
   LAST STANDING — TPS SYSTEM v1
   Third-person locomotion, camera, audio, FX, input and animation layer
   for the Three.js r128 / Android WebView build.

   Load order: this <script> goes AFTER the main game script (it overrides
   the global brStep and wraps BRG.layout / BRG.drawHud / resetRun).
   Pure logic (TPS.step, TPS.cam.*, TPS.recoil) has no DOM/THREE dependency
   so it can be unit-tested in Node (see tps-tests.js).
   ===================================================================== */
(function (root) {
  'use strict';
  var PI = Math.PI, abs = Math.abs, min = Math.min, max = Math.max, sqrt = Math.sqrt, hyp = Math.hypot;
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function damp(a, b, k, dt) { return a + (b - a) * (1 - Math.exp(-k * dt)); }
  function angDiff(a, b) { var d = a - b; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; }

  /* ------------------------------------------------------------------ */
  /* CONFIG (all tunables in one place)                                  */
  /* ------------------------------------------------------------------ */
  var CFG = {
    cameraOn: true, footIK: true, headLook: true, grunt: true,
    /* speeds, m/s */
    walk: 3.0, run: 5.0, sprint: 7.0, crouch: 1.9, prone: 0.9, backMul: 0.72, strafeMul: 0.92, adsMul: 0.62,
    /* acceleration, m/s^2 */
    accGround: 22, accSprint: 12, friction: 15, accAir: 6.5, airKeep: 1.0,
    speedBlend: 5.0,                 /* walk->run->sprint tier smoothing (1/s) */
    /* body heights, m */
    hStand: 1.75, hCrouch: 1.15, hProne: 0.55, radius: 0.36,
    eye: [1.62, 1.14, 0.50],
    /* jump / gravity */
    grav: 24, jumpV: 9.4, doubleV: 8.4, coyote: 0.12, jumpBuf: 0.14,
    /* slopes (radians) */
    slopeSlowStart: 0.44, slopeSlowEnd: 0.95, slopeSlowMax: 0.65,
    /* stamina */
    stamMax: 100, stamDrain: 15, stamRegen: 20, stamDelay: 1.0, stamResume: 28,
    /* falling */
    fallSafe: 16, fallDmgK: 3.2, fallDmgMax: 60, rollMin: 11, rollMax: 26, rollDur: 0.55, rollDmgMul: 0.35,
    /* vault */
    vaultMin: 0.9, vaultMax: 1.55, autoVaultMax: 1.25, vaultDur: 0.5, vaultReach: 0.75,
    /* stride length per footstep, m */
    stride: { prone: 0.7, crouch: 1.0, walk: 1.45, run: 1.9, sprint: 2.3 },
    /* camera */
    camPreset: 1, camDist: [1.75, 2.6, 3.6], camShoulder: [0.30, 0.42, 0.50],
    adsDist: 1.15, adsShoulder: 0.52, adsFov: -20, sprintFov: 6, speedFov: 3,
    followH: 20, followV: 14, zoomOutK: 5, strafeRoll: 0.035, leanRoll: 0.13, leanSide: 0.55, leanBody: 0.16
  };

  /* ------------------------------------------------------------------ */
  /* LOCOMOTION                                                          */
  /* ------------------------------------------------------------------ */
  function initM(m) {
    if (m.__tps) return;
    m.__tps = 1;
    m.stam = CFG.stamMax; m.stamT = 0; m.exhausted = false;
    m.stance = 0; m.prone = !!m.prone; m.ads = 0; m.lean = 0;
    m.hEye = CFG.eye[0]; m.spdCap = 0; m.jb = 0; m.stride = 0; m.foot = 0;
    m.roll = 0; m.vault = null; m.fallPeak = 0; m.slope = 0; m.vz = m.vz || 0; m.vx = m.vx || 0;
    m.coyote = m.coyote || 0; m.air = m.air === undefined ? 1 : m.air;
  }

  /* find a ledge in front of the player that can be vaulted. returns ledge Y or null */
  function findLedge(m, dx, dz, W) {
    if (!W.groundAt || !W.move) return null;
    var cur = W.groundAt(m.x, m.z, m.y);
    for (var d = 0.45; d <= CFG.vaultReach + 1e-6; d += 0.3) {
      var px = m.x + dx * d, pz = m.z + dz * d;
      var gy = W.groundAt(px, pz, m.y + CFG.vaultMax - 0.85);   /* highest surface <= y+vaultMax */
      var rise = gy - m.y;
      if (rise >= CFG.vaultMin && rise <= CFG.vaultMax && gy > W.HF(px, pz) + 0.5 && gy > cur + 0.4) {
        /* landing spot must be clear for a standing body */
        var mv = W.move(px, gy, pz, px + dx * 0.3, pz + dz * 0.3, CFG.radius, CFG.hStand);
        if (mv.hit) return null;
        return { x: px + dx * 0.3, z: pz + dz * 0.3, y: gy, rise: rise };
      }
    }
    return null;
  }

  /*
   * m   : mutable player state (g.mp)
   * dt  : seconds
   * inp : {jx,jy (stick, jy<0=forward), yaw, sprintReq, jump (edge), alive,
   *        crouchReq, firing, reloadFrac (-1 = not reloading), adsReq, leanReq(-1..1)}
   * W   : {HF(x,z), move(x,y,z,nx,nz,r,h)->{x,z,hit}|null, groundAt(x,z,y)|null, bound}
   * returns events {jumped,doubleJumped,landed,fallDmg,rolled,vaulted,stepped,standUp,cancelReload}
   */
  function step(m, dt, inp, W) {
    initM(m);
    var ev = { jumped: false, doubleJumped: false, landed: 0, fallDmg: 0, rolled: false, vaulted: false, stepped: false, standUp: false, cancelReload: false, surfaceY: 0 };
    if (dt > 0.05) dt = 0.05;
    var bound = W.bound || 490;

    /* ---- stance ---- */
    var want = (m.prone ? 2 : ((m.crouch || inp.crouchReq) ? 1 : 0));
    if (m.prone) m.crouch = true;                /* legacy animation code reads m.crouch */
    m.stance = want;
    m.hEye = damp(m.hEye, CFG.eye[want], 12, dt);
    var Hh = want === 2 ? CFG.hProne : (want === 1 ? CFG.hCrouch : CFG.hStand);

    /* ---- input shaping ---- */
    var jx = inp.jx || 0, jy = inp.jy || 0, mag = hyp(jx, jy);
    var moving = inp.alive && mag > 0.001;
    var ux = moving ? jx / mag : 0, uy = moving ? jy / mag : 0, fwd = moving ? -uy : 0;
    var yaw = inp.yaw || 0, sy = Math.sin(yaw), cy = Math.cos(yaw);

    /* ---- ADS ---- */
    var adsT = (inp.adsReq && inp.alive && want < 2) ? 1 : 0;
    m.ads = damp(m.ads, adsT, 14, dt); if (m.ads < 0.002) m.ads = 0;

    /* ---- sprint / stamina / reload cancel ---- */
    var sprintWant = !!(inp.sprintReq && moving && fwd > 0.35 && want === 0 && !m.exhausted && !inp.firing && m.ads < 0.25);
    if (sprintWant && inp.reloadFrac >= 0) {
      if (inp.reloadFrac < 0.6) ev.cancelReload = true;      /* early in reload: sprint cancels it */
      else sprintWant = false;                               /* late in reload: finish first */
    }
    m.sprint = sprintWant;
    var curSpd = hyp(m.vx, m.vz);
    if (m.sprint && curSpd > CFG.run + 0.2) { m.stam -= CFG.stamDrain * dt; m.stamT = CFG.stamDelay; }
    else { m.stamT = max(0, m.stamT - dt); if (m.stamT <= 0) m.stam = min(CFG.stamMax, m.stam + CFG.stamRegen * (curSpd < 0.5 ? 1.4 : 1) * dt); }
    if (m.stam <= 0) { m.stam = 0; m.exhausted = true; m.sprint = false; }
    if (m.exhausted && m.stam >= CFG.stamResume) m.exhausted = false;

    /* ---- target speed tier (analog: slight push = walk, full push = run, sprint = latch) ---- */
    var a = clamp((mag - 0.16) / 0.84, 0, 1), tier = 0;
    if (moving) {
      if (want === 2) tier = lerp(0.4, CFG.prone, a);
      else if (want === 1) tier = lerp(0.8, CFG.crouch, a);
      else if (m.sprint) tier = CFG.sprint;
      else tier = a < 0.55 ? lerp(0.9, CFG.walk, a / 0.55) : lerp(CFG.walk, CFG.run, (a - 0.55) / 0.45);
      if (fwd < 0) tier *= lerp(1, CFG.backMul, -fwd);
      tier *= lerp(CFG.strafeMul, 1, abs(fwd));
      tier *= lerp(1, CFG.adsMul, m.ads);
    }
    m.spdCap = damp(m.spdCap, tier, CFG.speedBlend, dt);    /* smooth walk -> run -> sprint */
    if (!moving) m.spdCap = damp(m.spdCap, 0, 14, dt);

    /* desired velocity (world) */
    var dvx = (ux * cy + uy * sy), dvz = (-ux * sy + uy * cy), spd = m.spdCap;

    /* ---- slope handling ---- */
    var onG = m.on;
    if (onG && moving && W.HF) {
      var h0 = W.HF(m.x, m.z), h1 = W.HF(m.x + dvx * 0.7, m.z + dvz * 0.7), rise = (h1 - h0) / 0.7, ang = Math.atan(rise);
      m.slope = ang;
      if (ang > CFG.slopeSlowStart) spd *= 1 - clamp((ang - CFG.slopeSlowStart) / (CFG.slopeSlowEnd - CFG.slopeSlowStart), 0, 1) * CFG.slopeSlowMax;
      else if (ang < -0.1) spd *= 1 + clamp(-ang, 0, 0.5) * 0.15;
    } else if (!moving) m.slope = 0;
    var tvx = dvx * spd, tvz = dvz * spd;

    /* ---- acceleration / friction / air control (momentum preserved in air) ---- */
    var acc;
    if (m.on && !m.vault) {
      var along = m.vx * dvx + m.vz * dvz;
      if (!moving) acc = CFG.friction * (want ? 1.25 : 1);
      else if (spd >= along) acc = m.sprint ? CFG.accSprint : CFG.accGround;       /* speeding up */
      else acc = CFG.friction * 1.2;                                               /* slowing/turning */
    } else acc = moving ? CFG.accAir : CFG.airKeep * 0.0;
    var ddx = tvx - m.vx, ddz = tvz - m.vz, dl = hyp(ddx, ddz), md = acc * dt;
    if (!m.vault) {
      if (acc > 0) {
        if (!m.on && !moving) { /* no input in air: keep momentum */ }
        else if (dl <= md) { m.vx = tvx; m.vz = tvz; }
        else { m.vx += ddx / dl * md; m.vz += ddz / dl * md; }
      }
    }

    /* ---- jump / buffer / coyote / double jump / vault ---- */
    m.jb = inp.jump ? CFG.jumpBuf : max(0, m.jb - dt);
    m.coyote = m.on ? CFG.coyote : max(0, (m.coyote || 0) - dt);
    var fdx = moving ? dvx : -Math.sin(yaw), fdz = moving ? dvz : -Math.cos(yaw);
    if (m.jb > 0 && !m.vault) {
      if (m.prone) { m.prone = false; m.jb = 0; ev.standUp = true; }          /* first press stands up */
      else {
        var ledge = (m.on && W.groundAt) ? findLedge(m, fdx, fdz, W) : null;
        if (ledge && (moving || inp.jump)) { startVault(m, ledge); ev.vaulted = true; m.jb = 0; }
        else if (m.coyote > 0) { m.vy = CFG.jumpV; m.coyote = 0; m.on = false; m.jb = 0; ev.jumped = true; if (m.crouch) { m.crouch = false; ev.standUp = true; } }
        else if (m.air > 0 && m.jb > 0.04) {
          /* about to touch down? keep the press buffered so it becomes a normal jump on landing instead of wasting the air jump */
          var gUnder = W.groundAt ? W.groundAt(m.x, m.z, m.y) : W.HF(m.x, m.z);
          var closeToLand = m.vy <= 0 && (m.y - gUnder) < (-m.vy * CFG.jumpBuf + 0.25);
          if (!closeToLand) { m.vy = CFG.doubleV; m.air--; m.jb = 0; ev.doubleJumped = true; }
        }
      }
    }

    /* ---- vault in progress ---- */
    if (m.vault) {
      var v = m.vault; v.t += dt; var u = clamp(v.t / v.dur, 0, 1), e = u * u * (3 - 2 * u);
      m.x = lerp(v.x0, v.x1, e); m.z = lerp(v.z0, v.z1, e);
      m.y = lerp(v.y0, v.y1, min(1, u * 1.6)) + Math.sin(PI * u) * 0.22;
      m.vx = fdx * 2.2; m.vz = fdz * 2.2; m.vy = 0; m.on = false;
      if (u >= 1) { m.y = v.y1; m.on = true; m.vault = null; m.air = 1; m.safeY = m.y; }
      m.speed = hyp(m.vx, m.vz); m.lean = damp(m.lean, 0, 10, dt);
      return ev;
    }

    /* ---- vertical ---- */
    var preVy = m.vy;
    m.vy = max(-60, m.vy - CFG.grav * dt);
    if (!m.on && m.vy < m.fallPeak) m.fallPeak = m.vy;

    /* ---- horizontal move with collision (sub-stepped) ---- */
    var HF = W.HF, R = CFG.radius, colOn = !!W.move;
    var terr0 = HF(m.x, m.z);
    if (m.y < terr0 - 0.25) { m.y = terr0; m.vy = 0; m.on = true; m.safeY = terr0; }
    var tx = clamp(m.x + m.vx * dt, -bound, bound), tz = clamp(m.z + m.vz * dt, -bound, bound);
    var dist = hyp(tx - m.x, tz - m.z), n = max(1, Math.ceil(dist / 0.22)), cx = m.x, cz = m.z;
    var sx = (tx - m.x) / n, sz = (tz - m.z) / n, blocked = false;
    for (var s = 0; s < n; s++) {
      var nx = cx + sx, nz = cz + sz;
      if (colOn) { var mv = W.move(cx, m.y, cz, nx, nz, R, Hh); if (mv.hit) blocked = true; nx = mv.x; nz = mv.z; }
      var gg = W.groundAt ? W.groundAt(nx, nz, m.y) : HF(nx, nz);
      if (HF(nx, nz) > m.y + 0.12 + 1.2 * hyp(nx - cx, nz - cz) && gg <= HF(nx, nz)) {   /* terrain too steep */
        if (HF(nx, cz) <= m.y + 0.12 + 1.2 * abs(nx - cx)) { nz = cz; m.vz = 0; }
        else if (HF(cx, nz) <= m.y + 0.12 + 1.2 * abs(nz - cz)) { nx = cx; m.vx = 0; }
        else { nx = cx; nz = cz; m.vx = 0; m.vz = 0; }
      }
      cx = nx; cz = nz;
    }
    if (blocked) {
      m.vx *= 0.6; m.vz *= 0.6;
      /* contextual auto-vault: running into a low obstacle */
      if (moving && fwd > 0.5 && m.on && W.groundAt && !m.vault) {
        var lg = findLedge(m, dvx, dvz, W);
        if (lg && lg.rise <= CFG.autoVaultMax) { startVault(m, lg); ev.vaulted = true; }
      }
    }

    /* ---- ground resolve / landing ---- */
    var d = hyp(cx - m.x, cz - m.z), gh = W.groundAt ? W.groundAt(cx, cz, m.y) : HF(cx, cz), terr = HF(cx, cz), ny = m.y + m.vy * dt;
    if (!isFinite(gh) || gh < terr) gh = terr;
    if (!isFinite(terr)) terr = -0.8;
    if (m.vy <= 0 && ny <= gh + (m.on ? 0.45 + 1.2 * d : 0)) {
      if (!m.on && m.vy < -6) {
        var imp = -m.vy;
        ev.landed = imp; m.land = 0.25 + clamp(imp / 40, 0, 0.3);
        var canRoll = moving && fwd > 0.3 && imp >= CFG.rollMin && imp <= CFG.rollMax;
        var dmg = imp > CFG.fallSafe ? min(CFG.fallDmgMax, (imp - CFG.fallSafe) * CFG.fallDmgK) : 0;
        if (canRoll) { ev.rolled = true; m.roll = CFG.rollDur; dmg *= CFG.rollDmgMul; }
        else { m.vx *= 0.55; m.vz *= 0.55; }                 /* hard landing scrubs speed */
        ev.fallDmg = dmg;
      }
      ny = gh; m.vy = 0; m.on = true; m.air = 1; m.safeY = gh; m.fallPeak = 0;
    } else m.on = false;
    if (ny < terr) { ny = terr; m.vy = 0; m.on = true; m.safeY = terr; }
    m.x = cx; m.y = ny; m.z = cz;
    m.roll = max(0, (m.roll || 0) - dt);

    /* ---- lean (disabled while sprinting / prone / in air) ---- */
    var leanT = (inp.alive && !m.sprint && want < 2 && m.on) ? clamp(inp.leanReq || 0, -1, 1) : 0;
    m.lean = damp(m.lean, leanT, 11, dt); if (abs(m.lean) < 0.003) m.lean = 0;

    /* ---- stride / footsteps ---- */
    m.speed = hyp(m.vx, m.vz);
    if (m.on && m.speed > 0.4) {
      m.stride += m.speed * dt;
      var key = want === 2 ? 'prone' : want === 1 ? 'crouch' : (m.sprint ? 'sprint' : (m.speed > 4.0 ? 'run' : 'walk'));
      if (m.stride >= CFG.stride[key]) { m.stride -= CFG.stride[key]; m.foot ^= 1; ev.stepped = true; m.stepKey = key; }
    } else if (m.speed <= 0.4) m.stride = min(m.stride, CFG.stride.walk * 0.5);
    m.gaitKey = want === 2 ? 'Prone' : want === 1 ? 'Crouch' : (m.speed < 0.3 ? 'Idle' : (m.sprint ? 'Sprint' : (m.speed > 4.0 ? 'Run' : 'Walk')));
    return ev;
  }
  function startVault(m, L) {
    m.vault = { t: 0, dur: CFG.vaultDur, x0: m.x, y0: m.y, z0: m.z, x1: L.x, y1: L.y, z1: L.z };
    m.on = false; m.crouch = false; m.prone = false;
  }

  /* ------------------------------------------------------------------ */
  /* RECOIL PATTERN (deterministic spray + small random)                 */
  /* ------------------------------------------------------------------ */
  var rc = { shot: 0, idle: 0 };
  function recoil(rec, m, rnd) {
    rnd = rnd || Math.random;
    rc.shot++; rc.idle = 0;
    var i = rc.shot, base = rec * 0.0045;
    var climb = base * (1 + min(i, 12) * 0.05) * (i < 3 ? 1.15 : 1);          /* strongest first kicks, then climbing */
    var drift = Math.sin(i * 0.9) * 0.45 + (i > 8 ? (rnd() - 0.5) * 0.7 : (rnd() - 0.5) * 0.2);
    var mul = 1;
    if (m) { mul *= m.crouch ? 0.72 : 1; mul *= m.prone ? 0.55 : 1; mul *= 1 - 0.38 * (m.ads || 0); mul *= (m.on === false) ? 1.4 : (1 + 0.18 * min(1, (m.speed || 0) / 5)); }
    return { pitch: climb * mul * (0.9 + rnd() * 0.2), yaw: drift * base * mul };
  }
  function recoilTick(dt) { rc.idle += dt; if (rc.idle > 0.28) rc.shot = max(0, rc.shot - dt * 14); }

  /* ------------------------------------------------------------------ */
  /* CAMERA                                                              */
  /* ------------------------------------------------------------------ */
  var cam = {
    fx: 0, fy: 0, fz: 0, init: false, d: 2.6, shoulder: 0.42, roll: 0, trauma: 0, t: 0,
    kick: 0, kickYaw: 0, landDip: 0, bobPh: 0,
    out: { x: 0, y: 0, z: 0, pitchAdd: 0, yawAdd: 0, rollAdd: 0, fov: 72, blocked: false }
  };
  function camReset() { cam.init = false; cam.trauma = 0; cam.kick = 0; cam.landDip = 0; cam.d = CFG.camDist[CFG.camPreset]; }
  function nz1(t, s) { return Math.sin(t * s) * 0.6 + Math.sin(t * s * 2.17 + 1.3) * 0.3 + Math.sin(t * s * 3.9 + 4.1) * 0.1; }

  /* per-frame shake/tilt state (works for both FPP and TPP) */
  function camTick(dt, m, strafe) {
    cam.t += dt;
    cam.trauma = max(0, cam.trauma - dt * 1.5);
    cam.kick = damp(cam.kick, 0, 11, dt); cam.kickYaw = damp(cam.kickYaw, 0, 11, dt);
    cam.landDip = damp(cam.landDip, 0, 7, dt);
    var amp = cam.trauma * cam.trauma, sprintK = m.sprint ? clamp((m.speed || 0) / CFG.sprint, 0, 1) : 0;
    cam.bobPh += dt * (m.speed || 0) * 1.6;
    var bob = m.on ? Math.sin(cam.bobPh * 2) * 0.0035 * sprintK : 0;           /* subtle sprint bob */
    var rollT = -clamp(strafe || 0, -1, 1) * CFG.strafeRoll + (m.lean || 0) * CFG.leanRoll;
    cam.roll = damp(cam.roll, rollT, 8, dt);
    cam.out.pitchAdd = cam.kick + bob + nz1(cam.t, 22) * amp * 0.035 - cam.landDip * 0.03;
    cam.out.yawAdd = cam.kickYaw + nz1(cam.t + 9, 19) * amp * 0.03;
    cam.out.rollAdd = cam.roll + nz1(cam.t + 21, 17) * amp * 0.045;
    var f = CFG.speedFov * clamp((m.speed || 0) / CFG.sprint, 0, 1) + CFG.sprintFov * sprintK + CFG.adsFov * (m.ads || 0) + (m.on ? 0 : 2);
    cam.out.fov = f;                                                           /* additive FOV delta */
  }
  function camApply(camera) {
    if (!camera) return;
    camera.rotation.x += cam.out.pitchAdd; camera.rotation.y += cam.out.yawAdd; camera.rotation.z += cam.out.rollAdd;
  }
  /* S: {tx,ty,tz (head pivot), yaw, pitch, free, ads, rayFn(ox,oy,oz,dx,dy,dz,max)->{d}|null, hf(x,z), lean} */
  function camFollow(dt, S) {
    var sy = Math.sin(S.yaw), cyw = Math.cos(S.yaw), cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
    var ax = -sy * cp, ay = sp, az = -cyw * cp;                  /* aim vector */
    var rx = cyw, rz = -sy;                                      /* right vector */
    var ads = S.ads || 0, lean = S.lean || 0;
    if (!cam.init) { cam.fx = S.tx; cam.fy = S.ty; cam.fz = S.tz; cam.init = true; }
    var kh = lerp(CFG.followH, 34, ads), kv = CFG.followV;
    cam.fx = damp(cam.fx, S.tx, kh, dt); cam.fz = damp(cam.fz, S.tz, kh, dt); cam.fy = damp(cam.fy, S.ty, kv, dt);
    var baseD = lerp(CFG.camDist[CFG.camPreset], CFG.adsDist, ads) + (S.sprint ? 0.25 : 0);
    var wantD = S.free ? 2.6 : baseD;
    var sh = S.free ? 0 : lerp(CFG.camShoulder[CFG.camPreset], CFG.adsShoulder, ads);
    sh += lean * CFG.leanSide;
    /* pivot (with lag) */
    var px = cam.fx, py = cam.fy, pz = cam.fz;
    /* shoulder / lean collision: pull sideways offset in if a wall is next to the head */
    if (S.rayFn && abs(sh) > 0.01) {
      var sgn = sh > 0 ? 1 : -1, hit = S.rayFn(px, py, pz, rx * sgn, 0, rz * sgn, abs(sh) + 0.2);
      if (hit && isFinite(hit.d)) sh = sgn * max(0, hit.d - 0.2);
    }
    px += rx * sh; pz += rz * sh;
    /* camera boom: three rays (center, left, right) so the lens never clips corners */
    var dMin = wantD + 0.25, hitAny = false;
    if (S.rayFn) {
      for (var i = -1; i <= 1; i++) {
        var ox = px + rx * 0.22 * i, oz = pz + rz * 0.22 * i;
        var h = S.rayFn(ox, py, oz, -ax, -ay, -az, wantD + 0.25);
        if (h && isFinite(h.d)) { dMin = min(dMin, h.d); hitAny = true; }
      }
    }
    var allowed = hitAny ? max(0.55, dMin - 0.22) : wantD;
    if (allowed < cam.d) cam.d = allowed;                         /* snap in immediately (no clipping) */
    else cam.d = damp(cam.d, allowed, CFG.zoomOutK, dt);          /* ease back out */
    cam.d = min(cam.d, wantD);
    var o = cam.out;
    o.x = px - ax * cam.d; o.y = py - ay * cam.d; o.z = pz - az * cam.d;
    if (S.hf) { var gh = S.hf(o.x, o.z) + 0.3; if (o.y < gh) o.y = gh; }
    o.blocked = hitAny && allowed < wantD - 0.05;
    return o;
  }
  function addTrauma(v) { cam.trauma = min(1, cam.trauma + v); }
  function camLand(impact) { addTrauma(clamp(impact / 34, 0, 0.7)); cam.landDip = clamp(impact / 26, 0, 1); }
  function camShot(p) { cam.kick += p.pitch * 0.35; cam.kickYaw += p.yaw * 0.35; addTrauma(0.045); }
  function camHit(d) { addTrauma(clamp(0.25 + d / 90, 0.25, 0.7)); }
  function cyclePreset() { CFG.camPreset = (CFG.camPreset + 1) % 3; return ['CLOSE', 'MEDIUM', 'FAR'][CFG.camPreset]; }

  /* ------------------------------------------------------------------ */
  /* AUDIO (procedural; uses the game's AudioContext)                    */
  /* ------------------------------------------------------------------ */
  var AU = { noise: null, breathT: 0, breathPh: 0, lastStep: 0 };
  function actx() { var S = root.Sound; return (S && S.ctx && !S.muted && S.ctx.state !== 'suspended') ? S.ctx : null; }
  function noiseBuf(ac) {
    if (AU.noise && AU.noise.sampleRate === ac.sampleRate) return AU.noise;
    var b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return (AU.noise = b);
  }
  function burst(ac, o) {   /* filtered noise burst */
    var s = ac.createBufferSource(); s.buffer = noiseBuf(ac); s.playbackRate.value = 0.8 + Math.random() * 0.5;
    var f = ac.createBiquadFilter(); f.type = o.type || 'lowpass'; f.frequency.value = o.f * (0.9 + Math.random() * 0.2); f.Q.value = o.q || 0.8;
    var g = ac.createGain(), t = ac.currentTime + (o.delay || 0);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.v, t + (o.a || 0.006)); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.a || 0.006) + o.d);
    s.connect(f); f.connect(g);
    var out = g;
    if (o.pan && ac.createStereoPanner) { var p = ac.createStereoPanner(); p.pan.value = o.pan; g.connect(p); out = p; }
    out.connect(ac.destination); s.start(t, Math.random() * 0.5, o.d + 0.1);
  }
  function thump(ac, f0, v, d) {
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.5, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
  }
  var SURF = {
    grass:    { bp: 'lowpass',  f: 1700, d: 0.11, tone: 0,   toneF: 0,  sw: 1 },
    concrete: { bp: 'bandpass', f: 2600, d: 0.055, tone: 0.5, toneF: 130, sw: 0 },
    interior: { bp: 'bandpass', f: 1000, d: 0.08, tone: 0.8, toneF: 95,  sw: 0 },
    sand:     { bp: 'lowpass',  f: 1200, d: 0.13, tone: 0,   toneF: 0,  sw: 1 }
  };
  var GAITVOL = { prone: 0.05, crouch: 0.10, walk: 0.24, run: 0.40, sprint: 0.58 };
  function footstep(surface, key, side) {
    var ac = actx(); if (!ac) return;
    var S = SURF[surface] || SURF.grass, v = GAITVOL[key] || 0.2, pan = side ? 0.1 : -0.1;
    burst(ac, { type: S.bp, f: S.f * (key === 'sprint' ? 1.15 : key === 'crouch' ? 0.7 : 1), v: v, d: S.d * (key === 'crouch' ? 1.4 : 1), pan: pan });
    if (S.tone) thump(ac, S.toneF * (0.9 + Math.random() * 0.2), v * S.tone * 0.7, 0.07);
    if (S.sw && key !== 'prone') burst(ac, { type: 'highpass', f: 4200, v: v * 0.35, d: 0.09, a: 0.03, pan: pan });   /* grass swish */
    /* cloth / equipment rustle */
    if (key !== 'prone') burst(ac, { type: 'highpass', f: 3200, v: v * 0.22, d: 0.07, a: 0.012, delay: 0.015, pan: -pan });
    if (key === 'sprint') burst(ac, { type: 'bandpass', f: 600, q: 2, v: v * 0.25, d: 0.05, delay: 0.02 });      /* gear clink */
    if (key === 'prone') burst(ac, { type: 'bandpass', f: 900, q: 1, v: 0.07, d: 0.22, a: 0.06 });               /* crawl drag */
  }
  function landSfx(impact, surface) {
    var ac = actx(); if (!ac) return; var S = SURF[surface] || SURF.grass, v = clamp(impact / 22, 0.25, 1) * 0.6;
    thump(ac, 90, v, 0.16); burst(ac, { type: S.bp, f: S.f, v: v * 0.8, d: 0.14 });
    burst(ac, { type: 'highpass', f: 3000, v: v * 0.3, d: 0.12, delay: 0.01 });
  }
  function jumpSfx() {
    var ac = actx(); if (!ac) return;
    burst(ac, { type: 'highpass', f: 3200, v: 0.1, d: 0.08 });
    if (!CFG.grunt) return;
    var o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'sawtooth'; o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(115, t + 0.15);
    f.type = 'bandpass'; f.frequency.value = 750; f.Q.value = 2.2;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    o.connect(f); f.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.2);
  }
  function breathTick(dt, m) {
    var ac = actx(); if (!ac) return;
    var tired = 1 - clamp(m.stam / CFG.stamMax, 0, 1), sprinting = m.sprint ? 1 : 0;
    var intensity = clamp(tired * 1.1 + sprinting * 0.35, 0, 1);
    if (intensity < 0.18) { AU.breathT = 0.4; return; }
    AU.breathT -= dt;
    if (AU.breathT > 0) return;
    var period = lerp(2.6, 0.55, intensity);
    AU.breathT = period;
    var v = 0.02 + intensity * 0.08, inh = period * 0.42;
    burst(ac, { type: 'bandpass', f: 1000 + intensity * 500, q: 0.9, v: v, a: inh * 0.6, d: inh });                   /* inhale */
    burst(ac, { type: 'bandpass', f: 800 + intensity * 400, q: 0.9, v: v * 1.15, a: 0.05, d: period * 0.4, delay: inh }); /* exhale */
  }

  /* ------------------------------------------------------------------ */
  /* FX: dust particles (THREE.Points pool) + screen speed lines         */
  /* ------------------------------------------------------------------ */
  var FX = { pts: null, N: 72, pos: null, col: null, vel: null, life: null, max: null, head: 0, ready: false };
  function fxInit(scene) {
    if (FX.ready || !scene || !root.THREE) return;
    var T = root.THREE, N = FX.N;
    FX.pos = new Float32Array(N * 3); FX.col = new Float32Array(N * 3); FX.vel = new Float32Array(N * 3); FX.life = new Float32Array(N); FX.max = new Float32Array(N);
    for (var i = 0; i < N; i++) FX.pos[i * 3 + 1] = -999;
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(FX.pos, 3)); g.setAttribute('color', new T.BufferAttribute(FX.col, 3));
    var cv = document.createElement('canvas'); cv.width = cv.height = 32; var c = cv.getContext('2d');
    var gr = c.createRadialGradient(16, 16, 1, 16, 16, 15); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 32, 32);
    var mat = new T.PointsMaterial({ size: 0.55, map: new T.CanvasTexture(cv), vertexColors: true, transparent: true, depthWrite: false, opacity: 0.55, sizeAttenuation: true });
    FX.pts = new T.Points(g, mat); FX.pts.frustumCulled = false; FX.pts.renderOrder = 5; scene.add(FX.pts); FX.ready = true;
  }
  var DUST = { grass: [0.45, 0.5, 0.33], sand: [0.78, 0.7, 0.52], concrete: [0.62, 0.62, 0.62], interior: [0.6, 0.57, 0.52] };
  function dust(x, y, z, vx, vz, n, surface, power) {
    if (!FX.ready) return; var c = DUST[surface] || DUST.grass;
    for (var k = 0; k < n; k++) {
      var i = FX.head; FX.head = (FX.head + 1) % FX.N;
      FX.pos[i * 3] = x + (Math.random() - 0.5) * 0.3; FX.pos[i * 3 + 1] = y + 0.08; FX.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
      FX.vel[i * 3] = -vx * 0.12 + (Math.random() - 0.5) * 0.9 * power; FX.vel[i * 3 + 1] = 0.5 + Math.random() * 0.9 * power; FX.vel[i * 3 + 2] = -vz * 0.12 + (Math.random() - 0.5) * 0.9 * power;
      FX.life[i] = FX.max[i] = 0.55 + Math.random() * 0.45; FX.col[i * 3] = c[0]; FX.col[i * 3 + 1] = c[1]; FX.col[i * 3 + 2] = c[2];
    }
  }
  function fxTick(dt) {
    if (!FX.ready) return;
    for (var i = 0; i < FX.N; i++) {
      if (FX.life[i] <= 0) continue; FX.life[i] -= dt;
      if (FX.life[i] <= 0) { FX.pos[i * 3 + 1] = -999; continue; }
      var k = FX.life[i] / FX.max[i];
      FX.pos[i * 3] += FX.vel[i * 3] * dt; FX.pos[i * 3 + 1] += FX.vel[i * 3 + 1] * dt; FX.pos[i * 3 + 2] += FX.vel[i * 3 + 2] * dt;
      FX.vel[i * 3 + 1] -= 1.6 * dt; FX.vel[i * 3] *= 0.97; FX.vel[i * 3 + 2] *= 0.97;
      FX.col[i * 3] *= 1; /* alpha via material opacity; fade by shrinking brightness */
    }
    FX.pts.geometry.attributes.position.needsUpdate = true; FX.pts.geometry.attributes.color.needsUpdate = true;
  }
  /* screen-space speed lines + soft radial blur vignette while sprinting */
  var sprK = 0;
  function drawSpeedFX(ctx, VW, VH, dt, m) {
    var t = (m.sprint && m.speed > 5.5 && m.on) ? 1 : 0; sprK = damp(sprK, t, 5, dt || 0.016);
    if (sprK < 0.03) return;
    ctx.save(); ctx.globalAlpha = sprK;
    var gr = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.38, VW / 2, VH / 2, VH * 0.95);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(210,235,255,.16)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
    ctx.strokeStyle = 'rgba(235,248,255,.20)'; ctx.lineWidth = 1.3; ctx.beginPath();
    var tt = cam.t * 3.1;
    for (var i = 0; i < 16; i++) {
      var a = (i / 16) * PI * 2 + Math.sin(i * 7.3) * 0.1, r0 = VH * (0.34 + 0.1 * ((tt + i * 0.37) % 1)), r1 = r0 + VH * (0.12 + 0.08 * ((i * 0.61) % 1));
      ctx.moveTo(VW / 2 + Math.cos(a) * r0 * 1.5, VH / 2 + Math.sin(a) * r0); ctx.lineTo(VW / 2 + Math.cos(a) * r1 * 1.5, VH / 2 + Math.sin(a) * r1);
    }
    ctx.stroke(); ctx.restore();
  }

  /* ------------------------------------------------------------------ */
  /* ANIMATION LAYER (runs after the AnimationMixer, before render)      */
  /*  - body lean (Q/E), landing roll, prone pose, head look-at          */
  /*  - foot IK (2-bone analytic, world-space; skipped if bones missing) */
  /* ------------------------------------------------------------------ */
  var AN = { frame: 0, cur: [], prev: [], tmpQ: null, ready: false, prone: 0, leanB: 0, rollP: 0, headYaw: 0, headPit: 0, ik: null, ikW: 0, hipOff: 0, legs: null };
  function T3() { return root.THREE; }
  function rec(bone) {                       /* remember pre-state so next frame can undo if the mixer did not overwrite it */
    if (bone.__tpsFrame !== AN.frame) { bone.__tpsFrame = AN.frame; AN.cur.push({ b: bone, q: bone.quaternion.clone(), p: bone.position.clone(), wq: null, wp: null }); }
  }
  function boneWorldRot(bone, qd) {          /* apply world-space delta rotation to a bone */
    var T = T3(); rec(bone); bone.updateWorldMatrix(true, false);
    var pq = new T.Quaternion(), wq = new T.Quaternion();
    if (bone.parent) bone.parent.getWorldQuaternion(pq);
    bone.getWorldQuaternion(wq); wq.premultiply(qd);
    bone.quaternion.copy(pq.invert().multiply(wq)); bone.updateMatrixWorld(true);
  }
  function ik2(upper, lower, foot, target, w) {
    var T = T3(), H = new T.Vector3(), K = new T.Vector3(), F = new T.Vector3();
    upper.getWorldPosition(H); lower.getWorldPosition(K); foot.getWorldPosition(F);
    var l1 = H.distanceTo(K), l2 = K.distanceTo(F); if (l1 < 1e-3 || l2 < 1e-3) return;
    var dir = target.clone().sub(H), d = dir.length(); if (d < 1e-4) return; dir.multiplyScalar(1 / d);
    d = clamp(d, abs(l1 - l2) + 0.02, l1 + l2 - 0.004);
    var a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = sqrt(max(0, l1 * l1 - a * a));
    var pole = K.clone().sub(H); pole.addScaledVector(dir, -pole.dot(dir)); if (pole.lengthSq() < 1e-6) return; pole.normalize();
    var K2 = H.clone().addScaledVector(dir, a).addScaledVector(pole, h);
    var q1 = new T.Quaternion().setFromUnitVectors(K.clone().sub(H).normalize(), K2.clone().sub(H).normalize());
    if (w < 1) q1.slerp(new T.Quaternion(), 1 - w);
    boneWorldRot(upper, q1);
    lower.getWorldPosition(K); foot.getWorldPosition(F);
    var tgt = H.clone().addScaledVector(dir, d);
    var q2 = new T.Quaternion().setFromUnitVectors(F.clone().sub(K).normalize(), tgt.clone().sub(K).normalize());
    if (w < 1) q2.slerp(new T.Quaternion(), 1 - w);
    boneWorldRot(lower, q2);
  }
  function findLegs(hero, findBone) {
    var names = [['LEFT UPPER LEG', 'LEFT LOWER LEG', 'LEFT FOOT'], ['RIGHT UPPER LEG', 'RIGHT LOWER LEG', 'RIGHT FOOT']], out = [];
    function look(n) {
      var b = null; try { b = findBone ? findBone(hero, n) : null; } catch (e) {}
      if (!b) { var alt = n.replace(/ /g, '').replace(/^LEFT/, 'Left').replace(/^RIGHT/, 'Right'); alt = alt.replace('UPPERLEG', 'UpperLeg').replace('LOWERLEG', 'LowerLeg').replace('FOOT', 'Foot'); b = hero.getObjectByName(alt) || hero.getObjectByName('mixamorig' + alt.replace('UpperLeg', 'UpLeg').replace('LowerLeg', 'Leg')); }
      return b;
    }
    for (var i = 0; i < 2; i++) { var u = look(names[i][0]), l = look(names[i][1]), f = look(names[i][2]); if (!u || !l || !f) return null; out.push([u, l, f]); }
    return out;
  }
  /*
   * hero   : mapHero group (yaw already applied)         bones : tppBones (head/neck/hips...)
   * ctx    : {m, dt, groundY(x,z), aimYaw, aimPitch, findBone, firing}
   */
  function animPost(hero, bones, c) {
    var T = T3(); if (!T || !hero) return; var m = c.m, dt = c.dt, e0, k0;
    for (k0 = 0; k0 < AN.prev.length; k0++) {   /* undo last frame's edits where the animation did not overwrite them */
      e0 = AN.prev[k0];
      if (e0.wq && e0.b.quaternion.equals(e0.wq)) e0.b.quaternion.copy(e0.q);
      if (e0.wp && e0.b.position.equals(e0.wp)) e0.b.position.copy(e0.p);
    }
    AN.frame++; AN.cur = [];
    try { animBody(hero, bones, c, m, dt, T); } finally {
      for (k0 = 0; k0 < AN.cur.length; k0++) { e0 = AN.cur[k0]; e0.wq = e0.b.quaternion.clone(); e0.wp = e0.b.position.clone(); }
      AN.prev = AN.cur;
    }
  }
  function animBody(hero, bones, c, m, dt, T) {
    hero.updateMatrixWorld(true);
    AN.prone = damp(AN.prone, m.prone ? 1 : 0, 9, dt);
    AN.leanB = damp(AN.leanB, m.lean || 0, 10, dt);
    var rolling = (m.roll || 0) > 0, rp = rolling ? 1 - m.roll / CFG.rollDur : 0;
    var vaulting = !!m.vault;
    /* ---- whole-body transform: yaw (already on hero) * lean * roll * prone ---- */
    var qBase = hero.quaternion.clone(), qExtra = new T.Quaternion(), tmp = new T.Quaternion(), ax = new T.Vector3();
    if (abs(AN.leanB) > 0.004) { qExtra.multiply(tmp.setFromAxisAngle(ax.set(0, 0, 1), AN.leanB * CFG.leanBody)); }   /* +lean = right (local +Z = forward) */
    var pivotY = 0.9;
    if (rolling) { qExtra.multiply(tmp.setFromAxisAngle(ax.set(1, 0, 0), rp * PI * 2)); }
    else if (vaulting) { var vu = clamp(m.vault.t / m.vault.dur, 0, 1); qExtra.multiply(tmp.setFromAxisAngle(ax.set(1, 0, 0), Math.sin(PI * vu) * 0.35)); }
    if (AN.prone > 0.01) { qExtra.multiply(tmp.setFromAxisAngle(ax.set(1, 0, 0), AN.prone * 1.38)); pivotY = lerp(0.9, 0.12, AN.prone); }
    if (qExtra.angleTo(new T.Quaternion()) > 1e-4) {
      var qNew = qBase.clone().multiply(qExtra);
      var p0 = new T.Vector3(0, pivotY, 0), p1 = p0.clone().applyQuaternion(qExtra);       /* rotate about pivot instead of feet */
      var off = p0.clone().sub(p1).applyQuaternion(qBase);
      hero.quaternion.copy(qNew); hero.position.add(off);
      if (abs(AN.leanB) > 0.004) hero.position.add(new T.Vector3(-Math.cos(c.aimYaw), 0, Math.sin(c.aimYaw)).multiplyScalar(-AN.leanB * 0.18)); /* body shifts toward lean side */
      hero.updateMatrixWorld(true);
    }
    /* ---- head look-at (turn toward camera aim) ---- */
    if (CFG.headLook && bones && bones.head && !rolling && AN.prone < 0.3) {
      var heroYaw = (function () { var e = new T.Euler().setFromQuaternion(qBase, 'YXZ'); return e.y; })();
      var wantYaw = clamp(angDiff(c.aimYaw + PI, heroYaw), -0.95, 0.95) * 0.7;
      AN.headYaw = damp(AN.headYaw, wantYaw, 10, dt); AN.headPit = damp(AN.headPit, clamp(c.aimPitch, -0.7, 0.7) * 0.5, 10, dt);
      var qy = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), AN.headYaw * 0.65);
      var right = new T.Vector3(-1, 0, 0).applyQuaternion(qBase);                  /* character's right */
      var qp = new T.Quaternion().setFromAxisAngle(right, AN.headPit * 0.65);
      if (bones.neck) { boneWorldRot(bones.neck, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), AN.headYaw * 0.3)); }
      boneWorldRot(bones.head, qy.multiply(qp));
    }
    /* ---- foot IK ---- */
    if (CFG.footIK && !rolling && !vaulting && AN.prone < 0.2) {
      if (AN.legs === null) AN.legs = findLegs(hero, c.findBone) || false;
      if (AN.legs) {
        var onGround = !!m.on, wgt = damp(AN.ikW, onGround ? 1 : 0, 12, dt); AN.ikW = wgt;
        if (wgt > 0.02) {
          var rootY = hero.position.y, plan = [], low = 0, i, F = new T.Vector3();
          for (i = 0; i < 2; i++) {
            AN.legs[i][2].getWorldPosition(F);
            var gy = c.groundY(F.x, F.z), delta = clamp(gy - rootY, -0.4, 0.4);
            var heightAbove = F.y - rootY, planted = clamp(1 - (heightAbove - 0.10) / 0.22, 0, 1);   /* 1 = planted in the animation */
            plan.push({ F: F.clone(), delta: delta, wt: planted });
            low = min(low, delta * planted);
          }
          AN.hipOff = damp(AN.hipOff, low * 0.9, 12, dt);
          if (bones && bones.hips && abs(AN.hipOff) > 0.002) {                          /* drop pelvis so both feet can reach */
            rec(bones.hips); var hp = new T.Vector3(); bones.hips.getWorldPosition(hp); hp.y += AN.hipOff;
            if (bones.hips.parent) bones.hips.parent.worldToLocal(hp); bones.hips.position.copy(hp); bones.hips.updateMatrixWorld(true);
          }
          for (i = 0; i < 2; i++) {
            AN.legs[i][2].getWorldPosition(F);
            var tgt = new T.Vector3(F.x, plan[i].F.y + plan[i].delta * plan[i].wt, F.z);
            ik2(AN.legs[i][0], AN.legs[i][1], AN.legs[i][2], tgt, wgt);
          }
        }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* INPUT (keyboard / mouse / mobile buttons)                           */
  /* ------------------------------------------------------------------ */
  var IN = { leanL: 0, leanR: 0, adsKey: 0, adsTouch: 0, ctrl: 0, touchLeanL: null, touchLeanR: null, touchAds: null, locked: false };
  function inBR() { return root.state === 'play' && root.g && root.g.br && root.BRG && root.BRG.ready; }
  function setupInput() {
    root.addEventListener('keydown', function (e) {
      if (!inBR() || e.repeat && e.code !== 'KeyB') return;
      switch (e.code) {
        case 'KeyQ': IN.leanL = 1; break;
        case 'KeyE': IN.leanR = 1; break;
        case 'ControlLeft': case 'ControlRight': IN.ctrl = 1; e.preventDefault(); break;
        case 'KeyZ': toggleProne(); break;
        case 'KeyB': { var n = cyclePreset(); root.toastTxt = 'CAMERA: ' + n; root.toastT = 0.9; break; }
      }
    }, true);
    root.addEventListener('keyup', function (e) {
      if (e.code === 'KeyQ') IN.leanL = 0; else if (e.code === 'KeyE') IN.leanR = 0;
      else if (e.code === 'ControlLeft' || e.code === 'ControlRight') IN.ctrl = 0;
    }, true);
    root.addEventListener('contextmenu', function (e) { if (inBR()) e.preventDefault(); });
    root.addEventListener('mousedown', function (e) {
      if (!inBR()) return;
      if (e.target && e.target.requestPointerLock && !document.pointerLockElement && e.button === 0 && !('ontouchstart' in root && navigator.maxTouchPoints > 0)) { try { e.target.requestPointerLock(); } catch (er) {} }
      if (!document.pointerLockElement) return;
      if (e.button === 2) IN.adsKey = 1;
      else if (e.button === 0) { root.gun.firing = true; if (typeof root.freeLookCommitAim === 'function') root.freeLookCommitAim(); root.brFireHoldT = 0.85; try { root.fireGun(); } catch (er) {} }
    }, true);
    root.addEventListener('mouseup', function (e) {
      if (e.button === 2) IN.adsKey = 0; else if (e.button === 0 && document.pointerLockElement) root.gun.firing = false;
    }, true);
    root.addEventListener('mousemove', function (e) {
      if (!inBR() || !document.pointerLockElement) return;
      var sens = (CFG.mouseSens || 0.0022) * (1 - 0.35 * ((root.g.mp && root.g.mp.ads) || 0));
      root.camOrbit.yaw -= e.movementX * sens;
      root.camOrbit.pitch = clamp(root.camOrbit.pitch - e.movementY * sens, -1.05, 1.05);
    }, true);
    root.addEventListener('blur', function () { IN.leanL = IN.leanR = IN.adsKey = IN.ctrl = 0; });
  }
  function toggleProne() {
    var m = root.g && root.g.mp; if (!m) return;
    if (m.prone) { m.prone = false; m.crouch = true; root.toastTxt = 'CROUCH'; }
    else { m.prone = true; m.crouch = true; m.sprintWant = false; root.toastTxt = 'PRONE'; }
    root.toastT = 0.7; try { root.Sound.click(); } catch (e) {}
  }
  function hit(c, p, k) { var dx = p[0] - c.cx, dy = p[1] - c.cy, r = c.r * (k || 1.3); return dx * dx + dy * dy <= r * r; }
  var UI = {
    layout: function () {
      var R = root.R, K = root.UIK, F = R && R.hudFire; if (!F) return;
      R.hudAds = { cx: F.cx - F.r - 30 * K, cy: F.cy - F.r - 6 * K - 22 * K, r: 22 * K };
      R.hudLeanL = { cx: root.joy.cx - root.joy.r - 6 * K, cy: root.joy.cy - root.joy.r - 14 * K, r: 18 * K };
      R.hudLeanR = { cx: root.joy.cx + root.joy.r + 6 * K, cy: root.joy.cy - root.joy.r - 14 * K, r: 18 * K };
      R.hudProne = { cx: F.cx - F.r - 28 * K, cy: F.cy + 32 * K + 46 * K, r: 18 * K };
    },
    touchDown: function (p, id) {
      var R = root.R; if (!inBR() || !R.hudAds) return false;
      if (hit(R.hudAds, p)) { IN.touchAds = id; return true; }
      if (hit(R.hudLeanL, p)) { IN.touchLeanL = id; return true; }
      if (hit(R.hudLeanR, p)) { IN.touchLeanR = id; return true; }
      if (R.hudProne && hit(R.hudProne, p)) { toggleProne(); return true; }
      return false;
    },
    touchUp: function (id) { if (IN.touchAds === id) IN.touchAds = null; if (IN.touchLeanL === id) IN.touchLeanL = null; if (IN.touchLeanR === id) IN.touchLeanR = null; },
    draw: function () {
      var ctx = root.ctx, VW = root.VW, VH = root.VH, K = root.UIK, R = root.R, m = root.g.mp, P = root.BRG.P; if (!ctx || !m || !R.hudAds) return;
      ctx.save();
      /* round buttons */
      function btn(c, label, on, col) { ctx.fillStyle = on ? col.replace('.28', '.58') : col; ctx.beginPath(); ctx.arc(c.cx, c.cy, c.r, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.5; ctx.stroke(); root.text(label, c.cx, c.cy + 3.5 * K, 9 * K, '#fff', 'center', true); }
      btn(R.hudAds, 'ADS', IN.touchAds !== null || IN.adsKey, 'rgba(255,120,120,.28)');
      btn(R.hudLeanL, 'Q', IN.touchLeanL !== null || IN.leanL, 'rgba(120,200,255,.28)');
      btn(R.hudLeanR, 'E', IN.touchLeanR !== null || IN.leanR, 'rgba(120,200,255,.28)');
      btn(R.hudProne, 'PRN', !!m.prone, 'rgba(0,229,255,.28)');
      /* stamina bar (above health) */
      var bw = Math.min(180 * K, VW * 0.22), bx = 12 * K, by = VH - 46 * K - 14 * K, fr = clamp(m.stam / CFG.stamMax, 0, 1);
      ctx.fillStyle = 'rgba(8,16,30,.7)'; ctx.fillRect(bx, by, bw, 7 * K);
      ctx.fillStyle = m.exhausted ? '#ff6b6b' : (fr < 0.3 ? '#ffb84d' : '#ffe27a'); ctx.fillRect(bx, by, bw * fr, 7 * K);
      root.text('STAMINA', bx + 3 * K, by - 2 * K, 7 * K, '#9fb6d2', 'left', true);
      /* speed / gait indicator + movement direction arrow above joystick */
      var jc = root.joy, gt = m.gaitKey || 'Idle';
      root.text(gt.toUpperCase() + '  ' + (m.speed || 0).toFixed(1) + ' m/s', jc.cx, jc.cy - jc.r - 40 * K, 9 * K, m.sprint ? '#ffd24a' : '#bfe4ff', 'center', true);
      if ((m.speed || 0) > 0.4) {
        var ang = Math.atan2(m.vx, m.vz) - root.camOrbit.yaw + PI;    /* movement dir relative to camera */
        ctx.save(); ctx.translate(jc.cx, jc.cy); ctx.rotate(ang); ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.moveTo(0, -jc.r - 14 * K); ctx.lineTo(7 * K, -jc.r - 2 * K); ctx.lineTo(-7 * K, -jc.r - 2 * K); ctx.fill(); ctx.restore();
      }
      ctx.restore();
      /* compass strip */
      UI.compass(ctx, VW, VH, K);
      drawSpeedFX(ctx, VW, VH, 0.016, m);
    },
    compass: function (ctx, VW, VH, K) {
      var hd = ((-root.camOrbit.yaw * 180 / PI) % 360 + 360) % 360, w = Math.min(300 * K, VW * 0.36), x0 = VW / 2 - w / 2, y0 = 6 * K, h = 20 * K, span = 120;
      ctx.save(); ctx.fillStyle = 'rgba(8,16,32,.55)'; ctx.fillRect(x0, y0, w, h); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
      ctx.textAlign = 'center'; ctx.font = 'bold ' + (9 * K) + 'px sans-serif';
      for (var a = -180; a <= 540; a += 15) {
        var rel = a - hd; while (rel > 180) rel -= 360; while (rel < -180) rel += 360;
        if (abs(rel) > span / 2) continue;
        var x = x0 + w / 2 + rel / span * w, lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[((a % 360) + 360) % 360], big = lab !== undefined || ((a % 360) + 360) % 360 % 45 === 0;
        ctx.fillStyle = lab ? (lab === 'N' ? '#ff6b6b' : '#fff') : 'rgba(190,225,255,.75)';
        if (lab) ctx.fillText(lab, x, y0 + 14 * K); else if (big) ctx.fillText(String(((a % 360) + 360) % 360), x, y0 + 14 * K); else ctx.fillRect(x - 0.5, y0 + 12 * K, 1, 4 * K);
      }
      ctx.fillStyle = '#ffd24a'; ctx.beginPath(); ctx.moveTo(VW / 2, y0 + h); ctx.lineTo(VW / 2 - 4 * K, y0 + h + 5 * K); ctx.lineTo(VW / 2 + 4 * K, y0 + h + 5 * K); ctx.fill();
      ctx.restore();
    }
  };

  /* ------------------------------------------------------------------ */
  /* SURFACE DETECTION                                                   */
  /* ------------------------------------------------------------------ */
  function surfaceAt(m, W) {
    if (W.groundAt && W.HF) { var f = W.groundAt(m.x, m.z, m.y), t = W.HF(m.x, m.z); if (f > t + 0.12) return 'interior'; }
    if (typeof TPS.roadAt === 'function' && TPS.roadAt(m.x, m.z)) return 'concrete';
    return 'grass';
  }

  /* ------------------------------------------------------------------ */
  /* PUBLIC API                                                          */
  /* ------------------------------------------------------------------ */
  var TPS = {
    cfg: CFG, step: step, recoil: recoil, recoilTick: recoilTick, initM: initM, surfaceAt: surfaceAt,
    cam: { tick: camTick, apply: camApply, follow: camFollow, reset: camReset, trauma: addTrauma, land: camLand, shot: camShot, hit: camHit, state: cam, cyclePreset: cyclePreset },
    audio: { step: footstep, land: landSfx, jump: jumpSfx, breath: breathTick },
    fx: { init: fxInit, dust: dust, tick: fxTick, speedLines: drawSpeedFX },
    anim: { post: animPost }, ui: UI, input: IN, toggleProne: toggleProne, roadAt: null,
    fovAdd: function (m) { return cam.out.fov; },
    touchDown: UI.touchDown, touchUp: UI.touchUp,
    setup: setupInput
  };
  root.TPS = TPS;
  if (typeof module !== 'undefined' && module.exports) module.exports = TPS;
})(typeof window !== 'undefined' ? window : globalThis);
