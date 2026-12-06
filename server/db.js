// ---------------------------------------------------------------------------
// 持久层：Turso (libSQL) / 本地 db.json 双模式
//
// 设计要点
// - 整个应用是「内存全量 + 同步读」的模型（getDb() 返回缓存对象），这一层保持不变，
//   避免把 15 处 getDb() 调用点全部改成 async。
// - 写回改成**按行增量**：每次 flush 只把变化的记录 upsert / delete 到 Turso，
//   不再是 db.json 时代那种整个文件 JSON.stringify 覆写。
// - 没有配置 TURSO_DATABASE_URL 时自动退回 db.json，本地开发零配置。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = path.resolve(import.meta.dirname, '..')
// 允许用 MEMORA_DATA_DIR 指向独立数据目录（测试/多实例部署）。
const DATA_DIR = process.env.MEMORA_DATA_DIR
  ? path.resolve(process.env.MEMORA_DATA_DIR)
  : path.join(ROOT, 'data')
export const DB_FILE = path.join(DATA_DIR, 'db.json')

export const EMPTY_DB = {
  users: [],
  photos: [],
  albums: [],
  albumPhotos: [],
  settings: {},
  reactions: [],
  trash: [],
  createdAt: new Date().toISOString(),
}

// settings 是 namespace -> object 的映射，其余都是数组
const ARRAY_COLLECTIONS = ['users', 'photos', 'albums', 'albumPhotos', 'reactions', 'trash']

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS records (
     collection TEXT NOT NULL,
     id TEXT NOT NULL,
     position INTEGER NOT NULL DEFAULT 0,
     data TEXT NOT NULL,
     PRIMARY KEY (collection, id)
   )`,
  `CREATE TABLE IF NOT EXISTS settings (
     namespace TEXT PRIMARY KEY,
     data TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS meta (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
]

let client = null
let mode = 'json'
let lastError = null
// 只读降级：配置了 Turso 但连接失败时启用，避免悄悄写本地 db.json 造成双写分叉。
let readOnly = false
let degradedReason = null
// Turso 全局修订号：用于检测是否有别的实例先写过数据，避免多实例互相覆盖。
let dbRevision = 0
let skipRevisionCheck = false
// 已经载入内存的集合。分页读取时不会加载 photos，因此写回时必须跳过未加载的集合，
// 否则 buildStatements 会把这些集合误判为“全部删除”。
const loadedCollections = new Set()

// 已写入远端的快照：collection -> Map<id, json 字符串>
const persisted = new Map()
const persistedSettings = new Map()
let persistedCreatedAt = null
// 本地 JSON 模式的缓存，避免每次查询都重新解析整个文件
let jsonDb = null

export function getDriver() {
  return mode
}

export function getLastError() {
  return lastError
}

export function keyOf(collection, item) {
  if (collection === 'albumPhotos') return `${item.albumId}:${item.photoId}`
  if (collection === 'reactions') return `${item.photoId}:${item.fingerprint}`
  return String(item.id)
}

// ---------------------------------------------------------------------------
// 初始化
// ---------------------------------------------------------------------------
export async function initDb({ url, token } = {}) {
  const databaseUrl = (url || process.env.TURSO_DATABASE_URL || '').trim()
  const authToken = (token || process.env.TURSO_AUTH_TOKEN || '').trim()

  if (!databaseUrl) {
    mode = 'json'
    console.log('[db] TURSO_DATABASE_URL 未配置，使用本地 data/db.json')
    return mode
  }

  try {
    const { createClient } = await import('@libsql/client')
    client = createClient({ url: databaseUrl, authToken: authToken || undefined })
    for (const statement of SCHEMA) await client.execute(statement)
    mode = 'turso'
    console.log(`[db] 已连接 Turso: ${databaseUrl}`)
  } catch (err) {
    lastError = err
    // 显式降级：不再“悄悄”把线上写回本地 db.json，而是进入只读模式。
    // 这样至少不会出现 Turso 与本地文件各写一份、数据分叉的情况。
    mode = 'json'
    client = null
    readOnly = true
    degradedReason = `Turso 连接失败：${err.message}`
    console.error('[db] Turso 连接失败，已切换为只读降级模式:', err.message)
  }
  return mode
}

export function isReadOnly() {
  return readOnly
}

/** 关闭底层连接（测试/优雅退出用）。 */
export function closeDb() {
  try {
    client?.close?.()
  } catch {}
  client = null
}

export function getDbStatus() {
  return {
    driver: mode,
    readOnly,
    degradedReason,
    revision: dbRevision,
    loadedCollections: [...loadedCollections],
    lastError: lastError ? String(lastError.message || lastError) : null,
  }
}

export function isCollectionLoaded(collection) {
  return loadedCollections.has(collection)
}

export function markAllLoaded() {
  for (const collection of ARRAY_COLLECTIONS) loadedCollections.add(collection)
}

// ---------------------------------------------------------------------------
// 读取
// ---------------------------------------------------------------------------
export async function loadDb({ collections = null } = {}) {
  if (mode !== 'turso' || !client) return loadFromJson()

  const db = structuredClone(EMPTY_DB)
  db.users = []
  db.photos = []
  db.albums = []
  db.albumPhotos = []
  db.reactions = []
  db.trash = []

  const names =
    collections === null
      ? null
      : [...new Set(collections)].filter((name) => ARRAY_COLLECTIONS.includes(name))

  // 只有空库才做一次本地 db.json 全量导入；部分加载时不要误触发。
  const totalRows = await client.execute('SELECT COUNT(*) AS n FROM records')
  const total = Number(totalRows.rows[0]?.n) || 0
  if (total === 0 && fs.existsSync(DB_FILE)) {
    console.log('[db] Turso 为空，正在从 data/db.json 导入初始数据…')
    const local = loadFromJson()
    persisted.clear()
    persistedSettings.clear()
    await flushDb(local)
    console.log(`[db] 导入完成：${local.photos.length} 张照片 / ${local.albums.length} 个相册`)
    return local
  }

  let sql = 'SELECT collection, id, position, data FROM records'
  const args = []
  if (names && names.length) {
    sql += ` WHERE collection IN (${names.map(() => '?').join(',')})`
    args.push(...names)
  } else if (names && names.length === 0) {
    sql += ' WHERE 0'
  }
  sql += ' ORDER BY collection, position'

  const result = await client.execute({ sql, args })
  for (const row of result.rows) {
    const collection = String(row.collection)
    if (!ARRAY_COLLECTIONS.includes(collection)) continue
    let item
    try {
      item = JSON.parse(String(row.data))
    } catch {
      continue
    }
    db[collection].push(item)
    markLoaded(collection)
    let bucket = persisted.get(collection)
    if (!bucket) {
      bucket = new Map()
      persisted.set(collection, bucket)
    }
    bucket.set(String(row.id), String(row.data))
  }
  if (!names) {
    for (const collection of ARRAY_COLLECTIONS) markLoaded(collection)
  } else {
    for (const collection of names) markLoaded(collection)
  }

  const settingsRows = await client.execute('SELECT namespace, data FROM settings')
  for (const row of settingsRows.rows) {
    const namespace = String(row.namespace)
    try {
      db.settings[namespace] = JSON.parse(String(row.data))
      persistedSettings.set(namespace, String(row.data))
    } catch {}
  }

  const metaRows = await client.execute('SELECT key, value FROM meta')
  for (const row of metaRows.rows) {
    if (String(row.key) === 'createdAt') persistedCreatedAt = String(row.value)
    if (String(row.key) === 'revision') dbRevision = Number(row.value) || 0
  }
  db.createdAt = persistedCreatedAt || new Date().toISOString()

  return db
}

function markLoaded(collection) {
  loadedCollections.add(collection)
}

/**
 * 按需加载单个集合。Turso 模式下只查这一张逻辑表；本地 JSON 模式仍然解析整个文件
 * （JSON 格式本身无法做部分读取，这是本地开发模式的固有限制）。
 */
export async function fetchCollection(collection) {
  if (!ARRAY_COLLECTIONS.includes(collection)) return []
  if (mode !== 'turso' || !client) {
    const db = loadFromJson()
    return db[collection] || []
  }
  const result = await client.execute({
    sql: 'SELECT id, position, data FROM records WHERE collection = ? ORDER BY position',
    args: [collection],
  })
  const items = []
  let bucket = persisted.get(collection)
  if (!bucket) {
    bucket = new Map()
    persisted.set(collection, bucket)
  }
  for (const row of result.rows) {
    try {
      items.push(JSON.parse(String(row.data)))
      bucket.set(String(row.id), String(row.data))
    } catch {}
  }
  markLoaded(collection)
  return items
}

/** 直接执行只读 SQL（Turso 模式）。调用方负责传完整 SQL。 */
export async function queryRows(sql, args = []) {
  if (mode !== 'turso' || !client) return null
  const result = await client.execute({ sql, args })
  return result.rows
}

function loadFromJson() {
  if (fs.existsSync(DB_FILE)) {
    if (!jsonDb) {
      jsonDb = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
      persisted.clear()
      persistedSettings.clear()
      for (const collection of ARRAY_COLLECTIONS) {
        const bucket = new Map()
        for (const item of jsonDb[collection] || []) {
          bucket.set(keyOf(collection, item), JSON.stringify(item))
        }
        persisted.set(collection, bucket)
        markLoaded(collection)
      }
      for (const [namespace, values] of Object.entries(jsonDb.settings || {})) {
        persistedSettings.set(namespace, JSON.stringify(values))
      }
      persistedCreatedAt = jsonDb.createdAt || null
    }
    return jsonDb
  }
  return structuredClone(EMPTY_DB)
}

// ---------------------------------------------------------------------------
// 写入：按行差分
// ---------------------------------------------------------------------------
function buildStatements(db) {
  const statements = []

  for (const collection of ARRAY_COLLECTIONS) {
    // 未加载的集合不能参与差分：否则会被误判成“全部删除”。
    if (!loadedCollections.has(collection)) continue
    const bucket = persisted.get(collection) || new Map()
    const seen = new Set()
    const items = db[collection] || []
    items.forEach((item, index) => {
      const id = keyOf(collection, item)
      seen.add(id)
      const json = JSON.stringify(item)
      if (bucket.get(id) === json) return
      statements.push({
        sql: `INSERT INTO records (collection, id, position, data) VALUES (?, ?, ?, ?)
              ON CONFLICT(collection, id) DO UPDATE SET position = excluded.position, data = excluded.data`,
        args: [collection, id, index, json],
      })
      bucket.set(id, json)
    })
    for (const id of [...bucket.keys()]) {
      if (seen.has(id)) continue
      statements.push({
        sql: 'DELETE FROM records WHERE collection = ? AND id = ?',
        args: [collection, id],
      })
      bucket.delete(id)
    }
    persisted.set(collection, bucket)
  }

  for (const [namespace, values] of Object.entries(db.settings || {})) {
    const json = JSON.stringify(values)
    if (persistedSettings.get(namespace) === json) continue
    statements.push({
      sql: `INSERT INTO settings (namespace, data) VALUES (?, ?)
            ON CONFLICT(namespace) DO UPDATE SET data = excluded.data`,
      args: [namespace, json],
    })
    persistedSettings.set(namespace, json)
  }

  const createdAt = db.createdAt || new Date().toISOString()
  if (persistedCreatedAt !== createdAt) {
    statements.push({
      sql: `INSERT INTO meta (key, value) VALUES ('createdAt', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: [createdAt],
    })
    persistedCreatedAt = createdAt
  }

  return statements
}

/**
 * 原子写本地 JSON：
 * 1. 先写同目录临时文件并 fsync，避免写到一半进程退出留下半个 JSON；
 * 2. 把旧文件复制成 db.json.bak 作为上一版备份；
 * 3. rename 覆盖正式文件（同分区 rename 是原子操作）。
 */
export function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const json = JSON.stringify(data, null, 2)
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeFileSync(fd, json, 'utf8')
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, `${filePath}.bak`)
    } catch (err) {
      console.warn('[db] 备份 db.json 失败:', err.message)
    }
  }
  try {
    fs.renameSync(tmp, filePath)
  } catch {
    // Windows 上极少数情况下 rename 不能覆盖已存在文件，退化为删除后重命名。
    try {
      fs.rmSync(filePath, { force: true })
      fs.renameSync(tmp, filePath)
    } catch (fallbackErr) {
      try {
        fs.rmSync(tmp, { force: true })
      } catch {}
      throw fallbackErr
    }
  }
}

function writeJson(db) {
  atomicWriteJson(DB_FILE, db)
  jsonDb = db
}

let flushChain = Promise.resolve()

export function flushDb(db) {
  const snapshot = db || currentDb
  if (!snapshot) return Promise.resolve()
  if (readOnly) {
    console.warn('[db] 当前为只读降级模式，已拒绝写入本地 db.json')
    return Promise.resolve()
  }
  if (mode !== 'turso' || !client) {
    try {
      writeJson(snapshot)
    } catch (err) {
      lastError = err
      console.error('[db] 写入 db.json 失败:', err.message)
    }
    return Promise.resolve()
  }

  // 串行化，避免两次 flush 并发产生交错语句
  flushChain = flushChain.then(async () => {
    const statements = buildStatements(snapshot)
    if (!statements.length) return
    let tx = null
    try {
      // 在同一个写事务里先检查 revision：如果别的实例已经写过，就拒绝本次写入，
      // 避免两个内存快照互相覆盖。单实例时这一检查开销很小。
      tx = await client.transaction('write')
      const revRow = await tx.execute({
        sql: "SELECT value FROM meta WHERE key = 'revision' LIMIT 1",
      })
      const remoteRevision = Number(revRow.rows?.[0]?.value) || 0
      if (!skipRevisionCheck && remoteRevision !== dbRevision) {
        const err = new Error(
          `检测到其他实例已写入数据（本地 revision=${dbRevision}，远端=${remoteRevision}）。` +
            '本次写入已取消，请刷新或重启当前实例后再试。',
        )
        err.code = 'STALE_DB_REVISION'
        throw err
      }

      for (const statement of statements) {
        await tx.execute(statement)
      }
      const nextRevision = dbRevision + 1
      await tx.execute({
        sql: `INSERT INTO meta (key, value) VALUES ('revision', ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        args: [String(nextRevision)],
      })
      await tx.commit()
      dbRevision = nextRevision
    } catch (err) {
      try {
        await tx?.rollback()
      } catch {}
      lastError = err
      // 回滚内存快照，下次 flush 会重试这些行
      for (const collection of ARRAY_COLLECTIONS) {
        persisted.delete(collection)
      }
      persistedSettings.clear()
      if (err.code === 'STALE_DB_REVISION') {
        readOnly = true
        degradedReason = err.message
        console.error('[db] 写入冲突，已切换为只读:', err.message)
      } else {
        console.error('[db] 写入 Turso 失败:', err.message)
      }
    } finally {
      skipRevisionCheck = false
    }
  })
  return flushChain
}

let currentDb = null
let timer = null

export function bindDb(db) {
  currentDb = db
}

export function scheduleSave(immediate = false) {
  if (!currentDb) return
  clearTimeout(timer)
  if (immediate) {
    flushDb(currentDb)
    return
  }
  timer = setTimeout(() => flushDb(currentDb), 80)
  if (typeof timer.unref === 'function') timer.unref()
}

// ---------------------------------------------------------------------------
// 迁移脚本用：把一整份 db 覆盖写入 Turso
// ---------------------------------------------------------------------------
export async function replaceAll(db) {
  if (mode !== 'turso' || !client) throw new Error('当前不是 Turso 模式')
  await client.execute('DELETE FROM records')
  await client.execute('DELETE FROM settings')
  await client.execute('DELETE FROM meta')
  persisted.clear()
  persistedSettings.clear()
  persistedCreatedAt = null
  dbRevision = 0
  skipRevisionCheck = true
  loadedCollections.clear()
  for (const collection of ARRAY_COLLECTIONS) loadedCollections.add(collection)
  await flushDb(db)
}
