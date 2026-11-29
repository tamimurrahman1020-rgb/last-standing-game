# Last Standing

Web-playable battle game with an Android WebView wrapper.

## Project Structure

- `app/src/main/assets/` — **main web game source** (HTML/JS/CSS/GLB/assets). This is the playable game.
- `app/src/main/java/` — Android WebView wrapper (`MainActivity`).
- `app/src/main/AndroidManifest.xml` — Android app manifest.
- `tools/serve-web.mjs` — local/cloud static dev server for the web game.
- `.devcontainer/devcontainer.json` — GitHub Codespaces / Dev Container config.
- `.replit` — Replit run config.

## Run Locally / Cloud Workspace

Requirements: Node.js 18+ (or Python static server).

```bash
npm install
npm run dev
# open http://localhost:8080
```

The dev server serves `app/src/main/assets` with correct MIME types for GLB/GLTF/BIN/audio.

## GitHub Codespaces (Recommended)

1. Push this repo to GitHub.
2. In GitHub: **Code → Codespaces → Create codespace**.
3. Codespace will use `.devcontainer/devcontainer.json`.
4. Run `npm run dev` (or it can be started manually). Port 8080 opens game preview.
5. Edit files in `app/src/main/assets/` and refresh preview.

## AI Coding Agent Workflow

- Use GitHub repo + Codespaces/Copilot Agent/PR workflow.
- Give agents access to repo (collaborator or fine-grained token with repo contents write, PRs).
- Agents can edit JS/HTML/CSS/JSON/config and manage GLB/GLTF/assets in `app/src/main/assets/`.
- **Review before apply**: use Pull Requests, branch protection, CODEOWNERS, and required review before merging major changes.
- Keep version history with Git; tag releases; keep backups.

## Security / Safety

- Do **not** make repo publicly editable. Use private repo or restricted collaborators.
- Use authenticated AI agent access (GitHub App/token with least privilege).
- Never commit secrets/credentials. `.gitignore` excludes build artifacts and backups.
- Require PR approval before major gameplay/build/deploy changes.

## Android Build

Android wrapper builds from this same project:

```bash
cd /storage/emulated/0/project
bash gradlew assembleDebug --offline
```

Web assets used by Android are in `app/src/main/assets/`.

## Notes

- `index.html` at repo root redirects to the game asset entry for convenience.
- For live online hosting, deploy `app/src/main/assets` as static files (GitHub Pages/Netlify/Cloudflare Pages) or run `npm run dev` in a cloud workspace.
