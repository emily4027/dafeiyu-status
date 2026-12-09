// 日記名字門檻：在瀏覽器用 WebCrypto 解開近況頁插件加密的日記（格式見插件 build.py encrypt_diary）。
// 門簾不是門鎖：防路人，不防知道群友名字的人。這裡沒有名單，也沒有明文日記。
(function (root) {
  const AAD = new TextEncoder().encode("dafeiyu-diary-v1");
  const WRAP_AAD = new TextEncoder().encode("dafeiyu-diary-key-v1");
  const subtle = () => root.crypto && root.crypto.subtle;
  const unb64 = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
  const b64 = (u8) => btoa(String.fromCharCode(...u8));

  // 跟 build.py gate_key 同規則：NFKC、小寫、去掉同一組空白字元（不用 \s，Python 與 JS 定義不同）
  const WS = /[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u180e\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]/g;
  function gateKey(name) {
    return String(name || "").normalize("NFKC").toLowerCase().replace(WS, "");
  }

  function valid(enc) {
    return enc && enc.v === 1 && enc.kdf === "PBKDF2-SHA256" && Number.isInteger(enc.iter) && enc.iter >= 100000
      && enc.iter <= 5000000 && typeof enc.salt === "string" && typeof enc.iv === "string" && typeof enc.ct === "string"
      && Array.isArray(enc.wraps) && enc.wraps.length <= 500;
  }

  async function openWithKey(enc, rawKey) {
    const key = await subtle().importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
    const plain = await subtle().decrypt({ name: "AES-GCM", iv: unb64(enc.iv), additionalData: AAD }, key, unb64(enc.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // 用名字解開：推一次金鑰，逐一試每份包好的內容金鑰。成功回 {diary, key（base64，存起來下次直接開）}，失敗回 null
  async function unlockWithName(enc, name) {
    if (!valid(enc) || !subtle()) return null;
    const k = gateKey(name);
    if (!k) return null;
    const base = await subtle().importKey("raw", new TextEncoder().encode(k), "PBKDF2", false, ["deriveKey"]);
    const kek = await subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unb64(enc.salt), iterations: enc.iter },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    for (const w of enc.wraps) {
      try {
        const blob = unb64(w);
        if (blob.length !== 12 + 32 + 16) continue;
        const raw = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: blob.slice(0, 12), additionalData: WRAP_AAD },
          kek, blob.slice(12)));
        return { diary: await openWithKey(enc, raw), key: b64(raw) };
      } catch {
        // 不是這份，試下一份
      }
    }
    return null;
  }

  // 用記住的金鑰直接開；金鑰換過或資料壞了回 null
  async function unlockWithKey(enc, keyB64) {
    if (!valid(enc) || !subtle() || typeof keyB64 !== "string") return null;
    try {
      const raw = unb64(keyB64);
      return raw.length === 32 ? await openWithKey(enc, raw) : null;
    } catch {
      return null;
    }
  }

  root.DiaryLock = { gateKey, valid, unlockWithName, unlockWithKey };
})(typeof window !== "undefined" ? window : globalThis);
