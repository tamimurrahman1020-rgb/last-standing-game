/* Animation-layer test with the real three.js r128 and a synthetic humanoid skeleton */
global.window = global; global.document = { createElement: function () { return { getContext: function () { return {}; }, width: 0, height: 0 }; } };
var THREE = require('./three.min.js'); global.THREE = THREE.THREE || THREE;
var TPS = require('./tps-system.js');
var pass = 0, fail = 0; function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
var T = global.THREE;
function bone(name, x, y, z, parent) { var b = new T.Bone(); b.name = name; b.position.set(x, y, z); if (parent) parent.add(b); return b; }
function build() {
  var hero = new T.Group(); var hips = bone('HIPS', 0, 0.95, 0, hero);
  var names = {};
  [['LEFT', 0.1], ['RIGHT', -0.1]].forEach(function (s) {
    var up = bone(s[0] + ' UPPER LEG', s[1], 0, 0, hips), lo = bone(s[0] + ' LOWER LEG', 0, -0.45, 0.02, up), ft = bone(s[0] + ' FOOT', 0, -0.45, -0.02, lo);
    names[s[0] + ' UPPER LEG'] = up; names[s[0] + ' LOWER LEG'] = lo; names[s[0] + ' FOOT'] = ft;
  });
  var spine = bone('SPINE', 0, 0.1, 0, hips), neck = bone('NECK', 0, 0.5, 0, spine), head = bone('HEAD', 0, 0.12, 0, neck);
  hero.updateMatrixWorld(true);
  return { hero: hero, hips: hips, head: head, neck: neck, names: names };
}
var S = build(), findBone = function (root, n) { return S.names[n] || null; };
var m = { on: true, lean: 0, roll: 0, prone: false, vault: null, speed: 0 };
function post(groundY, dt, extra) { TPS.anim.post(S.hero, { hips: S.hips, head: S.head, neck: S.neck }, { m: Object.assign(m, extra || {}), dt: dt || 1 / 60, groundY: groundY, aimYaw: 0, aimPitch: 0.2, findBone: findBone }); S.hero.updateMatrixWorld(true); }
function footY(side) { var v = new T.Vector3(); S.names[side + ' FOOT'].getWorldPosition(v); return v; }

console.log('[foot IK]');
var restL = footY('LEFT').y, restR = footY('RIGHT').y; console.log('  rest foot heights: ' + restL.toFixed(3) + ', ' + restR.toFixed(3));
/* ground is 0.2 m higher under the left foot, flat under the right (stair step) */
var step = function (x, z) { return x > 0 ? 0.2 : 0; };
for (var i = 0; i < 90; i++) post(step);
var fl = footY('LEFT'), fr = footY('RIGHT');
ok(Math.abs(fl.y - (restL + 0.2)) < 0.035, 'left foot raised onto the 0.2 m step (rest ' + restL.toFixed(3) + ' -> ' + fl.y.toFixed(3) + ')');
ok(Math.abs(fr.y - restR) < 0.06, 'right foot stays on the flat ground (' + fr.y.toFixed(3) + ')');
var l1 = S.names['LEFT UPPER LEG'], k1 = S.names['LEFT LOWER LEG'], p = new T.Vector3(), q = new T.Vector3(); l1.getWorldPosition(p); k1.getWorldPosition(q);
ok(Math.abs(p.distanceTo(q) - 0.45) < 0.01, 'bone lengths preserved by IK (thigh ' + p.distanceTo(q).toFixed(3) + ')');
/* undo registry: if the "animation" resets the bones, nothing accumulates */
var hipsY0 = S.hips.position.y; for (i = 0; i < 300; i++) post(step); ok(Math.abs(S.hips.position.y - hipsY0) < 0.12, 'pelvis offset does not accumulate over 300 frames (' + hipsY0.toFixed(3) + ' -> ' + S.hips.position.y.toFixed(3) + ')');
for (i = 0; i < 90; i++) post(function () { return 0; }); ok(Math.abs(footY('LEFT').y - restL) < 0.03, 'feet return to rest when ground is flat again');
var airW = TPS.cfg; m.on = false; for (i = 0; i < 60; i++) post(step); ok(Math.abs(footY('LEFT').y - restL) < 0.04, 'IK fades out in the air (no foot snapping)'); m.on = true;

console.log('[body lean / roll / prone]');
S.hero.rotation.set(0, 0, 0); S.hero.position.set(0, 0, 0);
function heroTilt() { var up = new T.Vector3(0, 1, 0).applyQuaternion(S.hero.quaternion); return up; }
for (i = 0; i < 60; i++) { S.hero.quaternion.set(0, 0, 0, 1); S.hero.position.set(0, 0, 0); post(function () { return 0; }, 1 / 60, { lean: 1 }); }
var up = heroTilt(); ok(up.x < -0.05, 'lean right (+1) tilts body toward character right (up.x=' + up.x.toFixed(3) + ', hero faces +Z so right is -X)');
for (i = 0; i < 90; i++) { S.hero.quaternion.set(0, 0, 0, 1); S.hero.position.set(0, 0, 0); post(function () { return 0; }, 1 / 60, { lean: 0, prone: true, crouch: true }); }
up = heroTilt(); ok(up.z > 0.9, 'prone lays the body down, head toward facing direction (up.z=' + up.z.toFixed(2) + ')');
var pz = S.hero.position.y; ok(pz >= -0.01, 'prone pivot keeps the body above the ground (root y=' + pz.toFixed(2) + ')');
m.prone = false; var rollTilts = [];
for (i = 0; i < 30; i++) { S.hero.quaternion.set(0, 0, 0, 1); S.hero.position.set(0, 0, 0); m.roll = 0.55 * (1 - i / 30); post(function () { return 0; }, 1 / 60, { lean: 0, prone: false, roll: m.roll }); rollTilts.push(heroTilt().z); }
ok(Math.max.apply(null, rollTilts) > 0.7, 'landing roll rotates the body through a full forward flip (max up.z ' + Math.max.apply(null, rollTilts).toFixed(2) + ')');
m.roll = 0; S.hero.quaternion.set(0, 0, 0, 1); S.hero.position.set(0, 0, 0);

console.log('[head look-at]');
var yawBefore = new T.Vector3(0, 0, 1).applyQuaternion(S.head.getWorldQuaternion(new T.Quaternion()));
for (i = 0; i < 60; i++) { S.hero.quaternion.setFromAxisAngle(new T.Vector3(0, 1, 0), 0); S.hero.position.set(0, 0, 0); TPS.anim.post(S.hero, { hips: S.hips, head: S.head, neck: S.neck }, { m: Object.assign(m, { lean: 0, prone: false, roll: 0 }), dt: 1 / 60, groundY: function () { return 0; }, aimYaw: Math.PI - 0.6, aimPitch: 0.3, findBone: findBone }); S.hero.updateMatrixWorld(true); }
var hf = new T.Vector3(0, 0, 1).applyQuaternion(S.head.getWorldQuaternion(new T.Quaternion())); var turned = Math.abs(Math.atan2(hf.x, hf.z));
ok(turned > 0.15 && turned < 1.0, 'head turns toward aim direction, clamped (' + (turned * 57.3).toFixed(0) + ' deg)');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
