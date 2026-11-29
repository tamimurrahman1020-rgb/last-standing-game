/* Headless tests for the pure logic in tps-system.js (no DOM, no THREE). Run: node tps-tests.js */
var TPS = require('./tps-system.js');
var pass = 0, fail = 0;
function ok(c, msg) { if (c) { pass++; console.log('  PASS  ' + msg); } else { fail++; console.log('  FAIL  ' + msg); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

function mk() { return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, on: true, coyote: .12, air: 1, land: 0, bob: 0, safeY: 0 }; }
var flat = { HF: function () { return 0; }, move: null, groundAt: null, bound: 490 };
function inp(o) { var b = { jx: 0, jy: 0, yaw: 0, sprintReq: false, jump: false, alive: true, crouchReq: false, firing: false, reloadFrac: -1, adsReq: false, leanReq: 0 }; for (var k in o) b[k] = o[k]; return b; }
function run(m, seconds, i, W, dt) { dt = dt || 1 / 60; var evs = []; for (var t = 0; t < seconds; t += dt) { var e = TPS.step(m, dt, i, W || flat); evs.push(e); if (i.jump) i = inp(Object.assign({}, i, { jump: false })); } return evs; }

console.log('\n[movement speeds]');
var m = mk(); run(m, 3, inp({ jy: -1 })); ok(near(m.speed, 5.0, 0.15), 'full stick forward settles at run speed ~5 m/s (got ' + m.speed.toFixed(2) + ')');
m = mk(); run(m, 3, inp({ jy: -0.45 })); ok(m.speed > 2.0 && m.speed < 3.2, 'slight push = walk, ~<=3 m/s (got ' + m.speed.toFixed(2) + ')');
m = mk(); run(m, 4, inp({ jy: -1, sprintReq: true })); ok(near(m.speed, 7.0, 0.2), 'sprint settles at ~7 m/s (got ' + m.speed.toFixed(2) + ')');
m = mk(); m.crouch = true; run(m, 3, inp({ jy: -1 })); ok(near(m.speed, 1.9, 0.15), 'crouch ~1.9 m/s (got ' + m.speed.toFixed(2) + ')');
m = mk(); m.prone = true; run(m, 3, inp({ jy: -1 })); ok(near(m.speed, 0.9, 0.12), 'prone crawl ~0.9 m/s (got ' + m.speed.toFixed(2) + ')');
m = mk(); run(m, 3, inp({ jy: 1 })); ok(m.speed < 4.0 && m.speed > 3, 'backpedal slower than forward run (got ' + m.speed.toFixed(2) + ')');

console.log('\n[acceleration / inertia]');
m = mk(); TPS.step(m, 1 / 60, inp({ jy: -1 }), flat); ok(m.speed < 1.0, 'no instant start: first frame speed ' + m.speed.toFixed(2) + ' < 1');
m = mk(); run(m, 0.1, inp({ jy: -1 })); var s100 = m.speed; ok(s100 > 1 && s100 < 4, 'speed ramps smoothly (0.1s -> ' + s100.toFixed(2) + ')');
m = mk(); run(m, 3, inp({ jy: -1 })); var v0 = m.speed; run(m, 1 / 60, inp({})); ok(m.speed > v0 * 0.9, 'no instant stop: one frame after release speed is still ' + m.speed.toFixed(2));
run(m, 1.0, inp({})); ok(m.speed < 0.2, 'comes to rest within 1 s after release (' + m.speed.toFixed(2) + ')');
// tier transitions smooth: max per-frame speed change while going walk -> run -> sprint
m = mk(); var prev = 0, maxD = 0; for (var t = 0; t < 4 * 60; t++) { var i = inp({ jy: -1, sprintReq: t > 120 }); TPS.step(m, 1 / 60, i, flat); maxD = Math.max(maxD, Math.abs(m.speed - prev)); prev = m.speed; } ok(maxD < 0.4, 'max per-frame speed change during run->sprint ' + maxD.toFixed(3) + ' m/s (no snapping)');

console.log('\n[air control / momentum]');
m = mk(); run(m, 2, inp({ jy: -1 })); run(m, 1 / 60, inp({ jy: -1, jump: true })); var vj = m.speed; run(m, 0.3, inp({})); ok(m.on === false && m.speed > vj * 0.95, 'momentum kept in air with no input (' + vj.toFixed(2) + ' -> ' + m.speed.toFixed(2) + ')');

console.log('\n[jump arc / coyote / buffer / double jump]');
m = mk(); var maxY = 0, evs = run(m, 1.5, inp({ jump: true })); evs.forEach(function () { }); // rerun tracking height
m = mk(); maxY = 0; var jumped = false; for (t = 0; t < 120; t++) { var e = TPS.step(m, 1 / 60, inp({ jump: t === 0 }), flat); if (e.jumped) jumped = true; maxY = Math.max(maxY, m.y); }
ok(jumped, 'jump fires'); ok(maxY > 1.5 && maxY < 2.2, 'jump apex ~1.8 m with g=24 (got ' + maxY.toFixed(2) + ')'); ok(m.on, 'lands back on ground');
// coyote: walk off an edge then press jump 80 ms later
var edge = { HF: function (x) { return x < 1 ? 0 : -6; }, move: null, groundAt: null, bound: 490 };
m = mk(); jumped = false; var fell = 0; for (t = 0; t < 200; t++) { var e2 = TPS.step(m, 1 / 60, inp({ jy: -1, yaw: -Math.PI / 2, jump: false }), edge); if (!m.on && !fell) fell = t; if (fell && t === fell + 5) { var e3 = TPS.step(m, 1 / 60, inp({ jy: -1, yaw: -Math.PI / 2, jump: true }), edge); if (e3.jumped) jumped = true; break; } }
ok(jumped, 'coyote time: jump accepted ~80 ms after leaving the edge');
// jump buffer: press jump 100ms before landing
m = mk(); m.y = 2; m.on = false; m.vy = 0; var buf = false; for (t = 0; t < 120; t++) { var press = (m.y < 0.6 && m.vy < 0 && !buf); var e4 = TPS.step(m, 1 / 60, inp({ jump: press }), flat); if (press) buf = true; if (buf && e4.jumped) { buf = 'done'; break; } }
ok(buf === 'done', 'jump buffering: early press is executed on landing');
m = mk(); m.on = false; m.y = 3; m.vy = 0; m.coyote = 0; m.air = 1; var dj = false; for (t = 0; t < 4; t++) { var e5 = TPS.step(m, 1 / 60, inp({ jump: t === 1 }), { HF: function () { return -50; }, bound: 490 }); if (e5.doubleJumped) dj = true; }
ok(dj, 'double jump works once in air');

console.log('\n[stamina]');
m = mk(); run(m, 20, inp({ jy: -1, sprintReq: true })); ok(m.exhausted || m.stam < 100, 'stamina drains while sprinting (stam=' + m.stam.toFixed(1) + ', exhausted=' + m.exhausted + ')');
var guard = 0; while (!m.exhausted && guard++ < 3000) TPS.step(m, 1 / 60, inp({ jy: -1, sprintReq: true }), flat); TPS.step(m, 1 / 60, inp({ jy: -1, sprintReq: true }), flat); var exhausted = m.exhausted; ok(exhausted && !m.sprint && m.speed < 7, 'sprint is blocked when exhausted (speed falls to ' + m.speed.toFixed(2) + ')'); run(m, 3, inp({})); run(m, 4, inp({})); ok(!m.exhausted && m.stam > 28, 'stamina regenerates and sprint returns (' + m.stam.toFixed(1) + ')');

console.log('\n[fall damage / landing roll]');
function fall(h, moving) { var mm = mk(); mm.y = h; mm.on = false; mm.coyote = 0; var dmg = 0, rolled = false, landed = 0; for (var t = 0; t < 400; t++) { var e = TPS.step(mm, 1 / 60, inp(moving ? { jy: -1 } : {}), flat); if (e.landed) { landed = e.landed; dmg = e.fallDmg; rolled = e.rolled; break; } } return { dmg: dmg, rolled: rolled, landed: landed }; }
var f1 = fall(2, false); ok(f1.dmg === 0, 'small drop (2 m): no damage (impact ' + f1.landed.toFixed(1) + ')');
var f2 = fall(10, false); ok(f2.dmg > 0 && !f2.rolled, '10 m drop standing: damage ' + f2.dmg.toFixed(0) + ' (impact ' + f2.landed.toFixed(1) + ')');
var f3 = fall(10, true); ok(f3.rolled && f3.dmg < f2.dmg, '10 m drop while moving: landing roll cuts damage ' + f2.dmg.toFixed(0) + ' -> ' + f3.dmg.toFixed(0));

console.log('\n[slopes]');
var ramp = function (deg) { var k = Math.tan(deg * Math.PI / 180); return { HF: function (x, z) { return -z * k; }, move: null, groundAt: null, bound: 490 }; };
function slopeSpeed(deg) { var mm = mk(); var W = ramp(deg); var yawFwd = 0; /* forward = -z */ for (var t = 0; t < 240; t++) { mm.y = W.HF(mm.x, mm.z); TPS.step(mm, 1 / 60, inp({ jy: -1, yaw: yawFwd }), W); } return mm.speed; }
var s0 = slopeSpeed(0), s30 = slopeSpeed(30), s45 = slopeSpeed(45); ok(s30 < s0 && s45 < s30, 'uphill slows on steeper slopes: 0deg ' + s0.toFixed(2) + ', 30deg ' + s30.toFixed(2) + ', 45deg ' + s45.toFixed(2));

console.log('\n[vault]');
/* wall at z<-1 with a 1.2 m high top; player runs in -z direction */
var wallW = {
  HF: function () { return 0; },
  groundAt: function (x, z, y) { return (z < -1.0 && 1.2 <= y + 0.85) ? 1.2 : 0; },
  move: function (x, y, z, nx, nz, r, h) { var hit = (nz - r) < -1.0 && y < 1.2 - 0.85 + 0.001 && false; var blocked = (nz - r) < -1.0 && y + 0.85 < 1.2; return { x: blocked ? x : nx, z: blocked ? z : nz, hit: blocked }; }
};
m = mk(); m.z = 0.2; var vaulted = false, minY = 99, maxYv = 0; for (t = 0; t < 180; t++) { var ev = TPS.step(m, 1 / 60, inp({ jy: -1, yaw: 0 }), wallW); if (ev.vaulted) vaulted = true; maxYv = Math.max(maxYv, m.y); }
ok(vaulted, 'auto-vault triggers when running into a 1.2 m obstacle'); ok(m.z < -1.0 && near(m.y, 1.2, 0.05), 'player ends on top of the obstacle (z=' + m.z.toFixed(2) + ', y=' + m.y.toFixed(2) + ')');
var tall = { HF: wallW.HF, move: wallW.move, groundAt: function (x, z, y) { return (z < -1.0 && 2.2 <= y + 0.85) ? 2.2 : 0; } };
m = mk(); m.z = 0.2; vaulted = false; for (t = 0; t < 120; t++) { var ev6 = TPS.step(m, 1 / 60, inp({ jy: -1, yaw: 0 }), tall); if (ev6.vaulted) vaulted = true; } ok(!vaulted, 'a 2.2 m wall is NOT vaulted');

console.log('\n[lean / ADS / reload cancel]');
m = mk(); run(m, 1, inp({ leanReq: 1 })); ok(m.lean > 0.95, 'lean right reaches ~1 (' + m.lean.toFixed(2) + ')'); run(m, 1, inp({ leanReq: 1, jy: -1, sprintReq: true })); ok(Math.abs(m.lean) < 0.1, 'lean released when sprinting');
m = mk(); run(m, 1, inp({ adsReq: true })); ok(m.ads > 0.95, 'ADS blend reaches ~1 (' + m.ads.toFixed(2) + ')'); m = mk(); run(m, 3, inp({ jy: -1, adsReq: true })); ok(m.speed < 3.5, 'ADS slows movement (' + m.speed.toFixed(2) + ' m/s)');
m = mk(); var cancel = false; run(m, 1, inp({ jy: -1 })); var evx = TPS.step(m, 1 / 60, inp({ jy: -1, sprintReq: true, reloadFrac: 0.3 }), flat); ok(evx.cancelReload, 'sprint during first 60% of reload cancels it');
m = mk(); run(m, 1, inp({ jy: -1 })); evx = TPS.step(m, 1 / 60, inp({ jy: -1, sprintReq: true, reloadFrac: 0.8 }), flat); ok(!evx.cancelReload && !m.sprint, 'late in reload: sprint blocked instead (finish reload)');

console.log('\n[footsteps]');
m = mk(); var steps = 0; evs = run(m, 5, inp({ jy: -1 })); evs.forEach(function (e) { if (e.stepped) steps++; }); ok(steps >= 9 && steps <= 14, 'run: ~2.6 steps/s over 5 s -> ' + steps + ' steps');

console.log('\n[camera]');
var C = TPS.cam, CFG = TPS.cfg;
C.reset(); var S = { tx: 0, ty: 1.6, tz: 0, yaw: 0, pitch: 0, free: false, ads: 0, lean: 0, sprint: false, rayFn: null, hf: function () { return 0; } };
var o = C.follow(1 / 60, S); ok(near(Math.hypot(o.x, o.z), 2.6, 0.5), 'medium preset: camera ~2.6 m behind (got ' + Math.hypot(o.x - 0, o.z - 0).toFixed(2) + ')');
var lagS = { tx: 5, ty: 1.6, tz: 0, yaw: 0, pitch: 0, free: false, ads: 0, lean: 0, rayFn: null, hf: S.hf }; var o2 = C.follow(1 / 60, lagS); var pivotX = o2.x - 0.42 * 1; ok(pivotX < 4.5, 'camera lags behind a sudden target move (pivot at x=' + pivotX.toFixed(2) + ' vs target 5)');
C.reset(); var wallRay = function (ox, oy, oz, dx, dy, dz, mx) { return (dz > 0.5 && 1.0 < mx) ? { d: 1.0 } : null; }; var oc = C.follow(1 / 60, Object.assign({}, S, { rayFn: wallRay }));
ok(Math.hypot(oc.x, oc.z) < 1.2, 'camera pulls in when a wall is behind (distance ' + Math.hypot(oc.x, oc.z).toFixed(2) + ')');
var d1 = C.state.d; for (t = 0; t < 120; t++) C.follow(1 / 60, S); ok(C.state.d > d1 + 0.8, 'and eases back out when the wall is gone (' + d1.toFixed(2) + ' -> ' + C.state.d.toFixed(2) + ')');
C.reset(); for (t = 0; t < 90; t++) C.follow(1 / 60, Object.assign({}, S, { ads: 1 })); ok(Math.hypot(C.follow(1 / 60, Object.assign({}, S, { ads: 1 })).x, 0) < 1.9, 'ADS pulls camera closer / over-shoulder (' + C.state.d.toFixed(2) + ' m)');
var before = C.state.trauma; C.land(26); ok(C.state.trauma > 0.4, 'landing adds camera trauma (' + C.state.trauma.toFixed(2) + ')'); C.tick(1 / 60, { sprint: false, speed: 0, on: true, ads: 0, lean: 0 }, 0); ok(Math.abs(C.state.out.pitchAdd) > 0 || Math.abs(C.state.out.rollAdd) > 0, 'shake produces rotation offsets');
for (t = 0; t < 300; t++) C.tick(1 / 60, { sprint: false, speed: 0, on: true, ads: 0, lean: 0 }, 0); ok(C.state.trauma === 0, 'trauma decays to zero');
C.tick(1 / 60, { sprint: false, speed: 5, on: true, ads: 0, lean: 0 }, 1); for (t = 0; t < 60; t++) C.tick(1 / 60, { sprint: false, speed: 5, on: true, ads: 0, lean: 0 }, 1); ok(C.state.out.rollAdd < -0.02, 'strafing right tilts camera (roll ' + C.state.out.rollAdd.toFixed(3) + ')');

console.log('\n[recoil]');
var seq = []; var fixedRnd = function () { return 0.5; }; for (t = 0; t < 10; t++) seq.push(TPS.recoil(6, { crouch: false, ads: 0, on: true, speed: 0 }, fixedRnd));
ok(seq[5].pitch > seq[0].pitch * 0.95, 'spray climbs as shots continue (shot1 ' + seq[0].pitch.toFixed(4) + ' -> shot6 ' + seq[5].pitch.toFixed(4) + ')');
var crouchR = TPS.recoil(6, { crouch: true, ads: 0, on: true, speed: 0 }, fixedRnd), adsR = TPS.recoil(6, { crouch: false, ads: 1, on: true, speed: 0 }, fixedRnd), runR = TPS.recoil(6, { crouch: false, ads: 0, on: true, speed: 5 }, fixedRnd);
ok(crouchR.pitch < runR.pitch && adsR.pitch < runR.pitch, 'crouch/ADS reduce recoil, running increases it');
var yawSeen = {}; seq.forEach(function (r) { yawSeen[Math.sign(r.yaw)] = 1; }); ok(Object.keys(yawSeen).length > 1, 'horizontal drift sways left and right (pattern, not just random)');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
