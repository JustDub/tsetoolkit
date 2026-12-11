/**
 * Formetco TSE — Audio Test Suite Track Storage & GitHub Team Sync Engine
 *
 * - Shared Team Library: synced live from GitHub (`audio_library/catalog.json` + tracks)
 *   with automatic offline IndexedDB caching so tracks play without internet in venues.
 * - Upload to GitHub: team members with an authorized Upload Key can upload MP3/WAV/FLAC/M4A/OGG
 *   files directly to GitHub so every other teammate receives them on Sync.
 * - Local Uploads: any user can also load audio files locally on their PC without a key.
 */
window.AudioTrackStore = (function () {
  "use strict";

  // Linked Formetco repository coordinates (kept internal — never displayed in UI)
  const GH_OWNER = "JustDub";
  const GH_REPO = "tsetoolkit";
  const GH_BRANCH = "main";
  const CATALOG_PATH = "audio_library/catalog.json";
  const TRACKS_DIR = "audio_library/tracks";
  const MAX_GITHUB_FILE_BYTES = 25 * 1024 * 1024; // 25 MB limit per shared track

  const DB_NAME = "FormetcoAudioTestSuiteDB";
  const DB_VERSION = 2;
  const STORE_UPLOADED = "uploaded_tracks";
  const STORE_SHARED_CACHE = "shared_audio_cache";
  const STORE_META = "meta_cache";

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_UPLOADED)) {
          db.createObjectStore(STORE_UPLOADED, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_SHARED_CACHE)) {
          db.createObjectStore(STORE_SHARED_CACHE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "key" });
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

  function safeRepoFileName(origName) {
    const extMatch = String(origName || "").match(/\.([a-z0-9]{2,6})$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : "mp3";
    const stem = String(origName || "track")
      .replace(/\.[^/.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "track";
    const stamp = Date.now().toString(36);
    return `${stamp}-${stem}.${ext}`;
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

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(""));
  }

  function utf8ToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    return arrayBufferToBase64(bytes.buffer);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // --- IndexedDB Helpers ---

  async function idbGet(storeName, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(storeName, record) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbGetAll(storeName) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  // --- GitHub API Helpers ---

  function ghHeaders(token, accept = "application/vnd.github+json") {
    const h = {
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (token) h.Authorization = `Bearer ${token.trim()}`;
    return h;
  }

  function rawUrlFor(repoPath) {
    const encoded = repoPath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    return `https://raw.githubusercontent.com/${GH_OWNER}/${GH_REPO}/${GH_BRANCH}/${encoded}`;
  }

  function apiUrlFor(repoPath) {
    const encoded = repoPath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    return `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${encoded}`;
  }

  async function fetchCatalogFromGitHub(token) {
    // 1. Prefer GitHub Contents API (zero CDN lag — reflects uploads immediately!)
    try {
      const resp = await fetch(`${apiUrlFor(CATALOG_PATH)}?ref=${GH_BRANCH}&t=${Date.now()}`, {
        headers: ghHeaders(token),
        cache: "no-store",
      });
      if (resp.ok) {
        const json = await resp.json();
        const decoded = JSON.parse(base64ToUtf8(json.content || ""));
        return { catalog: decoded, sha: json.sha || null, source: "api" };
      }
      if (resp.status === 404) {
        return { catalog: { version: 1, tracks: [] }, sha: null, source: "api" };
      }
    } catch {
      // Fall through to raw CDN fallback
    }

    // 2. Fallback to raw GitHub CDN (works without auth even if API rate-limited)
    const rawResp = await fetch(`${rawUrlFor(CATALOG_PATH)}?t=${Date.now()}`, { cache: "no-store" });
    if (!rawResp.ok) {
      throw new Error(`Unable to reach GitHub sync service (HTTP ${rawResp.status}).`);
    }
    const catalog = await rawResp.json();
    return { catalog, sha: null, source: "raw" };
  }

  function normalizeSharedTrack(t, cachedIds) {
    const repoPath = t.repoPath || `${TRACKS_DIR}/${t.fileName || ""}`;
    return {
      id: t.id,
      source: "shared",
      title: t.title || cleanTrackTitle(t.fileName),
      artist: t.uploadedBy ? `Shared by ${t.uploadedBy}` : "Team Shared Library",
      fileName: t.fileName || "",
      repoPath,
      rawUrl: rawUrlFor(repoPath),
      format: (t.format || extFromName(t.fileName)).toUpperCase(),
      sizeBytes: Number(t.sizeBytes) || 0,
      sizeLabel: t.sizeBytes ? formatBytes(t.sizeBytes) : "",
      durationSec: Number(t.durationSec) || 0,
      uploadedAt: t.uploadedAt || "",
      cachedOffline: cachedIds.has(t.id),
    };
  }

  /** Sync shared team library catalog from GitHub (falls back to offline cached catalog if offline). */
  async function syncSharedLibrary(token = "") {
    const cachedBlobs = await idbGetAll(STORE_SHARED_CACHE).catch(() => []);
    const cachedIds = new Set(cachedBlobs.map((b) => b.id));

    try {
      const { catalog } = await fetchCatalogFromGitHub(token);
      const rawTracks = Array.isArray(catalog.tracks) ? catalog.tracks : [];
      await idbPut(STORE_META, {
        key: "shared_catalog",
        tracks: rawTracks,
        syncedAt: new Date().toISOString(),
      }).catch(() => {});

      return {
        tracks: rawTracks.map((t) => normalizeSharedTrack(t, cachedIds)),
        offlineFallback: false,
      };
    } catch (err) {
      const saved = await idbGet(STORE_META, "shared_catalog").catch(() => null);
      const rawTracks = saved && Array.isArray(saved.tracks) ? saved.tracks : [];
      return {
        tracks: rawTracks.map((t) => normalizeSharedTrack(t, cachedIds)),
        offlineFallback: true,
        error: err.message,
      };
    }
  }

  /** Validate a GitHub Fine-Grained Token has push/write access to the linked repository. */
  async function verifyUploadToken(token) {
    const clean = String(token || "").trim();
    if (!clean) return { ok: false, error: "Enter a GitHub Upload Token first." };
    const resp = await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}`, {
      headers: ghHeaders(clean),
      cache: "no-store",
    });
    if (resp.status === 401) {
      return { ok: false, error: "Token was rejected (401 Unauthorized). Check that it hasn't expired." };
    }
    if (!resp.ok) {
      return { ok: false, error: `GitHub verification failed (HTTP ${resp.status}).` };
    }
    const repo = await resp.json();
    const canPush = Boolean(repo.permissions && (repo.permissions.push || repo.permissions.admin));
    if (!canPush) {
      return {
        ok: false,
        error: "Token is valid, but does not have Contents: Read & Write permission for this toolkit.",
      };
    }
    return { ok: true };
  }

  /** Upload an audio File directly to GitHub and update audio_library/catalog.json so all teammates sync it. */
  async function uploadFileToGitHub(file, token, uploadedBy = "", onStatus = null) {
    const cleanToken = String(token || "").trim();
    if (!cleanToken) {
      throw new Error("Configure a GitHub Upload Key first to share tracks with your team.");
    }
    if (!file || file.size <= 0) {
      throw new Error("Selected audio file is empty.");
    }
    if (file.size > MAX_GITHUB_FILE_BYTES) {
      throw new Error(
        `'${file.name}' is ${formatBytes(file.size)} (max ${formatBytes(MAX_GITHUB_FILE_BYTES)} per shared track). Use MP3/M4A or add as Local Only.`
      );
    }

    const durationSec = await probeAudioDuration(file);
    const repoFileName = safeRepoFileName(file.name);
    const repoPath = `${TRACKS_DIR}/${repoFileName}`;
    const trackId = `gh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const title = cleanTrackTitle(file.name);

    if (onStatus) onStatus(`Encoding '${title}'...`);
    const buf = await file.arrayBuffer();
    const b64Audio = arrayBufferToBase64(buf);

    // Step 1: Upload audio binary to audio_library/tracks/<repoFileName>
    if (onStatus) onStatus(`Uploading '${title}' to GitHub...`);
    const putFileResp = await fetch(apiUrlFor(repoPath), {
      method: "PUT",
      headers: {
        ...ghHeaders(cleanToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: `audio-library: upload ${title}`,
        content: b64Audio,
        branch: GH_BRANCH,
      }),
    });

    if (!putFileResp.ok) {
      const errBody = await putFileResp.json().catch(() => ({}));
      const msg = errBody.message || `HTTP ${putFileResp.status}`;
      if (putFileResp.status === 401 || putFileResp.status === 403) {
        throw new Error(`Upload denied (${msg}). Check your GitHub Upload Key has Contents Read & Write permission.`);
      }
      throw new Error(`GitHub upload failed: ${msg}`);
    }

    // Step 2: Update audio_library/catalog.json (with 1 automatic retry on 409 SHA conflict)
    const entry = {
      id: trackId,
      title,
      fileName: repoFileName,
      originalName: file.name,
      repoPath,
      format: extFromName(file.name),
      sizeBytes: file.size,
      durationSec: Math.round(durationSec),
      uploadedBy: String(uploadedBy || "").trim() || "TSE Team",
      uploadedAt: new Date().toISOString(),
    };

    if (onStatus) onStatus(`Updating shared team catalog...`);
    let updated = false;
    let lastErr = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const { catalog, sha } = await fetchCatalogFromGitHub(cleanToken);
      const tracks = Array.isArray(catalog.tracks) ? [...catalog.tracks] : [];
      tracks.push(entry);
      const nextCatalog = {
        version: 1,
        updatedAt: new Date().toISOString(),
        tracks,
      };

      const body = {
        message: `audio-library: add '${title}' to catalog`,
        content: utf8ToBase64(JSON.stringify(nextCatalog, null, 2) + "\n"),
        branch: GH_BRANCH,
      };
      if (sha) body.sha = sha;

      const catResp = await fetch(apiUrlFor(CATALOG_PATH), {
        method: "PUT",
        headers: {
          ...ghHeaders(cleanToken),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (catResp.ok) {
        updated = true;
        break;
      }
      const errJson = await catResp.json().catch(() => ({}));
      lastErr = errJson.message || `HTTP ${catResp.status}`;
      if (catResp.status !== 409) break;
    }

    if (!updated) {
      throw new Error(`Track uploaded, but catalog update failed: ${lastErr}`);
    }

    // Step 3: Cache audio locally in IndexedDB immediately so playback is instant
    await idbPut(STORE_SHARED_CACHE, {
      id: trackId,
      blob: file,
      cachedAt: Date.now(),
    }).catch(() => {});

    return normalizeSharedTrack(entry, new Set([trackId]));
  }

  /** Delete a shared track from GitHub catalog + audio_library/tracks/. */
  async function deleteSharedTrackFromGitHub(track, token) {
    const cleanToken = String(token || "").trim();
    if (!cleanToken) {
      throw new Error("Configure your GitHub Upload Key to delete tracks from the shared team library.");
    }

    // 1. Remove from catalog.json first
    const { catalog, sha } = await fetchCatalogFromGitHub(cleanToken);
    const remaining = (Array.isArray(catalog.tracks) ? catalog.tracks : []).filter((t) => t.id !== track.id);
    const nextCatalog = {
      version: 1,
      updatedAt: new Date().toISOString(),
      tracks: remaining,
    };
    const catBody = {
      message: `audio-library: remove '${track.title}' from catalog`,
      content: utf8ToBase64(JSON.stringify(nextCatalog, null, 2) + "\n"),
      branch: GH_BRANCH,
    };
    if (sha) catBody.sha = sha;

    const catResp = await fetch(apiUrlFor(CATALOG_PATH), {
      method: "PUT",
      headers: {
        ...ghHeaders(cleanToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(catBody),
    });
    if (!catResp.ok) {
      const errJson = await catResp.json().catch(() => ({}));
      throw new Error(`Could not update shared catalog: ${errJson.message || `HTTP ${catResp.status}`}`);
    }

    // 2. Delete the underlying audio file from GitHub (best-effort)
    if (track.repoPath) {
      try {
        const metaResp = await fetch(`${apiUrlFor(track.repoPath)}?ref=${GH_BRANCH}`, {
          headers: ghHeaders(cleanToken),
          cache: "no-store",
        });
        if (metaResp.ok) {
          const meta = await metaResp.json();
          if (meta.sha) {
            await fetch(apiUrlFor(track.repoPath), {
              method: "DELETE",
              headers: {
                ...ghHeaders(cleanToken),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                message: `audio-library: delete ${track.fileName}`,
                sha: meta.sha,
                branch: GH_BRANCH,
              }),
            });
          }
        }
      } catch {
        // Ignore orphan cleanup errors — already removed from catalog
      }
    }

    await idbDelete(STORE_SHARED_CACHE, track.id).catch(() => {});
  }

  // --- Local-Only Tracks (This PC Only, IndexedDB) ---

  async function loadLocalTracks() {
    const rows = (await idbGetAll(STORE_UPLOADED)).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    return rows.map((r) => ({
      id: r.id,
      source: "local",
      title: r.title,
      artist: "Local Audio (This PC Only)",
      fileName: r.fileName,
      format: r.format,
      sizeBytes: r.sizeBytes,
      sizeLabel: formatBytes(r.sizeBytes),
      durationSec: r.durationSec || 0,
      blob: r.blob,
      cachedOffline: true,
      addedAt: r.addedAt,
    }));
  }

  async function saveLocalFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!files.length) return [];
    const added = [];
    for (const file of files) {
      const durationSec = await probeAudioDuration(file);
      const record = {
        id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: cleanTrackTitle(file.name),
        fileName: file.name,
        mimeType: file.type || "audio/mpeg",
        format: extFromName(file.name),
        sizeBytes: file.size,
        durationSec,
        blob: file,
        addedAt: Date.now(),
      };
      await idbPut(STORE_UPLOADED, record);
      added.push({
        id: record.id,
        source: "local",
        title: record.title,
        artist: "Local Audio (This PC Only)",
        fileName: record.fileName,
        format: record.format,
        sizeBytes: record.sizeBytes,
        sizeLabel: formatBytes(record.sizeBytes),
        durationSec: record.durationSec,
        blob: record.blob,
        cachedOffline: true,
        addedAt: record.addedAt,
      });
    }
    return added;
  }

  async function deleteLocalTrack(id) {
    await idbDelete(STORE_UPLOADED, id);
  }

  async function clearLocalTracks() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_UPLOADED, "readwrite");
      tx.objectStore(STORE_UPLOADED).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // --- Playback Blob Resolver (with Offline Caching for Shared Tracks) ---

  async function resolveTrackBlobUrl(track, onStatus = null) {
    if (track.blob instanceof Blob) {
      return URL.createObjectURL(track.blob);
    }

    // Check offline cache first
    const cached = await idbGet(STORE_SHARED_CACHE, track.id).catch(() => null);
    if (cached && cached.blob instanceof Blob) {
      track.blob = cached.blob;
      track.cachedOffline = true;
      return URL.createObjectURL(cached.blob);
    }

    if (track.rawUrl) {
      if (onStatus) onStatus(`Downloading '${track.title}' from GitHub...`);
      const resp = await fetch(track.rawUrl);
      if (!resp.ok) {
        throw new Error(`Could not download '${track.title}' from GitHub (HTTP ${resp.status}).`);
      }
      const blob = await resp.blob();
      track.blob = blob;
      track.cachedOffline = true;
      await idbPut(STORE_SHARED_CACHE, { id: track.id, blob, cachedAt: Date.now() }).catch(() => {});
      return URL.createObjectURL(blob);
    }

    throw new Error("Track has no playable audio source.");
  }

  return {
    MAX_GITHUB_FILE_BYTES,
    syncSharedLibrary,
    verifyUploadToken,
    uploadFileToGitHub,
    deleteSharedTrackFromGitHub,
    loadLocalTracks,
    saveLocalFiles,
    deleteLocalTrack,
    clearLocalTracks,
    resolveTrackBlobUrl,
    formatBytes,
  };
})();
