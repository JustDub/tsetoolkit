/**
 * Formetco TSE — Portable Local Storage Folder Track Manager
 *
 * Every audio file added to Audio Test Suite is copied into the portable app's own
 * module storage directory: `<dataDir>\module_storage\audio-test-suite\tracks\`.
 * Deleting or moving the original file on your PC will never break playback, and
 * copying the portable toolkit folder to another PC keeps all saved tracks intact.
 */
window.AudioTrackStore = (function () {
  "use strict";

  const AUDIO_EXTS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wma", ".webm"]);
  const META_KEY = "stored_tracks_meta";

  // Secondary IndexedDB cache (speeds up repeat playback & supports >25 MB lossless WAV/FLAC files)
  const DB_NAME = "FormetcoAudioLocalCacheDB";
  const DB_VERSION = 1;
  const STORE_BLOBS = "blobs";

  let dbPromise = null;
  let cachedTracksDir = "";

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: "fileName" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
    return dbPromise;
  }

  async function idbGet(fileName) {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_BLOBS, "readonly");
        const req = tx.objectStore(STORE_BLOBS).get(fileName);
        req.onsuccess = () => resolve(req.result?.blob || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function idbPut(fileName, blob) {
    try {
      const db = await openDb();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_BLOBS, "readwrite");
        tx.objectStore(STORE_BLOBS).put({ fileName, blob, savedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {}
  }

  async function idbDelete(fileName) {
    try {
      const db = await openDb();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_BLOBS, "readwrite");
        tx.objectStore(STORE_BLOBS).delete(fileName);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {}
  }

  async function idbClear() {
    try {
      const db = await openDb();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_BLOBS, "readwrite");
        tx.objectStore(STORE_BLOBS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {}
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${n} B`;
  }

  function cleanTrackTitle(fileName) {
    return String(fileName || "Untitled Track")
      .replace(/\.[^/.]+$/, "")
      .replace(/[_]+/g, " ")
      .trim();
  }

  function extWithDot(fileName) {
    const m = String(fileName || "").match(/(\.[a-z0-9]+)$/i);
    return m ? m[1].toLowerCase() : "";
  }

  function extLabel(fileName) {
    const ext = extWithDot(fileName);
    return ext ? ext.slice(1).toUpperCase() : "AUDIO";
  }

  function mimeFromExt(fileName) {
    const ext = extWithDot(fileName);
    const map = {
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".flac": "audio/flac",
      ".m4a": "audio/mp4",
      ".aac": "audio/aac",
      ".ogg": "audio/ogg",
      ".opus": "audio/opus",
      ".webm": "audio/webm",
      ".wma": "audio/x-ms-wma",
    };
    return map[ext] || "audio/mpeg";
  }

  function sanitizeFileName(name) {
    const raw = String(name || "audio.mp3").trim();
    const cleaned = raw.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").trim();
    return cleaned || `track_${Date.now()}.mp3`;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(""));
  }

  function base64ToBlob(b64, mimeType) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || "audio/mpeg" });
  }

  function probeAudioDuration(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("audio");
      a.preload = "metadata";
      const finish = (dur) => {
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
      };
      a.onloadedmetadata = () => finish(a.duration);
      a.onerror = () => finish(0);
      a.src = url;
    });
  }

  function joinWinPath(dir, name) {
    const cleanDir = String(dir || "").replace(/[\\/]+$/, "");
    return `${cleanDir}\\${name}`;
  }

  function psQuote(pathStr) {
    return `'${String(pathStr || "").replace(/'/g, "''")}'`;
  }

  /** Resolve & ensure the module's portable audio storage folder exists on disk. */
  async function getStorageFolder() {
    if (cachedTracksDir) return cachedTracksDir;
    const info = await toolkit.app.getInfo();
    const baseDataDir = info?.dataDir || "";
    if (!baseDataDir) {
      throw new Error("Could not resolve portable toolkit data directory.");
    }
    const dir = joinWinPath(joinWinPath(joinWinPath(baseDataDir, "module_storage"), "audio-test-suite"), "tracks");
    const chk = await toolkit.files.exists(dir).catch(() => ({ exists: false }));
    if (!chk.exists) {
      await toolkit.shell.runPowerShell(`New-Item -ItemType Directory -Path ${psQuote(dir)} -Force | Out-Null`, {
        timeoutSec: 8,
      });
    }
    cachedTracksDir = dir;
    return dir;
  }

  async function loadMetaMap() {
    try {
      const m = await toolkit.storage.get(META_KEY, {});
      return m && typeof m === "object" ? m : {};
    } catch {
      return {};
    }
  }

  async function saveMetaMap(map) {
    try {
      await toolkit.storage.set(META_KEY, map || {});
    } catch {}
  }

  /**
   * Scan the portable storage folder `<dataDir>\module_storage\audio-test-suite\tracks\`
   * and return all stored audio tracks (including any files placed directly in that folder).
   */
  async function listStoredTracks() {
    const dir = await getStorageFolder();
    const metaMap = await loadMetaMap();
    let entries = [];
    try {
      const res = await toolkit.files.listDir(dir);
      entries = Array.isArray(res.entries) ? res.entries : [];
    } catch {
      entries = [];
    }

    const audioFiles = entries.filter((e) => !e.isDir && AUDIO_EXTS.has(extWithDot(e.name)));

    return audioFiles
      .map((e) => {
        const meta = metaMap[e.name] || {};
        return {
          id: e.name,
          fileName: e.name,
          storedPath: e.path || joinWinPath(dir, e.name),
          title: meta.title || cleanTrackTitle(e.name),
          format: extLabel(e.name),
          sizeBytes: Number(e.size) || Number(meta.sizeBytes) || 0,
          sizeLabel: formatBytes(e.size || meta.sizeBytes || 0),
          durationSec: Number(meta.durationSec) || 0,
          addedAt: meta.addedAt || e.modifiedAt || "",
          blob: null,
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Choose a non-colliding filename inside the storage folder. */
  async function pickUniqueFileName(dir, desiredName) {
    const clean = sanitizeFileName(desiredName);
    const ext = extWithDot(clean) || ".mp3";
    const stem = clean.slice(0, clean.length - ext.length) || "track";

    let candidate = `${stem}${ext}`;
    for (let n = 2; n < 500; n++) {
      const fullPath = joinWinPath(dir, candidate);
      const ex = await toolkit.files.exists(fullPath).catch(() => ({ exists: false }));
      if (!ex.exists) return candidate;
      candidate = `${stem} (${n})${ext}`;
    }
    return `${stem}_${Date.now()}${ext}`;
  }

  /**
   * Copy one or more user-selected File objects directly into the tool's portable storage folder
   * so deleting or moving the original files never affects playback.
   */
  async function importFilesToStorage(fileList, onStatus = null) {
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!files.length) return [];

    const dir = await getStorageFolder();
    const metaMap = await loadMetaMap();
    const imported = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const prefix = files.length > 1 ? `[${i + 1}/${files.length}] ` : "";
      const title = cleanTrackTitle(file.name);
      if (onStatus) onStatus(`${prefix}Copying '${title}' into tool storage...`);

      const storedFileName = await pickUniqueFileName(dir, file.name);
      const destPath = joinWinPath(dir, storedFileName);

      const buf = await file.arrayBuffer();
      const b64 = arrayBufferToBase64(buf);
      await toolkit.files.writeBase64(destPath, b64);

      const durationSec = await probeAudioDuration(file);
      await idbPut(storedFileName, file);

      metaMap[storedFileName] = {
        title,
        sizeBytes: file.size,
        durationSec: Math.round(durationSec),
        addedAt: new Date().toISOString(),
      };

      imported.push({
        id: storedFileName,
        fileName: storedFileName,
        storedPath: destPath,
        title,
        format: extLabel(storedFileName),
        sizeBytes: file.size,
        sizeLabel: formatBytes(file.size),
        durationSec: Math.round(durationSec),
        addedAt: metaMap[storedFileName].addedAt,
        blob: file,
      });
    }

    await saveMetaMap(metaMap);
    return imported;
  }

  /** Save a track's discovered duration back to metadata storage. */
  async function updateTrackDuration(fileName, durationSec) {
    if (!fileName || !Number.isFinite(durationSec) || durationSec <= 0) return;
    const metaMap = await loadMetaMap();
    metaMap[fileName] = {
      ...(metaMap[fileName] || {}),
      durationSec: Math.round(durationSec),
    };
    await saveMetaMap(metaMap);
  }

  /** Permanently delete a stored track copy from the tool's storage folder. */
  async function deleteStoredTrack(track) {
    if (!track) return;
    const dir = await getStorageFolder();
    const targetPath = track.storedPath || joinWinPath(dir, track.fileName);

    await toolkit.shell.runPowerShell(
      `if (Test-Path -LiteralPath ${psQuote(targetPath)}) { Remove-Item -LiteralPath ${psQuote(targetPath)} -Force }`,
      { timeoutSec: 10 }
    );
    await idbDelete(track.fileName);

    const metaMap = await loadMetaMap();
    delete metaMap[track.fileName];
    await saveMetaMap(metaMap);
  }

  /** Permanently delete all audio files inside the tool's storage folder. */
  async function clearAllStoredTracks() {
    const tracks = await listStoredTracks();
    for (const t of tracks) {
      await toolkit.shell.runPowerShell(
        `if (Test-Path -LiteralPath ${psQuote(t.storedPath)}) { Remove-Item -LiteralPath ${psQuote(t.storedPath)} -Force }`,
        { timeoutSec: 10 }
      );
    }
    await idbClear();
    await saveMetaMap({});
  }

  /** Open the portable audio storage folder in Windows Explorer. */
  async function openStorageFolder() {
    const dir = await getStorageFolder();
    await toolkit.shell.openInExplorer(dir);
  }

  /**
   * Resolve a playable Blob ObjectURL for a stored track.
   * Reads directly from the tool's storage folder (using IndexedDB cache when present for instant startup).
   */
  async function resolveTrackBlobUrl(track) {
    if (track.blob instanceof Blob) {
      return URL.createObjectURL(track.blob);
    }

    // Check fast local IndexedDB cache first (also handles files >25 MB on same PC)
    const cachedBlob = await idbGet(track.fileName);
    if (cachedBlob instanceof Blob) {
      track.blob = cachedBlob;
      return URL.createObjectURL(cachedBlob);
    }

    // Read physical copy directly from `<dataDir>\module_storage\audio-test-suite\tracks\`
    const dir = await getStorageFolder();
    const filePath = track.storedPath || joinWinPath(dir, track.fileName);
    const data = await toolkit.files.readBase64(filePath);
    const blob = base64ToBlob(data.base64, mimeFromExt(track.fileName));
    track.blob = blob;
    await idbPut(track.fileName, blob);
    return URL.createObjectURL(blob);
  }

  return {
    getStorageFolder,
    listStoredTracks,
    importFilesToStorage,
    updateTrackDuration,
    deleteStoredTrack,
    clearAllStoredTracks,
    openStorageFolder,
    resolveTrackBlobUrl,
    formatBytes,
  };
})();
