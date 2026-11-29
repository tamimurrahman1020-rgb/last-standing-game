/* =====================================================================
   LAST STANDING — TPS GLUE
   Runs after tps-system.js. Replaces the global brStep with the TPS
   locomotion step and wires events -> audio / camera / fx / HUD.
   If anything throws, the previous brStep is used as a fallback so the
   game can never freeze because of this layer.
   ===================================================================== */
(function () {
  'use strict';
  if (typeof TPS === 'undefined' || typeof brStep !== 'function') { console.log('TPS glue: prerequisites missing'); return; }
  TPS.setup();

  var __oldBrStep = brStep, __fails = 0, W = { HF: null, move: null, groundAt: null, bound: 490 };

  function tpsBrStep(dt) {
    var m = g.mp; if (dt > .05) dt = .05;
    var X = LobbyWorld3D.X, colOn = !!(X && X.colReady());
    var jx = 0, jy = 0;
    if (joy.id !== null) { jx = (joy.kx - joy.cx) / joy.r; jy = (joy.ky - joy.cy) / joy.r; }
    else if (KEY_DIR.a || KEY_DIR.d || KEY_DIR.w || KEY_DIR.s) { jx = KEY_DIR.d - KEY_DIR.a; jy = KEY_DIR.s - KEY_DIR.w; }
    var mag = Math.hypot(jx, jy); if (mag < .16) { jx = 0; jy = 0; mag = 0; } else if (mag > 1) { jx /= mag; jy /= mag; mag = 1; }
    if (LobbyWorld3D && LobbyWorld3D.isBRDropActive && LobbyWorld3D.isBRDropActive()) {
      try { if (LobbyWorld3D.stepBRDrop) LobbyWorld3D.stepBRDrop(dt, m, jx, jy); } catch (e) {}
      jumpPressed = false; g.speedN = 0; g.player.x = 100; g.player.y = GROUND - 48; g.player.onGround = m.on; g.player.vy = m.vy; return;
    }
    if (!TPS.fx || !TPS.fxReady) { try { var sc = LobbyWorld3D.getScene && LobbyWorld3D.getScene(); if (sc) { TPS.fx.init(sc); TPS.fxReady = true; } } catch (e) {} }
    if (!TPS.roadAt && LobbyWorld3D.brIsRoad) TPS.roadAt = LobbyWorld3D.brIsRoad;
    TPS.initM(m);
    var alive = !!BRG.P.alive, IN = TPS.input;

    /* sprint latch: hold shift, or push the stick fully forward for 0.5 s, or tap SPRINT */
    var moving = mag > 0 && alive, usingInput = (joy.id !== null || mag >= .16), fwdIn = -jy;
    if (moving && usingInput && mag > .97 && fwdIn > .35) m.rimT = (m.rimT || 0) + dt; else m.rimT = 0;
    if (m.rimT > .5 || KEY_DIR.sh) m.sprintWant = true;
    if (!moving || !usingInput || !alive || gun.firing || m.crouch) m.sprintWant = false;

    var refYaw = FREELOOK.active ? FREELOOK.bodyYaw : camOrbit.yaw;
    var rf = (gun.reload > 0 && curW() && curW().rel) ? 1 - gun.reload / curW().rel : -1;
    var inp = {
      jx: jx, jy: jy, yaw: refYaw, sprintReq: !!(m.sprintWant || KEY_DIR.sh), jump: jumpPressed, alive: alive,
      crouchReq: !!IN.ctrl, firing: !!gun.firing, reloadFrac: rf,
      adsReq: !!(IN.adsKey || IN.touchAds !== null),
      leanReq: ((IN.leanR || IN.touchLeanR !== null) ? 1 : 0) - ((IN.leanL || IN.touchLeanL !== null) ? 1 : 0)
    };
    jumpPressed = false;
    W.HF = LobbyWorld3D.brHeight;
    W.move = colOn ? function (x, y, z, nx, nz, r, h) { return X.move(x, y, z, nx, nz, r, h); } : null;
    W.groundAt = colOn ? function (x, z, y) { return X.groundAt(x, z, y); } : null;

    var ev = TPS.step(m, dt, inp, W);

    /* ---- events ---- */
    if (ev.cancelReload) { gun.reload = 0; toastTxt = 'RELOAD CANCELLED'; toastT = .6; }
    if (ev.jumped || ev.vaulted) { try { Sound.jump(); } catch (e) {} TPS.audio.jump(); }
    if (ev.doubleJumped) { try { Sound.double(); } catch (e) {} }
    var surf = (ev.stepped || ev.landed) ? TPS.surfaceAt(m, W) : 'grass';
    if (ev.landed) {
      TPS.audio.land(ev.landed, surf); TPS.cam.land(ev.landed);
      TPS.fx.dust(m.x, m.y, m.z, m.vx, m.vz, Math.min(14, 4 + ev.landed | 0), surf, 1.4);
      if (ev.fallDmg > 0 && alive) hurtPlayer(ev.fallDmg, null);
      if (ev.rolled) { toastTxt = 'ROLL'; toastT = .5; }
    }
    if (ev.stepped) {
      TPS.audio.step(surf, m.stepKey, m.foot);
      if (m.stepKey === 'run' || m.stepKey === 'sprint') TPS.fx.dust(m.x, m.y, m.z, m.vx, m.vz, m.stepKey === 'sprint' ? 3 : 1, surf, .8);
    }
    TPS.audio.breath(dt, m); TPS.fx.tick(dt); TPS.recoilTick(dt);

    /* ---- compatibility fields used by the animation / hands code ---- */
    var spd = m.speed;
    g.speedN = Math.min(1, spd / 7); g.phase += dt * Math.min(spd, 8) * 1.5;
    m.gait = ProcAnim.pick(spd, m.gait || 'Walk'); var S0 = ProcAnim.STY[m.gait];
    if (m.cyc === undefined) m.cyc = 0;
    if (spd > .3 && m.on) m.cyc += dt * spd * S0.duty / S0.S;
    m.land = Math.max(0, (m.land || 0) - dt);
    var ba = (.008 + .0085 * spd) * Math.min(1, spd / 1.2);
    m.bob = (m.on ? -ba * Math.cos(12.566 * (m.cyc - (S0.bs > 0 ? 0 : S0.duty / 2))) : 0) - m.land * .3;
    g.player.x = 100; g.player.y = GROUND - 48; g.player.onGround = m.on; g.player.vy = m.vy;
    if (m.y < -30) { var s0 = LobbyWorld3D.brSpawn(); if (s0) { m.x = s0.x; m.y = s0.y; m.z = s0.z; m.vx = m.vy = m.vz = 0; m.vault = null; } }
  }

  brStep = function (dt) {
    if (__fails > 3) return __oldBrStep(dt);
    try { tpsBrStep(dt); }
    catch (e) { __fails++; console.log('TPS step fail ' + (e && e.message || e)); __oldBrStep(dt); }
  };

  /* HUD / layout wrappers (BRG.layout / BRG.drawHud are looked up dynamically by the game) */
  var __layout = BRG.layout; BRG.layout = function () { __layout(); try { TPS.ui.layout(); } catch (e) {} };
  var __draw = BRG.drawHud; BRG.drawHud = function () { __draw(); try { TPS.ui.draw(); } catch (e) { console.log('TPS hud ' + e); } };
  var __reset = resetRun; resetRun = function () { __reset(); try { TPS.cam.reset(); } catch (e) {} };
  console.log('TPS glue active');
})();
