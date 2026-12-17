// キャッシュ構成：
// - CACHE（アプリ用）：版ごとに名前が変わり、activate で旧版を削除する。index.html 等の本体用。
// - VOICE_CACHE（ボイス用）：固定名。版が上がっても消さない（全892件の再ダウンロード防止）。
// - MEDIA_CACHE（画像・BGM用）：固定名。stale-while-revalidate で同名上書きにも追随する。
const CACHE = 'tokimeki-satoko-v51';
const VOICE_CACHE = 'tokimeki-voice-v1';
const MEDIA_CACHE = 'tokimeki-media-v1';
const KEEP = [CACHE, VOICE_CACHE, MEDIA_CACHE];
const CORE = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
// 旧アプリキャッシュに入っているボイス・画像を専用キャッシュへ移してから旧キャッシュを削除する。
// 専用キャッシュに既にあるものは上書きしない（新しい方を優先）。
async function migrateAndClean() {
  const keys = await caches.keys();
  const voice = await caches.open(VOICE_CACHE);
  const media = await caches.open(MEDIA_CACHE);
  for (const k of keys) {
    if (KEEP.includes(k)) continue;
    try {
      const old = await caches.open(k);
      for (const req of await old.keys()) {
        const path = new URL(req.url).pathname;
        const dest = /\/audio\/voice\/[^/]+\.mp3$/.test(path) ? voice
          : (/\/(images|audio)\//.test(path) ? media : null);
        if (!dest) continue;
        if (await dest.match(req, {ignoreSearch: true, ignoreVary: true})) continue;
        const res = await old.match(req, {ignoreSearch: true, ignoreVary: true});
        if (res) await dest.put(req, res).catch(() => {});
      }
    } catch (e) {}
    await caches.delete(k);
  }
}
self.addEventListener('activate', e => {
  e.waitUntil(migrateAndClean().then(() => self.clients.claim()));
});
// 更新チェック用 version.json：キャッシュを使わず常にネットワークから取得（失敗時のみ過去のキャッシュ、新たには保存しない）
function versionFetch(req) {
  return fetch(req, {cache: 'no-store'}).catch(() => caches.match(req, {ignoreSearch: true}).then(hit => hit || Response.error()));
}
// ボイス mp3：専用キャッシュ優先・再検証なし（事前ダウンロードでキャッシュに載る。版が上がっても保持される）。
// <audio> は Range 付きで取りに来ることがあるので、キャッシュ済みなら 206 を組み立てて返す（iOS Safari 対策）。
function rangeResponse(res, range) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return res;
  return res.arrayBuffer().then(buf => {
    const size = buf.byteLength;
    let start, end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */' + size}});
    return new Response(buf.slice(start, end + 1), {status: 206, statusText: 'Partial Content', headers: {
      'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes'}});
  });
}
async function voiceFetch(req) {
  const range = req.headers.get('range');
  const voice = await caches.open(VOICE_CACHE);
  let hit = await voice.match(req, {ignoreSearch: true, ignoreVary: true});
  if (!hit) {
    // 移行前（旧アプリキャッシュに残っている）分は拾って専用キャッシュへ移す
    hit = await caches.match(req, {ignoreSearch: true, ignoreVary: true});
    if (hit) voice.put(req, hit.clone()).catch(() => {});
  }
  if (hit) return range ? rangeResponse(hit, range) : hit;
  if (range) return fetch(req);   // 未キャッシュの部分取得はそのまま通す（206 はキャッシュに保存できない）
  const res = await fetch(req);
  if (res && res.status === 200) voice.put(req, res.clone()).catch(() => {});
  return res;
}
// stale-while-revalidate：キャッシュがあれば即返し、裏でネットワークから更新する
async function swrFetch(req, cacheName) {
  const cache = await caches.open(cacheName);
  let hit = await cache.match(req, {ignoreSearch: true, ignoreVary: true});
  if (!hit && cacheName === MEDIA_CACHE) {
    // 移行前の旧アプリキャッシュ分を拾って移す
    hit = await caches.match(req, {ignoreSearch: true, ignoreVary: true});
    if (hit) cache.put(req, hit.clone()).catch(() => {});
  }
  const net = fetch(req).then(res => {
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  }).catch(() => hit);
  return hit || net;
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const path = new URL(e.request.url).pathname;
  if (/\/version\.json$/.test(path)) { e.respondWith(versionFetch(e.request)); return; }
  // ボイス一覧 manifest.json はネットワーク優先（メディアキャッシュの stale-while-revalidate だと
  // 更新直後の1回目だけ旧一覧が返り、新しく声を付けたセリフが無音になるため）。失敗時のみキャッシュ。
  if (/\/audio\/voice\/manifest\.json$/.test(path)) {
    e.respondWith(fetch(e.request, {cache: 'no-store'}).then(res => {
      if (res && res.ok) { const c = res.clone(); caches.open(MEDIA_CACHE).then(m => m.put(e.request, c)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(e.request, {ignoreSearch: true, ignoreVary: true}).then(hit => hit || Response.error())));
    return;
  }
  if (/\/audio\/voice\/[^/]+\.mp3$/.test(path)) { e.respondWith(voiceFetch(e.request)); return; }
  if (/\/(images|audio)\//.test(path)) { e.respondWith(swrFetch(e.request, MEDIA_CACHE)); return; }
  e.respondWith(swrFetch(e.request, CACHE));
});
