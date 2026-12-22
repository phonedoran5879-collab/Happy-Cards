'use strict';
/* ============================================================
   영구 저장소
   - MONGODB_URI 환경변수가 있으면 MongoDB(Atlas 무료 등)에 저장 → Render 무료 플랜에서도 안 날아감
   - 없으면 DATA_DIR 디스크에 저장 (Render 무료 플랜은 재시작 때 초기화됨!)
   카드 그림도 같은 곳에 저장. 로컬 디스크는 항상 캐시로도 씀.
   ============================================================ */
const fs = require('fs');
const path = require('path');

const PARTS = ['users', 'cards', 'packs', 'misc'];
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

function createStorage({ dataDir, mongoUri, mongoDbName = 'happycard', mongoClient = null }) {
  const imgDir = path.join(dataDir, 'img'), backupDir = path.join(dataDir, 'backups');
  [dataDir, imgDir, backupDir].forEach(d => fs.mkdirSync(d, { recursive: true }));
  const dbFile = path.join(dataDir, 'db.json');
  let mdb = null, client = null;
  const st = { mode: 'disk', persistent: !!process.env.RENDER_DISK || !!process.env.PERSISTENT_DISK, lastSave: 0, lastError: '', saving: false };

  async function init() {
    if (!mongoUri && !mongoClient) { console.log('💾 저장소: 로컬 디스크 (' + dataDir + ')'); return st; }
    try {
      if (mongoClient) client = mongoClient;
      else {
        const { MongoClient } = require('mongodb');
        client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 15000 });
        await client.connect();
      }
      mdb = client.db(mongoDbName);
      st.mode = 'mongo'; st.persistent = true;
      console.log('💾 저장소: MongoDB (영구 저장)');
    } catch (e) {
      st.lastError = 'MongoDB 연결 실패: ' + e.message;
      console.error('❌ ' + st.lastError + ' → 로컬 디스크로 대체 (재시작 시 데이터가 사라질 수 있음)');
    }
    return st;
  }

  // ---- DB 본문 ----
  async function loadDb() {
    if (mdb) {
      const docs = await mdb.collection('state').find({ _id: { $in: PARTS } }).toArray();
      if (docs.length) {
        const out = {};
        for (const d of docs) Object.assign(out, d._id === 'misc' ? JSON.parse(d.json) : { [d._id]: JSON.parse(d.json) });
        for (const p of ['users', 'cards', 'packs']) out[p] = out[p] || {};
        out.starter = out.starter || [];
        try { fs.writeFileSync(dbFile, JSON.stringify(out)); } catch (e) {}
        return out;
      }
      // Mongo가 비어있으면, 디스크에 남은 데이터를 옮겨옴 (처음 연결할 때)
      const local = readLocal();
      if (local) { console.log('↪ 디스크 데이터를 MongoDB로 옮깁니다'); await writeMongo(local); }
      return local;
    }
    return readLocal();
  }
  function readLocal() { try { return JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch (e) { return null; } }
  function writeLocal(db) { const tmp = dbFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, dbFile); }
  async function writeMongo(db) {
    const { users, cards, packs, ...misc } = db;
    const parts = { users, cards, packs, misc };
    const col = mdb.collection('state');
    for (const k of PARTS) await col.replaceOne({ _id: k }, { _id: k, json: JSON.stringify(parts[k] || {}), at: new Date() }, { upsert: true });
  }
  // 저장 요청이 겹치면 마지막 상태만 한 번 더 저장
  let chain = Promise.resolve(), pendingDb = null;
  function saveDb(db) {
    try { writeLocal(db); } catch (e) { st.lastError = '디스크 저장 실패: ' + e.message; }
    st.lastSave = Date.now();
    if (!mdb) return Promise.resolve();
    if (pendingDb) { pendingDb = db; return chain; }
    pendingDb = db;
    chain = chain.then(async () => {
      const d = pendingDb; pendingDb = null;
      st.saving = true;
      try { await writeMongo(d); st.lastError = ''; }
      catch (e) { st.lastError = 'MongoDB 저장 실패: ' + e.message; console.error(st.lastError); }
      st.saving = false;
    });
    return chain;
  }

  // ---- 백업 ----
  async function backup(db) {
    const json = JSON.stringify(db), stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try {
      fs.writeFileSync(path.join(backupDir, `db-${stamp}.json`), json);
      const all = fs.readdirSync(backupDir).filter(x => x.startsWith('db-')).sort();
      while (all.length > 30) fs.unlinkSync(path.join(backupDir, all.shift()));
    } catch (e) {}
    if (mdb) {
      try {
        const col = mdb.collection('backups');
        await col.insertOne({ _id: stamp, json, at: new Date() });
        const old = await col.find({}, { projection: { _id: 1 } }).sort({ _id: -1 }).skip(24).toArray();
        if (old.length) await col.deleteMany({ _id: { $in: old.map(o => o._id) } });
      } catch (e) { console.error('백업 실패', e.message); }
    }
  }

  // ---- 그림 ----
  async function saveImage(name, buf) {
    fs.writeFileSync(path.join(imgDir, name), buf);
    if (mdb) {
      try { await mdb.collection('images').replaceOne({ _id: name }, { _id: name, data: buf, size: buf.length, at: new Date() }, { upsert: true }); }
      catch (e) { st.lastError = '그림 저장 실패: ' + e.message; console.error(st.lastError); }
    }
  }
  async function loadImage(name) {
    if (!/^[\w.-]+$/.test(name)) return null;
    const f = path.join(imgDir, name);
    if (fs.existsSync(f)) return fs.readFileSync(f);
    if (!mdb) return null;
    const d = await mdb.collection('images').findOne({ _id: name });
    if (!d) return null;
    const buf = Buffer.isBuffer(d.data) ? d.data : Buffer.from(d.data.buffer || d.data);
    try { fs.writeFileSync(f, buf); } catch (e) {}
    return buf;
  }
  async function listImages() {
    const names = new Set(fs.readdirSync(imgDir));
    if (mdb) for (const d of await mdb.collection('images').find({}, { projection: { _id: 1 } }).toArray()) names.add(d._id);
    return [...names];
  }
  function imageMiddleware() {
    return async (req, res, next) => {
      try {
        const name = path.basename(req.path);
        const buf = await loadImage(name);
        if (!buf) return next();
        res.set('Content-Type', MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream');
        res.set('Cache-Control', 'public, max-age=604800');
        res.send(buf);
      } catch (e) { next(e); }
    };
  }
  async function close() { try { if (client && !mongoClient) await client.close(); } catch (e) {} }

  return { init, loadDb, saveDb, backup, saveImage, loadImage, listImages, imageMiddleware, close, status: () => ({ ...st }), imgDir };
}
module.exports = { createStorage };
