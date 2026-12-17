// Startpage AI Overzicht – keystore (alleen geladen in de background service worker)
// Versleutelt API-keys met AES-GCM-256 (WebCrypto). De versleutelsleutel is een
// niet-exporteerbare CryptoKey die per installatie in IndexedDB woont; de
// ciphertext (+ IV) staat in chrome.storage.local. Een dump van chrome.storage
// alleen geeft dus geen bruikbare keys, en de keys staan nooit in platte tekst
// opgeslagen. Alleen deze worker ontsleutelt ze, in het geheugen, om ze naar
// Groq/Exa te sturen.
var KeyStore = (() => {
  const DB_NAME = "startpage-ai-keystore";
  const STORE = "keys";
  const IDB_KEY = "aes-gcm-v1";
  let keyPromise = null;

  const b64encode = (buf) => {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  };
  const b64decode = (str) => {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function idbGet(db, key) {
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
  function idbPut(db, key, value) {
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function getKey() {
    if (!keyPromise) {
      keyPromise = (async () => {
        const db = await openDb();
        try {
          const existing = await idbGet(db, IDB_KEY);
          if (existing) return existing;
          const key = await crypto.subtle.generateKey(
            { name: "AES-GCM", length: 256 },
            false, // niet-exporteerbaar: de ruwe sleutelbytes verlaten dit apparaat nooit
            ["encrypt", "decrypt"]
          );
          await idbPut(db, IDB_KEY, key);
          return key;
        } finally {
          db.close();
        }
      })();
    }
    return keyPromise;
  }

  async function encryptSecret(plaintext) {
    const key = await getKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(plaintext)
    );
    return { v: 1, alg: "AES-GCM-256", iv: b64encode(iv), data: b64encode(data), updatedAt: Date.now() };
  }

  async function decryptSecret(record) {
    if (!record?.data || !record?.iv) return null;
    try {
      const key = await getKey();
      const pt = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: b64decode(record.iv) },
        key,
        b64decode(record.data)
      );
      return new TextDecoder().decode(pt);
    } catch {
      return null; // sleutel kwijt/veranderd of record stuk → behandel als "geen key"
    }
  }

  return { encryptSecret, decryptSecret };
})();
