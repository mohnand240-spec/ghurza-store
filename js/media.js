/* =====================================================================
   GHURZA (غُرزة) v2 — IndexedDB Media Manager Engine
   Stores uploaded images (JPG/PNG/WebP/AVIF), videos (MP4/WebM), and
   audio files (MP3/M4A/AAC/OGG/WAV) as binary Blobs in IndexedDB so
   large multimedia doesn't hit the 5MB localStorage limit.
   (Replace with S3/Cloudflare R2 signed URLs when backend is deployed.)
   ===================================================================== */

window.GHURZA_MEDIA = (() => {
  const DB_NAME = 'ghurza_media_db_v1';
  const STORE_NAME = 'files';
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
  const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

  const ALLOWED_IMAGE = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
  const ALLOWED_VIDEO = ['video/mp4', 'video/webm'];
  const ALLOWED_AUDIO = ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav'];

  let dbPromise = null;
  const urlCache = new Map();
  let activeAudioEl = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function validateFile(file, expectedKind) {
    if (!file) return { ok: false, error: 'لم يتم اختيار ملف.' };
    const type = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    if (expectedKind === 'image') {
      const okType = ALLOWED_IMAGE.includes(type) || /\.(jpe?g|png|webp|avif)$/.test(name);
      if (!okType) return { ok: false, error: 'الصيغ المدعومة للصور: JPG, PNG, WebP, AVIF فقط.' };
      if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: 'الحد الأقصى لحجم الصورة 8 ميجابايت.' };
    } else if (expectedKind === 'video') {
      const okType = ALLOWED_VIDEO.includes(type) || /\.(mp4|webm)$/.test(name);
      if (!okType) return { ok: false, error: 'الصيغ المدعومة للفيديو: MP4 أو WebM فقط.' };
      if (file.size > MAX_VIDEO_BYTES) return { ok: false, error: 'الحد الأقصى لحجم الفيديو 60 ميجابايت.' };
    } else if (expectedKind === 'audio') {
      const okType = ALLOWED_AUDIO.includes(type) || /\.(mp3|m4a|aac|ogg|wav)$/.test(name);
      if (!okType) return { ok: false, error: 'الصيغ المدعومة للصوت: MP3, M4A, AAC, OGG, WAV.' };
      if (file.size > MAX_AUDIO_BYTES) return { ok: false, error: 'الحد الأقصى لحجم الملف الصوتي 20 ميجابايت.' };
    }
    return { ok: true };
  }

  function detectKind(file) {
    const type = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    if (type.startsWith('image/') || /\.(jpe?g|png|webp|avif)$/.test(name)) return 'image';
    if (type.startsWith('video/') || /\.(mp4|webm)$/.test(name)) return 'video';
    if (type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|wav)$/.test(name)) return 'audio';
    return 'unknown';
  }

  function compressImage(file, maxW = 900, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          // Generate tiny thumbnail too
          const tScale = Math.min(1, 200 / img.width);
          const tCanvas = document.createElement('canvas');
          tCanvas.width = Math.max(1, Math.round(img.width * tScale));
          tCanvas.height = Math.max(1, Math.round(img.height * tScale));
          tCanvas.getContext('2d').drawImage(img, 0, 0, tCanvas.width, tCanvas.height);
          const thumb = tCanvas.toDataURL('image/jpeg', 0.65);
          canvas.toBlob(blob => {
            resolve({ blob: blob || file, dataUrl: canvas.toDataURL('image/jpeg', quality), thumb });
          }, 'image/jpeg', quality);
        };
        img.onerror = () => reject(new Error('Invalid image'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function saveMedia(file, productId = '') {
    const kind = detectKind(file);
    if (kind === 'unknown') throw new Error('نوع الملف غير مدعوم. اختاري صورة أو فيديو أو صوت.');
    const check = validateFile(file, kind);
    if (!check.ok) throw new Error(check.error);

    let blob = file;
    let thumb = '';
    if (kind === 'image') {
      const compressed = await compressImage(file, 920, 0.8);
      blob = compressed.blob;
      thumb = compressed.thumb;
    }

    const record = {
      id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      name: file.name,
      mime: blob.type || file.type || `${kind}/*`,
      size: blob.size,
      productId: productId || '',
      poster: '',
      thumb,
      createdAt: new Date().toISOString().slice(0, 10),
      blob,
    };

    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });

    const url = URL.createObjectURL(blob);
    urlCache.set(record.id, url);
    return { ...record, url, ref: `idb://${record.id}` };
  }

  async function listMedia() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => (b.id > a.id ? 1 : -1));
        items.forEach(item => {
          if (item.blob && !urlCache.has(item.id)) {
            urlCache.set(item.id, URL.createObjectURL(item.blob));
          }
          item.url = urlCache.get(item.id) || '';
          item.ref = `idb://${item.id}`;
        });
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getMediaUrl(ref) {
    if (!ref || !ref.startsWith('idb://')) return ref || '';
    const id = ref.slice(6);
    if (urlCache.has(id)) return urlCache.get(id);
    try {
      const db = await openDB();
      const rec = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (!rec || !rec.blob) return '';
      const url = URL.createObjectURL(rec.blob);
      urlCache.set(id, url);
      return url;
    } catch {
      return '';
    }
  }

  async function updateMediaMeta(id, patch) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        if (!getReq.result) return resolve(false);
        store.put({ ...getReq.result, ...patch });
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deleteMedia(id) {
    const db = await openDB();
    if (urlCache.has(id)) {
      URL.revokeObjectURL(urlCache.get(id));
      urlCache.delete(id);
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getStorageUsage() {
    let usedFiles = 0;
    try {
      const all = await listMedia();
      usedFiles = all.reduce((s, x) => s + (x.size || 0), 0);
    } catch { /* ignore */ }
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        return { usedFiles, totalUsed: est.usage || usedFiles, quota: est.quota || 0 };
      } catch { /* ignore */ }
    }
    return { usedFiles, totalUsed: usedFiles, quota: 0 };
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  // Single-active audio playback guard
  function registerAudioPlayback(audioEl) {
    if (activeAudioEl && activeAudioEl !== audioEl && !activeAudioEl.paused) {
      activeAudioEl.pause();
    }
    activeAudioEl = audioEl;
  }

  function formatDuration(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  return {
    saveMedia,
    listMedia,
    getMediaUrl,
    updateMediaMeta,
    deleteMedia,
    getStorageUsage,
    formatBytes,
    formatDuration,
    compressImage,
    registerAudioPlayback,
    validateFile,
    detectKind,
  };
})();
