# Wave for Windows (about 7 MB)

Tauri app: Rust backend + the Wave interface and audio engine. Uses the WebView2 that ships with Windows 10/11.
Floating glass mini player, Now Playing that grows out of it, Up next, synced lyrics, equalizer, effects,
albums / artists / playlists / folders, tag editor, 6 languages, light / dark / AMOLED themes.

## Build on GitHub
1. Push this folder to a GitHub repository (keep `.github/` at the top level).
2. Actions tab > "Build Wave (Windows)" > Run workflow.
3. Download `Wave-setup.exe` (installer) or `Wave-portable.exe` from the run's Artifacts, or from Releases.
The workflow fails if any file is larger than 30 MB.

## Local build (Windows, needs Node 20 and Rust)
    npm install
    npm run build

## Font
The interface uses **Creato Display** (SIL Open Font License 1.1, see `src/assets/fonts/OFL.txt`), bundled inside the app.
Creato Display has no Arabic letters, so Arabic text falls back to the system font.
