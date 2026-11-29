package com.skybytegames.laststanding;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.io.BufferedWriter;
import java.util.Arrays;
import java.util.Comparator;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;
import android.util.Base64;

public class MainActivity extends Activity {
    private WebView web;
    private Handler liveHandler;
    private String liveReloadToken = "";
    private File liveReloadFile;
    private final Runnable livePoll = new Runnable() {
        @Override public void run() {
            try {
                if (liveReloadFile != null && liveReloadFile.exists()) {
                    String tok = readText(liveReloadFile);
                    if (tok == null) tok = String.valueOf(liveReloadFile.lastModified());
                    tok = tok.trim();
                    if (!tok.isEmpty() && !tok.equals(liveReloadToken)) {
                        liveReloadToken = tok;
                        if (web != null) web.post(new Runnable() { @Override public void run() { try { web.reload(); } catch (Throwable ignored) {} } });
                    }
                }
            } catch (Throwable ignored) {}
            if (liveHandler != null) liveHandler.postDelayed(this, 2000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN);

        if (Build.VERSION.SDK_INT >= 28) { try { WindowManager.LayoutParams lp = getWindow().getAttributes(); lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES; getWindow().setAttributes(lp); } catch (Throwable ignored) {} }
        web = new WebView(this);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        web.setBackgroundColor(0xFF000000);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void reload() {
                if (web != null) web.post(new Runnable() { @Override public void run() { try { web.reload(); } catch (Throwable ignored) {} } });
            }
            @JavascriptInterface public String token() { return liveReloadToken; }
        }, "AndroidLive");
        web.addJavascriptInterface(new DevBridge(), "AndroidDev");
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage cm){
                Log.d("HERO3D_JS", cm.message());
                return true;
            }
        });
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);

        File dir = getExternalFilesDir(null);
        File live = dir == null ? null : new File(dir, "index.html");
        liveReloadFile = dir == null ? null : new File(dir, ".live_reload");
        if (liveReloadFile != null && liveReloadFile.exists()) { String t = readText(liveReloadFile); liveReloadToken = t == null ? "" : t.trim(); }
        int vc = 0;
        try { vc = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception e) {}
        File mark = dir == null ? null : new File(dir, ".vc");
        String oldVc = (mark != null && mark.exists()) ? readText(mark) : null;
        if (dir != null && live != null && (!live.exists() || !String.valueOf(vc).equals(oldVc))) {
            copyAssets(dir);
            try { FileOutputStream mo = new FileOutputStream(mark); mo.write(String.valueOf(vc).getBytes("UTF-8")); mo.close(); } catch (Exception e) {}
        }
        final String liveUrl = "http://127.0.0.1:8765/index.html";
        final File liveFile = live;
        web.setWebViewClient(new WebViewClient() {
            private boolean fellBack = false;
            @Override public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (!fellBack && failingUrl != null && failingUrl.startsWith("http://127.0.0.1:8765")) {
                    fellBack = true;
                    if (liveFile != null && liveFile.exists()) view.loadUrl("file://" + liveFile.getAbsolutePath());
                    else view.loadUrl("file:///android_asset/index.html");
                }
            }
            @Override public void onReceivedError(WebView view, android.webkit.WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request != null && request.isForMainFrame()) onReceivedError(view, -1, String.valueOf(error), request.getUrl() != null ? request.getUrl().toString() : null);
            }
        });
        web.loadUrl(liveUrl);
        setContentView(web);
        hideSystemUI();
        liveHandler = new Handler(Looper.getMainLooper());
        liveHandler.postDelayed(livePoll, 2000);
    }

    /* Permanently hide both the status bar and the gesture navigation bar.
       Sticky behaviour brings them back only briefly on an edge swipe. */
    private void hideSystemUI() {
        try {
            Window window = getWindow();
            if (window == null || window.getDecorView() == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.setDecorFitsSystemWindows(false);
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                View decor = window.getDecorView();
                decor.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemUI();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUI();
    }

    private String readText(File f) {
        FileInputStream in = null;
        try {
            in = new FileInputStream(f);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toString("UTF-8");
        } catch (Exception e) {
            Log.e("LIVEREAD", "read failed: " + e);
            return null;
        } finally {
            if (in != null) { try { in.close(); } catch (Exception e) {} }
        }
    }

    private void copyAssets(File dir) {
        copyAssetsDir(dir, "");
        Log.d("LIVECOPY", "assets copied to " + dir.getAbsolutePath());
    }

    /* Recursive: guns/, sfx/ and every other asset subfolder must be copied too.
       The old version skipped directories, so the live file:// page could never
       load guns/*.glb or sfx/* from the external files dir. */
    private void copyAssetsDir(File dir, String prefix) {
        try {
            String[] files = getAssets().list(prefix);
            if (files == null) return;
            for (String name : files) {
                String rel = prefix.length() == 0 ? name : prefix + "/" + name;
                try {
                    String[] sub = getAssets().list(rel);
                    if (sub != null && sub.length > 0) {
                        File d = new File(dir, rel);
                        if (!d.exists()) d.mkdirs();
                        copyAssetsDir(dir, rel);
                        continue;
                    }
                    File dest = new File(dir, rel);
                    File parent = dest.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    InputStream in = null;
                    FileOutputStream out = null;
                    try {
                        in = getAssets().open(rel);
                        out = new FileOutputStream(dest);
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    } finally {
                        if (in != null) in.close();
                        if (out != null) out.close();
                    }
                } catch (Exception e) {
                    Log.w("LIVECOPY", "skip " + rel + ": " + e);
                }
            }
        } catch (Exception e) {
            Log.e("LIVECOPY", "copy failed at " + prefix + ": " + e);
        }
    }

    private class DevBridge {
        private File baseDir(String base) {
            String b = base == null ? "" : base.trim().toLowerCase(Locale.US);
            if (b.isEmpty() || "project".equals(b) || "root".equals(b) || "game".equals(b)) return new File("/storage/emulated/0/project");
            if ("live".equals(b) || "www".equals(b)) return new File("/storage/emulated/0/laststanding_live/www");
            if ("appfiles".equals(b) || "app".equals(b) || "external".equals(b)) return getExternalFilesDir(null);
            return null;
        }
        private JSONObject err(String msg) {
            try { JSONObject o = new JSONObject(); o.put("ok", false); o.put("error", msg); return o; } catch (Exception e) { return new JSONObject(); }
        }
        private File resolve(String base, String rel) throws Exception {
            File b = baseDir(base);
            if (b == null) throw new Exception("Unknown base");
            if (!b.exists()) throw new Exception("Base not available: " + base);
            String r = rel == null ? "" : rel.trim();
            if (r.startsWith("/")) r = r.substring(1);
            if (r.contains("\\")) r = r.replace('\\', '/');
            File target = r.isEmpty() ? b : new File(b, r);
            String bc = b.getCanonicalPath();
            String tc = target.getCanonicalPath();
            if (!tc.equals(bc) && !tc.startsWith(bc + File.separator)) throw new Exception("Access denied");
            return target;
        }
        private boolean isTextFile(File f) {
            try {
                FileInputStream in = new FileInputStream(f);
                byte[] buf = new byte[4096];
                int n = in.read(buf);
                in.close();
                if (n <= 0) return true;
                for (int i = 0; i < n; i++) { if (buf[i] == 0) return false; }
                return true;
            } catch (Exception e) { return false; }
        }
        private void backup(File base, File f, String rel) {
            try {
                if (f == null || !f.exists() || !f.isFile()) return;
                File bd = new File(base, ".dev_backups");
                if (!bd.exists()) bd.mkdirs();
                String safe = rel.replaceAll("[^a-zA-Z0-9._/-]", "_").replace('/', '_');
                if (safe.length() > 120) safe = safe.substring(safe.length() - 120);
                String ts = new SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US).format(new Date());
                File out = new File(bd, ts + "__" + safe);
                FileInputStream in = null; FileOutputStream os = null;
                try {
                    in = new FileInputStream(f); os = new FileOutputStream(out);
                    byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                } finally { if (in != null) try { in.close(); } catch (Exception e) {} if (os != null) try { os.close(); } catch (Exception e) {} }
            } catch (Exception ignored) {}
        }
        @JavascriptInterface public String bases() {
            try {
                JSONArray arr = new JSONArray();
                String[][] cands = {
                    {"project","Game Root Folder","/storage/emulated/0/project"},
                    {"live","Live Runtime Folder","/storage/emulated/0/laststanding_live/www"},
                    {"appfiles","App Files Folder", getExternalFilesDir(null)==null?"":getExternalFilesDir(null).getAbsolutePath()}
                };
                for (String[] c : cands) {
                    File b = baseDir(c[0]);
                    if (b != null && b.exists() && b.isDirectory()) {
                        JSONObject o = new JSONObject();
                        o.put("id", c[0]); o.put("label", c[1]); o.put("path", b.getAbsolutePath());
                        o.put("root", true);
                        arr.put(o);
                    }
                }
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("bases", arr); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String list(String base, String rel) {
            try {
                File f = resolve(base, rel);
                if (!f.exists()) return err("Not found").toString();
                if (!f.isDirectory()) return err("Not a directory").toString();
                File[] kids = f.listFiles();
                if (kids == null) kids = new File[0];
                Arrays.sort(kids, new Comparator<File>() {
                    public int compare(File a, File b) {
                        if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                        return a.getName().toLowerCase(Locale.US).compareTo(b.getName().toLowerCase(Locale.US));
                    }
                });
                JSONArray arr = new JSONArray();
                String bc = baseDir(base).getCanonicalPath();
                for (File k : kids) {
                    String name = k.getName();
                    if (name.equals(".dev_backups")) continue;
                    JSONObject o = new JSONObject();
                    o.put("name", name);
                    o.put("dir", k.isDirectory());
                    o.put("size", k.isFile() ? k.length() : 0);
                    o.put("mtime", k.lastModified());
                    String kc = k.getCanonicalPath();
                    String rp = kc.equals(bc) ? "" : kc.substring(bc.length() + 1);
                    o.put("path", rp.replace(File.separatorChar, '/'));
                    arr.put(o);
                }
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel == null ? "" : rel); r.put("items", arr); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String search(String base, String query, int max) {
            try {
                File b = baseDir(base); if (b == null) return err("Unknown base").toString();
                if (!b.exists()) return err("Base not available").toString();
                String q = query == null ? "" : query.trim().toLowerCase(Locale.US);
                if (q.isEmpty()) return err("Empty query").toString();
                int lim = max > 0 ? Math.min(max, 1000) : 500;
                JSONArray arr = new JSONArray();
                String bc = b.getCanonicalPath();
                searchRec(b, bc, q, arr, lim);
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("items", arr); r.put("limited", arr.length() >= lim); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        private void searchRec(File f, String bc, String q, JSONArray arr, int lim) {
            if (arr.length() >= lim) return;
            File[] kids = f.listFiles();
            if (kids == null) return;
            Arrays.sort(kids, new Comparator<File>(){ public int compare(File a,File b){
                if(a.isDirectory()!=b.isDirectory()) return a.isDirectory()?-1:1;
                return a.getName().toLowerCase(Locale.US).compareTo(b.getName().toLowerCase(Locale.US));
            }});
            for (File k : kids) {
                if (arr.length() >= lim) return;
                String name = k.getName();
                if (".dev_backups".equals(name)) continue;
                try {
                    String kc = k.getCanonicalPath();
                    if (!kc.equals(bc) && !kc.startsWith(bc + File.separator)) continue;
                    String rp = kc.equals(bc) ? "" : kc.substring(bc.length() + 1).replace(File.separatorChar, '/');
                    String hay = (name + " " + rp).toLowerCase(Locale.US);
                    if (hay.contains(q)) {
                        JSONObject o = new JSONObject();
                        o.put("name", name); o.put("dir", k.isDirectory()); o.put("path", rp);
                        o.put("size", k.isFile()?k.length():0); o.put("mtime", k.lastModified());
                        arr.put(o);
                    }
                    if (k.isDirectory()) searchRec(k, bc, q, arr, lim);
                } catch (Exception ignored) {}
            }
        }
        @JavascriptInterface public String scan(String base, String rel, int max) {
            try {
                File b = baseDir(base); if (b == null) return err("Unknown base").toString();
                File root = resolve(base, rel);
                if (!root.exists()) return err("Not found").toString();
                int lim = max > 0 ? Math.min(max, 5000) : 3000;
                JSONArray arr = new JSONArray();
                String bc = b.getCanonicalPath();
                scanRec(root, bc, arr, lim);
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("items", arr); r.put("limited", arr.length() >= lim); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        private void scanRec(File f, String bc, JSONArray arr, int lim) {
            if (arr.length() >= lim) return;
            File[] kids = f.listFiles();
            if (kids == null) return;
            Arrays.sort(kids, new Comparator<File>(){ public int compare(File a,File b){
                if(a.isDirectory()!=b.isDirectory()) return a.isDirectory()?-1:1;
                return a.getName().toLowerCase(Locale.US).compareTo(b.getName().toLowerCase(Locale.US));
            }});
            for (File k : kids) {
                if (arr.length() >= lim) return;
                String name = k.getName();
                if (".dev_backups".equals(name)) continue;
                try {
                    String kc = k.getCanonicalPath();
                    if (!kc.equals(bc) && !kc.startsWith(bc + File.separator)) continue;
                    String rp = kc.substring(bc.length() + 1).replace(File.separatorChar, '/');
                    JSONObject o = new JSONObject();
                    o.put("name", name); o.put("dir", k.isDirectory()); o.put("path", rp);
                    o.put("size", k.isFile()?k.length():0); o.put("mtime", k.lastModified());
                    arr.put(o);
                    if (k.isDirectory()) scanRec(k, bc, arr, lim);
                } catch (Exception ignored) {}
            }
        }
        private String mimeFor(String name) {
            String n = name.toLowerCase(Locale.US);
            if (n.endsWith(".png")) return "image/png";
            if (n.endsWith(".jpg")||n.endsWith(".jpeg")) return "image/jpeg";
            if (n.endsWith(".webp")) return "image/webp";
            if (n.endsWith(".gif")) return "image/gif";
            if (n.endsWith(".svg")) return "image/svg+xml";
            if (n.endsWith(".mp3")) return "audio/mpeg";
            if (n.endsWith(".wav")) return "audio/wav";
            if (n.endsWith(".ogg")) return "audio/ogg";
            if (n.endsWith(".m4a")) return "audio/mp4";
            if (n.endsWith(".mp4")) return "video/mp4";
            if (n.endsWith(".glb")) return "model/gltf-binary";
            if (n.endsWith(".gltf")) return "model/gltf+json";
            if (n.endsWith(".bin")) return "application/octet-stream";
            if (n.endsWith(".json")) return "application/json";
            if (n.endsWith(".js")||n.endsWith(".mjs")||n.endsWith(".cjs")) return "text/javascript";
            if (n.endsWith(".css")) return "text/css";
            if (n.endsWith(".html")||n.endsWith(".htm")) return "text/html";
            return "application/octet-stream";
        }
        @JavascriptInterface public String readBinary(String base, String rel) {
            try {
                File f = resolve(base, rel);
                if (!f.exists() || !f.isFile()) return err("File not found").toString();
                if (f.length() > 15 * 1024 * 1024) return err("File too large for preview (>15MB)").toString();
                FileInputStream in = null;
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                try { in = new FileInputStream(f); byte[] buf = new byte[8192]; int n; while ((n=in.read(buf))>0) bos.write(buf,0,n); }
                finally { if (in!=null) try{in.close();}catch(Exception e){} }
                byte[] data = bos.toByteArray();
                String b64 = Base64.encodeToString(data, Base64.NO_WRAP);
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel); r.put("name", f.getName());
                r.put("size", f.length()); r.put("mtime", f.lastModified()); r.put("mime", mimeFor(f.getName())); r.put("base64", b64);
                return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String read(String base, String rel) {
            try {
                File f = resolve(base, rel);
                if (!f.exists() || !f.isFile()) return err("File not found").toString();
                if (f.length() > 5 * 1024 * 1024) return err("File too large to edit (>5MB)").toString();
                if (!isTextFile(f)) return err("Binary file cannot be edited in text editor").toString();
                String text = readText(f);
                if (text == null) return err("Could not read file").toString();
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel); r.put("content", text); r.put("mtime", f.lastModified()); r.put("size", f.length()); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String write(String base, String rel, String content) {
            try {
                File b = baseDir(base); if (b == null) return err("Unknown base").toString();
                File f = resolve(base, rel);
                if (f.isDirectory()) return err("Path is a directory").toString();
                File parent = f.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                backup(b, f, rel == null ? "" : rel);
                BufferedWriter bw = null;
                try {
                    bw = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(f, false), "UTF-8"));
                    bw.write(content == null ? "" : content);
                } finally { if (bw != null) try { bw.close(); } catch (Exception e) {} }
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel); r.put("mtime", f.lastModified()); r.put("size", f.length()); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String mkdir(String base, String rel) {
            try {
                File f = resolve(base, rel);
                if (f.exists()) return err("Already exists").toString();
                if (!f.mkdirs()) return err("Could not create folder").toString();
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String create(String base, String rel, String content) {
            try {
                File f = resolve(base, rel);
                if (f.exists()) return err("Already exists").toString();
                File parent = f.getParentFile(); if (parent != null && !parent.exists()) parent.mkdirs();
                BufferedWriter bw = null;
                try { bw = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(f, false), "UTF-8")); bw.write(content == null ? "" : content); }
                finally { if (bw != null) try { bw.close(); } catch (Exception e) {} }
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel); r.put("mtime", f.lastModified()); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        @JavascriptInterface public String remove(String base, String rel) {
            try {
                File b = baseDir(base); if (b == null) return err("Unknown base").toString();
                File f = resolve(base, rel);
                String bc = b.getCanonicalPath(); String fc = f.getCanonicalPath();
                if (fc.equals(bc)) return err("Cannot delete base directory").toString();
                if (!f.exists()) return err("Not found").toString();
                backup(b, f, rel == null ? "" : rel);
                boolean ok = deleteRec(f);
                if (!ok) return err("Delete failed").toString();
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rel); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
        private boolean deleteRec(File f) {
            if (f.isDirectory()) {
                File[] kids = f.listFiles();
                if (kids != null) for (File k : kids) { if (!deleteRec(k)) return false; }
            }
            return f.delete();
        }
        @JavascriptInterface public String rename(String base, String rel, String newName) {
            try {
                File b = baseDir(base); if (b == null) return err("Unknown base").toString();
                File f = resolve(base, rel);
                if (!f.exists()) return err("Not found").toString();
                String bc = b.getCanonicalPath(); String fc = f.getCanonicalPath();
                if (fc.equals(bc)) return err("Cannot rename base").toString();
                if (newName == null || newName.trim().isEmpty() || newName.contains("/") || newName.contains("\\") || newName.contains(".."))
                    return err("Invalid name").toString();
                File dest = new File(f.getParentFile(), newName.trim());
                String dc = dest.getCanonicalPath();
                if (!dc.equals(bc) && !dc.startsWith(bc + File.separator)) return err("Access denied").toString();
                if (dest.exists()) return err("Target exists").toString();
                backup(b, f, rel == null ? "" : rel);
                if (!f.renameTo(dest)) return err("Rename failed").toString();
                String rp = dc.substring(bc.length() + 1).replace(File.separatorChar, '/');
                JSONObject r = new JSONObject(); r.put("ok", true); r.put("path", rp); return r.toString();
            } catch (Exception e) { return err(String.valueOf(e)).toString(); }
        }
    }

    @Override
    public void onBackPressed() {
        // Stay in the game; user can leave through the system recents button.
    }
}
