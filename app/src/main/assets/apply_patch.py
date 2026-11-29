#!/usr/bin/env python3
"""Apply the TPS system to LAST STANDING index.html.
usage: apply_patch.py <in index.html> <out index.html> <tps-system.js> <tps-glue.js>
Every replacement asserts it matched exactly once; nothing is applied silently."""
import sys, re

src, dst, sysjs, gluejs = sys.argv[1:5]
s = open(src, encoding='utf-8').read()
n_patches = 0

def rep(old, new, count=1, label=''):
    global s, n_patches
    c = s.count(old)
    assert c == count, 'PATCH FAILED (%s): expected %d match, found %d: %s' % (label, count, c, old[:90])
    s = s.replace(old, new)
    n_patches += 1

# ---------------------------------------------------------------- road mask (footstep surface = concrete)
rep("brFogObj=null, brLOD=[];", "brFogObj=null, brLOD=[], brRoad=null;", label='road var')
rep("    var H=new Float32Array(BRW*BRW), q;\n    for(q=0;q<H.length;q++) H[q]=-.8;",
    "    var H=new Float32Array(BRW*BRW), q; var RD=new Uint8Array(BRW*BRW);\n    for(q=0;q<H.length;q++) H[q]=-.8;", label='road alloc')
rep("            if(hy>H[j*BRW+i]) H[j*BRW+i]=hy;",
    "            if(hy>H[j*BRW+i]){ H[j*BRW+i]=hy; RD[j*BRW+i]=(mn==='BR_Road_Mat')?1:0; }", label='road mark')
rep("    brHF=H;\n", "    brHF=H; brRoad=RD;\n", label='road store')
rep("  function brHeight(x,z){\n    if(!brHF) return 0;",
    "  function brIsRoad(x,z){\n    if(!brRoad) return false;\n    var ix=Math.round((x-BRO)/BRC), iz=Math.round((z-BRO)/BRC);\n    if(ix<0||iz<0||ix>=BRW||iz>=BRW) return false;\n    return brRoad[iz*BRW+ix]===1;\n  }\n  function brHeight(x,z){\n    if(!brHF) return 0;", label='road query')

# ---------------------------------------------------------------- LobbyWorld3D exports
rep("return {X:BRX,init:init,render:render,",
    "return {X:BRX,getScene:function(){return scene;},brIsRoad:brIsRoad,init:init,render:render,", label='exports')

# ---------------------------------------------------------------- AIM STATE: ADS counts as aiming for the hero pose
rep("var firingNow=!brDrop.active && ((typeof gun!=='undefined'&&gun&&gun.firing)",
    "var firingNow=!brDrop.active && ((mp.ads>.35)||(typeof gun!=='undefined'&&gun&&gun.firing)", label='ads aim pose')

# ---------------------------------------------------------------- TPP CAMERA (spring follow + 3-ray collision + ADS/lean)
old_cam = """    var shOff=freeActive?0.0:0.24, want=freeActive?2.35:1.75;
    var camBodyH=mp.crouch?1.16:1.60;
    var tgt=new THREE.Vector3(mp.x,fy+camBodyH+(mp.bob||0)*.5+.08,mp.z).addScaledVector(vRt,shOff);
    var rw=null;
    try{ rw=BRX.rayWorld(tgt.x,tgt.y,tgt.z,-vAim.x,-vAim.y,-vAim.z,want+0.25); }catch(e){}
    if(rw&&isFinite(rw.d)) want=Math.max(1.10,rw.d-.22);
    if(want<tppCamD) tppCamD=want; else tppCamD=hSm(tppCamD,want,8,dt);
    var cx=tgt.x-vAim.x*tppCamD, cyy=tgt.y-vAim.y*tppCamD, cz=tgt.z-vAim.z*tppCamD;
    var gh=brHeight(cx,cz)+.3; if(cyy<gh) cyy=gh;
    gameCam.position.set(cx,cyy,cz);"""
new_cam = """    var shOff=freeActive?0.0:0.24, want=freeActive?2.35:1.75;
    var camBodyH=(window.TPS&&mp.hEye)?(mp.hEye-.02):(mp.crouch?1.16:1.60);
    var cx=0, cyy=0, cz=0, __tpsCam=false;
    if(window.TPS&&TPS.cfg.cameraOn){
      try{
        var __o=TPS.cam.follow(dt,{tx:mp.x,ty:fy+camBodyH+(mp.bob||0)*.5+.08,tz:mp.z,yaw:vYaw,pitch:vPit,free:freeActive,ads:mp.ads||0,lean:mp.lean||0,sprint:!!mp.sprint&&(mp.speed||0)>4.6,
          rayFn:function(ox,oy,oz,dx,dy,dz,mx){ try{ return BRX.rayWorld(ox,oy,oz,dx,dy,dz,mx); }catch(e){ return null; } },hf:brHeight});
        cx=__o.x; cyy=__o.y; cz=__o.z; tppCamD=TPS.cam.state.d; __tpsCam=true;
      }catch(e){ __tpsCam=false; console.log('TPS cam fail '+(e&&e.message||e)); }
    }
    if(!__tpsCam){
      var tgt=new THREE.Vector3(mp.x,fy+camBodyH+(mp.bob||0)*.5+.08,mp.z).addScaledVector(vRt,shOff);
      var rw=null;
      try{ rw=BRX.rayWorld(tgt.x,tgt.y,tgt.z,-vAim.x,-vAim.y,-vAim.z,want+0.25); }catch(e){}
      if(rw&&isFinite(rw.d)) want=Math.max(1.10,rw.d-.22);
      if(want<tppCamD) tppCamD=want; else tppCamD=hSm(tppCamD,want,8,dt);
      cx=tgt.x-vAim.x*tppCamD; cyy=tgt.y-vAim.y*tppCamD; cz=tgt.z-vAim.z*tppCamD;
      var gh=brHeight(cx,cz)+.3; if(cyy<gh) cyy=gh;
    }
    gameCam.position.set(cx,cyy,cz);"""
rep(old_cam, new_cam, label='tpp camera')

# ---------------------------------------------------------------- FOV (speed / sprint / ADS)
rep("mapFov=hSm(mapFov,72+Math.min(1,sp)*5+mapSprintK*5+(mp.on?0:2.5),6,dt);",
    "mapFov=hSm(mapFov,(window.TPS?(72+TPS.fovAdd(mp)):(72+Math.min(1,sp)*5+mapSprintK*5+(mp.on?0:2.5))),9,dt);", label='fov')

# ---------------------------------------------------------------- shake / tilt applied to the camera rotation, reset hero tilt, post-anim layer
rep("    var tppNow=false;\n    if(mapTPP&&grp===brGroup&&lobbyChar){",
    "    try{ if(window.TPS&&grp===brGroup){ TPS.cam.tick(dt,mp,lat); TPS.cam.apply(gameCam); } }catch(e){}\n    if(mapHero&&window.TPS){ mapHero.rotation.x=0; mapHero.rotation.z=0; }\n    var tppNow=false;\n    if(mapTPP&&grp===brGroup&&lobbyChar){", label='shake + hero reset')
rep("    if(grp===brGroup) brUpdateLOD(gameCam.position);\n    syncSkyFX(gameCam,time);",
    "    if(grp===brGroup) brUpdateLOD(gameCam.position);\n"
    "    if(tppNow&&window.TPS&&grp===brGroup){ try{ TPS.anim.post(mapHero,tppBones,{m:mp,dt:dt,aimYaw:yaw,aimPitch:viewPit,findBone:findBone,"
    "groundY:function(x,z){ var t=brHeight(x,z); try{ if(BRX.colReady&&BRX.colReady()) t=Math.max(t,BRX.groundAt(x,z,mp.y+.6)); }catch(e){} return t; }}); }catch(e){ console.log('TPS anim fail '+(e&&e.message||e)); } }\n"
    "    syncSkyFX(gameCam,time);", label='anim post')

# ---------------------------------------------------------------- keyboard: Q/E become lean (digits still switch weapons)
rep("    else if(e.code==='KeyE') equipWeapon(BRG.P.wi+1);\n    else if(e.code==='KeyQ') equipWeapon(BRG.P.wi-1);\n",
    "    else if(e.code==='KeyE'||e.code==='KeyQ'){ /* lean: handled by TPS */ }\n", label='QE lean')

# ---------------------------------------------------------------- touch: ADS / lean / prone buttons
rep("  if (g.br && BRG.ready && BRG.tap(p)) return;\n",
    "  if (g.br && window.TPS && TPS.touchDown && TPS.touchDown(p,id)) return;\n  if (g.br && BRG.ready && BRG.tap(p)) return;\n", label='touch down')
rep("  if (gun.id===id){ gun.id=null; gun.firing=false; }\n",
    "  if (window.TPS&&TPS.touchUp) TPS.touchUp(id);\n  if (gun.id===id){ gun.id=null; gun.firing=false; }\n", label='touch up')

# ---------------------------------------------------------------- recoil pattern, ADS/stance spread, damage shake
rep("  var k=w.rec*.0045*(.8+Math.random()*.4); camOrbit.pitch=clamp(camOrbit.pitch+k,-1.2,1.2); BRG.aimPitchKick+=k; camOrbit.yaw+=(Math.random()-.5)*k*.9;",
    "  var __rp=(window.TPS&&TPS.recoil)?TPS.recoil(w.rec,g.mp):null;\n"
    "  var k=__rp?__rp.pitch:w.rec*.0045*(.8+Math.random()*.4); camOrbit.pitch=clamp(camOrbit.pitch+k,-1.2,1.2); BRG.aimPitchKick+=k; camOrbit.yaw+=__rp?__rp.yaw:(Math.random()-.5)*k*.9; if(__rp) TPS.cam.shot(__rp);", label='recoil')
rep("var spread=w.spr*(1+(g.speedN||0)*1.2+(g.mp.on?0:1.4));",
    "var spread=w.spr*(1+(g.speedN||0)*1.2+(g.mp.on?0:1.4))*(1-.4*(g.mp.ads||0))*(g.mp.crouch?.8:1)*(g.mp.prone?.75:1);", label='spread')
rep("var sp=(w.spr*(1+(g.speedN||0)*1.2+(m.on?0:1.4)))*VH*2.3",
    "var sp=(w.spr*(1+(g.speedN||0)*1.2+(m.on?0:1.4))*(1-.4*(m.ads||0))*(m.crouch?.8:1)*(m.prone?.75:1))*VH*2.3", label='crosshair')
rep("  sfxPlay('hit/hit-kinetic-'+(1+Math.floor(Math.random()*2)),.55);\n}",
    "  sfxPlay('hit/hit-kinetic-'+(1+Math.floor(Math.random()*2)),.55);\n  try{ if(window.TPS) TPS.cam.hit(d); }catch(e){}\n}", label='damage shake')

# ---------------------------------------------------------------- inject the two scripts after the last </script>
tps_block = "\n<script>\n/* ===== TPS SYSTEM ===== */\n" + open(sysjs, encoding='utf-8').read() + "\n</script>\n<script>\n/* ===== TPS GLUE ===== */\n" + open(gluejs, encoding='utf-8').read() + "\n</script>\n"
assert s.count('</body>') == 1, 'expected a single </body>'
s = s.replace('</body>', tps_block + '</body>')
n_patches += 1

open(dst, 'w', encoding='utf-8').write(s)
print('OK  %d patches applied  ->  %s (%d bytes)' % (n_patches, dst, len(s.encode('utf-8'))))
