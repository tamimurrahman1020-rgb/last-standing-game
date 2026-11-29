/* Smoke test of tps-glue.js against stubbed game globals (catches typos / undefined references) */
var fs = require('fs'), vm = require('vm');
var logs = [], hurt = [], sounds = [];
var ctx = { console: { log: function (s) { logs.push(String(s)); } }, Math: Math, document: { getElementById: function () { return null; }, createElement: function () { return { getContext: function () { return {}; } }; } }, navigator: { maxTouchPoints: 0 } };
ctx.window = ctx; ctx.globalThis = ctx;
ctx.addEventListener = function () {}; ctx.g = { mp: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, on: true, coyote: .12, air: 1, land: 0, bob: 0, safeY: 0 }, br: true, speedN: 0, phase: 0, player: {} };
ctx.joy = { id: 1, cx: 0, cy: 0, r: 60, kx: 0, ky: -60 }; ctx.KEY_DIR = { a: 0, d: 0, w: 0, s: 0, sh: 0 }; ctx.FREELOOK = { active: false, bodyYaw: 0 }; ctx.camOrbit = { yaw: 0, pitch: 0 };
ctx.gun = { firing: false, reload: 0 }; ctx.BRG = { P: { alive: true }, ready: true, layout: function () { ctx.__layout = 1; }, drawHud: function () {}, }; ctx.curW = function () { return { rel: 2 }; };
ctx.jumpPressed = false; ctx.GROUND = 450; ctx.toastTxt = ''; ctx.toastT = 0; ctx.state = 'play';
ctx.Sound = { ctx: null, muted: false, jump: function () { sounds.push('jump'); }, land: function () { sounds.push('land'); }, double: function () { sounds.push('double'); }, click: function () {} };
ctx.ProcAnim = { pick: function (s, p) { return s > 4 ? 'Run' : 'Walk'; }, STY: { Walk: { duty: .6, S: 1.2, bs: 1 }, Run: { duty: .5, S: 1.6, bs: 1 } } };
ctx.hurtPlayer = function (d) { hurt.push(d); };
ctx.LobbyWorld3D = { X: { colReady: function () { return false; } }, brHeight: function (x, z) { return 0; }, brSpawn: function () { return { x: 0, y: 0, z: 0 }; }, isBRDropActive: function () { return false; }, getScene: function () { return null; } };
ctx.resetRun = function () {}; ctx.brStep = function () { logs.push('OLD brStep used'); };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('tps-system.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('tps-glue.js', 'utf8'), ctx);
var m = ctx.g.mp, ok = true;
function chk(c, msg) { console.log((c ? '  PASS  ' : '  FAIL  ') + msg); if (!c) ok = false; }
for (var i = 0; i < 240; i++) { if (i === 150) ctx.jumpPressed = true; ctx.brStep(1 / 60); }
chk(logs.indexOf('TPS glue active') >= 0, 'glue installed');
chk(!logs.some(function (l) { return /fail|OLD/.test(l); }), 'no exceptions / no fallback to the old brStep (' + logs.filter(function (l) { return /fail|OLD/.test(l); }).join('|') + ')');
chk(m.z < -10, 'player moved forward (z=' + m.z.toFixed(1) + ')');
chk(sounds.indexOf('jump') >= 0, 'jump event wired');
chk(typeof m.cyc === 'number' && isFinite(m.bob), 'legacy fields cyc/bob still produced');
ctx.BRG.layout(); chk(ctx.__layout === 1, 'BRG.layout wrapper calls original');
// fall damage via glue
m.y = 30; m.on = false; m.vy = 0; m.coyote = 0; ctx.joy.id = null; for (i = 0; i < 400; i++) ctx.brStep(1 / 60); chk(hurt.length > 0 && hurt[0] > 0, 'fall damage routed to hurtPlayer (' + (hurt[0] || 0).toFixed(0) + ')');
// ads/lean inputs
ctx.TPS.input.adsKey = 1; ctx.TPS.input.leanR = 1; for (i = 0; i < 40; i++) ctx.brStep(1 / 60); chk(m.ads > .9 && m.lean > .9, 'ADS + lean inputs reach player state (ads ' + m.ads.toFixed(2) + ', lean ' + m.lean.toFixed(2) + ')');
console.log(ok ? '\nGLUE SMOKE OK' : '\nGLUE SMOKE FAILED'); process.exit(ok ? 0 : 1);
