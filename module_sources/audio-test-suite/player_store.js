/**
 * Formetco TSE — Audio Test Suite Track Storage
 * Combines:
 *  1) Shared Toolkit Library tracks bundled in `tracks/catalog.json` (synced via GitHub)
 *  2) User-uploaded local audio files persisted in IndexedDB (supports large MP3/WAV/FLAC/M4A/OGG)
 */
window.AudioTrackStore = (function () {
  "use strict";

  const DB_NAME = "FormetcoAudioTestSuiteDB";
  const DB_VERSION = 1;
  const STORE_NAME = "uploaded_tracks";

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
    return dbPromise;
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

  function extFromName(fileName) {
    const m = String(fileName || "").match(/\.([a-z0-9]+)$/i);
    return m ? m[1].toUpperCase() : "AUDIO";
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

  /** Load tracks bundled in `tracks/catalog.json` inside the module. */
  async function loadSharedLibrary() {
    try {
      const resp = await fetch(`tracks/catalog.json?v=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) return [];
      const data = await resp.json();
      const list = Array.isArray(data.tracks) ? data.tracks : [];
      return list.map((t, idx) => ({
        id: `lib_${t.id || idx}`,
        source: "library",
        title: t.title || cleanTrackTitle(t.file),
        artist: t.artist || "Formetco Shared Library",
        fileName: t.file || "",
        fileUrl: `tracks/${encodeURIComponent(t.file || "")}`,
        format: (t.format || extFromName(t.file)).toUpperCase(),
        sizeBytes: Number(t.sizeBytes) || 0,
        sizeLabel: t.sizeBytes ? formatBytes(t.sizeBytes) : "",
        durationSec: Number(t.durationSec) || 0,
        notes: t.notes || "",
      }));
    } catch {
      return [];
    }
  }

  /** Load all user-uploaded tracks persisted in IndexedDB. */
  async function loadUploadedTracks() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
        resolve(
          rows.map((r) => ({
            id: r.id,
            source: "uploaded",
            title: r.title,
            artist: "Uploaded Audio",
            fileName: r.fileName,
            format: r.format,
            sizeBytes: r.sizeBytes,
            sizeLabel: formatBytes(r.sizeBytes),
            durationSec: r.durationSec || 0,
            blob: r.blob,
            addedAt: r.addedAt,
          }))
        );
      };
      req.onerror = () => reject(req.error);
    });
  }

  /** Save one or more user-selected File objects to IndexedDB. */
  async function saveUploadedFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!files.length) return [];
    const db = await openDb();
    const added = [];

    for (const file of files) {
      const durationSec = await probeAudioDuration(file);
      const record = {
        id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: cleanTrackTitle(file.name),
        fileName: file.name,
        mimeType: file.type || "audio/mpeg",
        format: extFromName(file.name),
        sizeBytes: file.size,
        durationSec,
        blob: file,
        addedAt: Date.now(),
      };
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      added.push({
        id: record.id,
        source: "uploaded",
        title: record.title,
        artist: "Uploaded Audio",
        fileName: record.fileName,
        format: record.format,
        sizeBytes: record.sizeBytes,
        sizeLabel: formatBytes(record.sizeBytes),
        durationSec: record.durationSec,
        blob: record.blob,
        addedAt: record.addedAt,
      });
    }
    return added;
  }

  async function deleteUploadedTrack(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function clearUploadedTracks() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Resolve a playable Blob ObjectURL for either a bundled shared track or an uploaded track.
   * Converting bundled static tracks to Blob URLs guarantees instant seeking & looping in WebView2.
   */
  async function resolveTrackBlobUrl(track) {
    if (track.blob instanceof Blob) {
      return URL.createObjectURL(track.blob);
    }
    if (track.fileUrl) {
      const resp = await fetch(track.fileUrl);
      if (!resp.ok) throw new Error(`Could not load track file '${track.fileName}' (HTTP ${resp.status}).`);
      const blob = await resp.blob();
      track.blob = blob;
      return URL.createObjectURL(blob);
    }
    throw new Error("Track has no playable audio source.");
  }

  return {
    loadSharedLibrary,
    loadUploadedTracks,
    saveUploadedFiles,
    deleteUploadedTrack,
    clearUploadedTracks,
    resolveTrackBlobUrl,
    formatBytes,
  };
})();
