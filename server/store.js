import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import {
  EMPTY_DB,
  bindDb,
  fetchCollection,
  flushDb,
  getDbStatus,
  getDriver,
  getLastError,
  initDb,
  isReadOnly,
  isCollectionLoaded,
  loadDb,
  markAllLoaded,
  queryRows,
  scheduleSave,
} from './db.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const SEED_DIR = process.env.MEMORA_SEED_DIR
  ? path.resolve(process.env.MEMORA_SEED_DIR)
  : path.join(ROOT, 'data', 'seed')

export const UPLOAD_DIR = path.join(ROOT, 'public', 'uploads')
export const UPLOAD_THUMB_DIR = path.join(UPLOAD_DIR, 'thumbs')
export const SEED_THUMB_DIR = path.join(ROOT, 'public', 'seed-thumbs')

let cache = null

// ---------------------------------------------------------------------------
// 管理员初始化
//
// 原则：密码以数据库为准。
// - 库里已有管理员：绝不用环境变量覆盖（后台改过的邮箱/密码不能被重启冲掉）。
// - 仅当库里没有管理员时才创建：
//   · 配置了 ADMIN_PASSWORD 就用它（首次部署引导）；
//   · 没配置就生成随机强密码，hash 后入库，并**只在本次控制台打印一次**，
//     提示登录后立即修改。密码不会写进任何文件、日志或文档。
// - 生产环境不允许出现"随机密码没人知道"的死锁：新建管理员必须显式设置
//   ADMIN_PASSWORD；库内已有管理员时不要求该变量。
// ---------------------------------------------------------------------------

// 生成一次性初始密码：24 位十六进制，足够强且便于手动输入。
export function randomInitialPassword() {
  return crypto.randomBytes(12).toString('hex')
}

// 返回 { changed, generated }：changed 表示是否新建了管理员，
// generated 表示密码是随机生成的（供调用方决定是否打印一次性提示）。
export function ensureAdmin(db) {
  // 以数据库为准：只要库里已有账号，就不碰它。
  if (db.users.length) return { changed: false, generated: false }

  const email = process.env.ADMIN_EMAIL?.trim() || 'admin@memora.local'
  const username = process.env.ADMIN_USERNAME?.trim() || 'admin'
  const configured = process.env.ADMIN_PASSWORD
  const generated = !configured
  const password = configured || randomInitialPassword()

  if (generated && process.env.NODE_ENV === 'production') {
    throw new Error('[admin] 生产环境首次部署必须设置 ADMIN_PASSWORD（库内已有管理员则无需设置）')
  }

  db.users.push({
    id: 1,
    email,
    username,
    passwordHash: bcrypt.hashSync(password, 10),
    avatar: '',
    isAdmin: true,
    createdAt: new Date().toISOString(),
    passwordChangedAt: null,
  })

  return { changed: true, generated, email, password }
}

// ---------------------------------------------------------------------------
// 启动：连接持久层 → 全量载入内存 → 空库则播种
// ---------------------------------------------------------------------------
export async function initStore() {
  const driver = await initDb()
  // 启动只加载鉴权和设置需要的小集合；照片/相册/回收站等到真正访问时再加载。
  let db = await loadDb({ collections: ['users'] })

  if (!db.users.length) {
    // 只有真的空库才播种；如果已经有照片但缺管理员，只补管理员，不能覆盖照片。
    const hasPhotos =
      getDriver() === 'turso'
        ? (await countPhotos({ includeHidden: true })) > 0
        : db.photos.length > 0
    if (!hasPhotos) {
      db = seedDatabase(db)
      markAllLoaded()
      await flushDb(db)
    }
  }
  const admin = ensureAdmin(db)
  if (admin.changed) {
    // 只写 users/settings；未加载的 photos 等集合会被 flushDb 自动跳过。
    await flushDb(db)
  }

  cache = db
  bindDb(db)
  console.log(`[store] driver=${driver} 已按需加载（启动不载入照片列表）`)
  if (admin.generated) {
    console.warn('[admin] 已创建管理员（随机初始密码，仅显示这一次）:')
    console.warn(`[admin]   email:     ${admin.email}`)
    console.warn(`[admin]   password:  ${admin.password}`)
    console.warn('[admin] 请登录后立即在「账户」页修改密码。该密码不会再次显示，也未写入任何文件。')
  }
  return db
}

export function getDb() {
  if (!cache) throw new Error('数据层尚未初始化，请先 await initStore()')
  return cache
}

export function isReady() {
  return Boolean(cache)
}

export function dbCollectionsLoaded() {
  return {
    users: isCollectionLoaded('users'),
    photos: isCollectionLoaded('photos'),
    albums: isCollectionLoaded('albums'),
    albumPhotos: isCollectionLoaded('albumPhotos'),
    reactions: isCollectionLoaded('reactions'),
    trash: isCollectionLoaded('trash'),
  }
}

/**
 * 按需加载集合。管理端接口在鉴权后统一调用 ensureAllCollections()，
 * 公共分页接口只加载自己需要的集合，避免启动/首页把几万张照片全部读进内存。
 */
export async function ensureCollections(names = []) {
  if (!cache) throw new Error('数据层尚未初始化，请先 await initStore()')
  for (const name of new Set(names)) {
    if (!name || isCollectionLoaded(name)) continue
    const rows = await fetchCollection(name)
    cache[name] = rows
  }
  return cache
}

export async function ensureAllCollections() {
  return ensureCollections(['photos', 'albums', 'albumPhotos', 'reactions', 'trash'])
}

export function saveDb(immediate = false) {
  scheduleSave(immediate)
}

export async function flushNow() {
  await flushDb(cache)
}

export { getDbStatus, getDriver, getLastError, isReadOnly }

function readSeed(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(SEED_DIR, name), 'utf8'))
  } catch {
    return fallback
  }
}

function safeId(id) {
  return String(id).replace(/[^\w.-]+/g, '_')
}

function seedDatabase(base) {
  const db = base || structuredClone(EMPTY_DB)
  const seedPhotos = readSeed('photos.json', [])
  const seedAlbums = readSeed('albums.json', [])
  const seedSettings = readSeed('settings.json', null)

  db.photos = seedPhotos.map((photo) => {
    const thumbFile = `/seed-thumbs/${safeId(photo.id)}.webp`
    return {
      ...photo,
      thumbnailUrl: fs.existsSync(path.join(SEED_THUMB_DIR, `${safeId(photo.id)}.webp`))
        ? thumbFile
        : photo.thumbnailUrl,
      storageKey: photo.storageKey || '',
      thumbnailKey: photo.thumbnailKey || '',
      tags: Array.isArray(photo.tags) ? photo.tags : [],
      exif: photo.exif || {},
      rating: Number(photo.rating ?? photo.exif?.Rating ?? 0) || 0,
      isLivePhoto: photo.isLivePhoto ? 1 : 0,
      hidden: false,
      albumIds: seedAlbums.filter((a) => (a.photoIds || []).includes(photo.id)).map((a) => a.id),
    }
  })

  db.albums = seedAlbums.map((album, index) => ({
    id: album.id,
    title: album.title,
    description: album.description || '',
    coverPhotoId: album.coverPhotoId || null,
    isHidden: Boolean(album.isHidden),
    passwordHash: null,
    position: index,
    createdAt: album.createdAt,
    updatedAt: album.updatedAt,
    photoIds: album.photoIds || [],
  }))

  db.albumPhotos = []
  for (const album of seedAlbums) {
    ;(album.photoIds || []).forEach((photoId, index) => {
      db.albumPhotos.push({ albumId: album.id, photoId, position: index })
    })
  }

  if (seedSettings?.data) {
    db.settings = structuredClone(seedSettings.data)
  }
  db.settings.app = { ...(db.settings.app || {}) }
  db.settings.app.avatarUrl = ''
  db.settings.app.socialLinks = db.settings.app.socialLinks || '[]'
  db.settings.app['appearance.homeHeaderLayout'] = 'topbar'

  // 管理员账号统一由 initStore() 里的 ensureAdmin() 创建：
  // 密码以数据库为准，代码里不再保留任何硬编码口令。
  db.users = []

  console.log(`[seed] imported ${db.photos.length} photos, ${db.albums.length} albums`)
  return db
}

export function listPhotos({ includeHidden = false } = {}) {
  const db = getDb()
  return db.photos
    .filter((p) => includeHidden || !p.hidden)
    .slice()
    .sort((a, b) => {
      const da = new Date(a.dateTaken || a.lastModified || 0).getTime()
      const dbb = new Date(b.dateTaken || b.lastModified || 0).getTime()
      return dbb - da
    })
}

export function findPhoto(id) {
  return getDb().photos.find((p) => p.id === id) || null
}

export function listAlbums() {
  const db = getDb()
  return db.albums
    .slice()
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((album) => {
      const photoIds = db.albumPhotos
        .filter((ap) => ap.albumId === album.id)
        .sort((a, b) => a.position - b.position)
        .map((ap) => ap.photoId)
      return { ...album, photoIds }
    })
}

export function findAlbum(id) {
  return listAlbums().find((a) => a.id === Number(id)) || null
}

// ---------------------------------------------------------------------------
// 公共读取：Turso 模式下直接分页查询，不把 photos 全量读进内存。
// ---------------------------------------------------------------------------

const PHOTO_SORT =
  "COALESCE(NULLIF(json_extract(data,'$.dateTaken'),''), NULLIF(json_extract(data,'$.lastModified'),'')) DESC, position ASC"

function parsePhotoRows(rows) {
  const list = []
  for (const row of rows || []) {
    try {
      list.push(JSON.parse(String(row.data)))
    } catch {}
  }
  return list
}

function photoFilter(includeHidden, query) {
  const clauses = ["collection='photos'"]
  const args = []
  if (!includeHidden) clauses.push("COALESCE(json_extract(data,'$.hidden'),0)=0")
  const keyword = String(query || '').trim().toLowerCase()
  if (keyword) {
    const like = `%${keyword}%`
    clauses.push(`(
      lower(COALESCE(json_extract(data,'$.title'),'')) LIKE ?
      OR lower(COALESCE(json_extract(data,'$.id'),'')) LIKE ?
      OR lower(COALESCE(json_extract(data,'$.description'),'')) LIKE ?
      OR EXISTS (
        SELECT 1 FROM json_each(COALESCE(json_extract(data,'$.tags'),'[]'))
        WHERE lower(value) LIKE ?
      )
    )`)
    args.push(like, like, like, like)
  }
  return { sql: clauses.join(' AND '), args }
}

function matchesKeyword(photo, keyword) {
  if (!keyword) return true
  const text = [photo.title, photo.id, photo.description, ...(photo.tags || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return text.includes(keyword)
}

export async function listPhotosPage({
  limit = 24,
  offset = 0,
  includeHidden = false,
  query = '',
} = {}) {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 24)))
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0))
  if (getDriver() === 'turso') {
    const filter = photoFilter(includeHidden, query)
    const rows = await queryRows(
      `SELECT data FROM records WHERE ${filter.sql}
       ORDER BY ${PHOTO_SORT} LIMIT ? OFFSET ?`,
      [...filter.args, safeLimit, safeOffset],
    )
    return parsePhotoRows(rows)
  }
  await ensureCollections(['photos'])
  const keyword = String(query || '').trim().toLowerCase()
  return listPhotos({ includeHidden })
    .filter((photo) => matchesKeyword(photo, keyword))
    .slice(safeOffset, safeOffset + safeLimit)
}

export async function countPhotos({ includeHidden = false, query = '' } = {}) {
  if (getDriver() === 'turso') {
    const filter = photoFilter(includeHidden, query)
    const rows = await queryRows(
      `SELECT COUNT(*) AS n FROM records WHERE ${filter.sql}`,
      filter.args,
    )
    return Number(rows?.[0]?.n) || 0
  }
  await ensureCollections(['photos'])
  const keyword = String(query || '').trim().toLowerCase()
  return listPhotos({ includeHidden }).filter((photo) => matchesKeyword(photo, keyword)).length
}

/** 按需取单张照片；公共详情页不再为了找一张图而加载整个 photos 集合。 */
export async function findPhotoAsync(id) {
  if (getDriver() === 'turso') {
    const rows = await queryRows(
      "SELECT data FROM records WHERE collection='photos' AND id = ? LIMIT 1",
      [String(id)],
    )
    if (!rows?.length) return null
    try {
      return JSON.parse(String(rows[0].data))
    } catch {
      return null
    }
  }
  await ensureCollections(['photos'])
  return findPhoto(id)
}

/** 相册和关联表通常远小于照片表，按需加载这两个集合即可完成相册页。 */
export async function listAlbumsAsync() {
  await ensureCollections(['albums', 'albumPhotos'])
  return listAlbums()
}

export async function findAlbumAsync(id) {
  const albums = await listAlbumsAsync()
  return albums.find((a) => a.id === Number(id)) || null
}

/** 相册列表卡片只需要每个相册前 3 张照片做封面，不需要整站照片。 */
export async function listAlbumsWithCovers() {
  const albums = await listAlbumsAsync()
  if (getDriver() === 'turso') {
    for (const album of albums) {
      const ids = (album.photoIds || []).slice(0, 3)
      if (!ids.length) {
        album.covers = []
        continue
      }
      const rows = await queryRows(
        `SELECT data FROM records
         WHERE collection='photos' AND id IN (${ids.map(() => '?').join(',')})`,
        ids,
      )
      const byId = new Map()
      for (const row of rows || []) {
        try {
          const photo = JSON.parse(String(row.data))
          if (!photo.hidden) byId.set(String(photo.id), photo)
        } catch {}
      }
      album.covers = ids.map((id) => byId.get(String(id))).filter(Boolean)
    }
    return albums
  }

  // 本地 JSON 模式本身是全量解析，直接从缓存里取即可。
  await ensureCollections(['photos'])
  const byId = new Map(getDb().photos.filter((p) => !p.hidden).map((p) => [String(p.id), p]))
  for (const album of albums) {
    album.covers = (album.photoIds || [])
      .slice(0, 3)
      .map((id) => byId.get(String(id)))
      .filter(Boolean)
  }
  return albums
}

/** 单张照片的表态；只加载 reactions 集合，不触碰 photos。 */
export async function reactionsForPhoto(photoId) {
  await ensureCollections(['reactions'])
  return getDb().reactions.filter((r) => r.photoId === photoId)
}

/** 地图/地球页：只取带经纬度的照片，避免把无坐标照片也塞进内存和网络。 */
export async function listGeoPhotos({ limit = 5000 } = {}) {
  const safeLimit = Math.max(1, Math.min(5000, Math.floor(Number(limit) || 5000)))
  if (getDriver() === 'turso') {
    const rows = await queryRows(
      `SELECT data FROM records
       WHERE collection='photos'
         AND COALESCE(json_extract(data,'$.hidden'),0)=0
         AND json_extract(data,'$.latitude') IS NOT NULL
         AND json_extract(data,'$.longitude') IS NOT NULL
       ORDER BY ${PHOTO_SORT} LIMIT ?`,
      [safeLimit],
    )
    return parsePhotoRows(rows)
  }
  await ensureCollections(['photos'])
  return listPhotos()
    .filter((photo) => typeof photo.latitude === 'number' && typeof photo.longitude === 'number')
    .slice(0, safeLimit)
}

/** 相册详情：只查这个相册的照片，不再为了一个相册加载整站照片。 */
export async function listAlbumPhotos(albumId) {
  const album = await findAlbumAsync(albumId)
  if (!album) return null
  const ids = album.photoIds || []
  if (!ids.length) return { album, photos: [] }

  let rows = []
  if (getDriver() === 'turso') {
    // SQLite 的变量上限有限，按 200 一组查询。
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200)
      const found = await queryRows(
        `SELECT data FROM records
         WHERE collection='photos' AND id IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      )
      rows.push(...(found || []))
    }
  } else {
    await ensureCollections(['photos'])
    const byId = new Map(getDb().photos.map((photo) => [String(photo.id), photo]))
    return {
      album,
      photos: ids
        .map((id) => byId.get(String(id)))
        .filter((photo) => photo && !photo.hidden),
    }
  }

  const byId = new Map()
  for (const row of rows) {
    try {
      const photo = JSON.parse(String(row.data))
      if (!photo.hidden) byId.set(String(photo.id), photo)
    } catch {}
  }
  return {
    album,
    photos: ids.map((id) => byId.get(String(id))).filter(Boolean),
  }
}

export function newPhotoId(filename) {
  const base = path
    .basename(filename, path.extname(filename))
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  const suffix = crypto.randomBytes(3).toString('hex')
  return `${base || 'photo'}-${Date.now().toString(36)}-${suffix}`
}

export function randomId(length = 16) {
  return crypto.randomBytes(length).toString('hex')
}

export function addPhoto(photo) {
  const db = getDb()
  db.photos.unshift(photo)
  saveDb()
  return photo
}

export function updatePhoto(id, patch) {
  const db = getDb()
  const index = db.photos.findIndex((p) => p.id === id)
  if (index === -1) return null
  db.photos[index] = { ...db.photos[index], ...patch }
  saveDb()
  return db.photos[index]
}

export function moveToTrash(id) {
  const db = getDb()
  const index = db.photos.findIndex((p) => p.id === id)
  if (index === -1) return null
  const [photo] = db.photos.splice(index, 1)
  db.trash.unshift({ ...photo, deletedAt: new Date().toISOString() })
  db.albumPhotos = db.albumPhotos.filter((ap) => ap.photoId !== id)
  for (const album of db.albums) {
    if (album.coverPhotoId === id) {
      const next = db.albumPhotos.find((ap) => ap.albumId === album.id)
      album.coverPhotoId = next ? next.photoId : null
    }
  }
  saveDb()
  return photo
}

export function restorePhoto(id) {
  const db = getDb()
  const index = db.trash.findIndex((p) => p.id === id)
  if (index === -1) return null
  const [photo] = db.trash.splice(index, 1)
  delete photo.deletedAt
  db.photos.unshift(photo)
  saveDb()
  return photo
}

export function purgePhoto(id) {
  const db = getDb()
  const index = db.trash.findIndex((p) => p.id === id)
  if (index === -1) return null
  const [photo] = db.trash.splice(index, 1)
  saveDb()
  return photo
}

export function getSettings() {
  return getDb().settings
}

export function publicSettings() {
  const settings = getSettings()
  return {
    analytics: settings.analytics || {},
    app: settings.app || {},
    location: settings.location || {},
    map: settings.map || {},
    privacy: settings.privacy || {},
    system: settings.system || {},
  }
}

export function saveSettings(payload) {
  const db = getDb()
  for (const [namespace, values] of Object.entries(payload || {})) {
    if (!values || typeof values !== 'object') continue
    db.settings[namespace] = { ...(db.settings[namespace] || {}), ...values }
  }
  saveDb()
  return publicSettings()
}

export function stats() {
  const db = getDb()
  const storageBytes = db.photos.reduce((sum, p) => sum + (Number(p.fileSize) || 0), 0)
  return {
    photos: db.photos.length,
    albums: db.albums.length,
    hidden: db.photos.filter((p) => p.hidden).length,
    trash: db.trash.length,
    tags: [...new Set(db.photos.flatMap((p) => p.tags || []))],
    storageBytes,
  }
}

/**
 * 统计页的按需版本：
 * - Turso：全部用 SQL 聚合，不再把 photos 全表读进内存；
 * - 本地 JSON：格式限制仍然要读文件，但只在打开统计页时发生。
 */
export async function statsAsync() {
  if (getDriver() !== 'turso') {
    await ensureAllCollections()
    const db = getDb()
    return {
      ...stats(),
      recentPhotos: listPhotos({ includeHidden: true }).slice(0, 8),
      albumSummary: listAlbums().map((album) => ({
        id: album.id,
        title: album.title,
        count: album.photoIds.length,
        coverPhotoId: album.coverPhotoId,
      })),
      cameras: [...new Set(listPhotos({ includeHidden: true }).map((p) => p.exif?.Model).filter(Boolean))],
    }
  }

  const [aggRows, trashRows, albumRows, recentRows, tagRows, cameraRows] = await Promise.all([
    queryRows(
      `SELECT
         COUNT(*) AS n,
         SUM(CASE WHEN COALESCE(json_extract(data,'$.hidden'),0)=1 THEN 1 ELSE 0 END) AS hidden,
         SUM(COALESCE(json_extract(data,'$.fileSize'),0)) AS bytes
       FROM records WHERE collection='photos'`,
    ),
    queryRows("SELECT COUNT(*) AS n FROM records WHERE collection='trash'"),
    queryRows("SELECT data FROM records WHERE collection='albums' ORDER BY position"),
    queryRows(
      `SELECT data FROM records WHERE collection='photos'
       ORDER BY ${PHOTO_SORT} LIMIT 8`,
    ),
    queryRows(
      `SELECT DISTINCT CAST(value AS TEXT) AS tag
       FROM records, json_each(COALESCE(json_extract(records.data,'$.tags'),'[]'))
       WHERE records.collection='photos' AND value IS NOT NULL AND value <> ''
       ORDER BY tag LIMIT 200`,
    ),
    queryRows(
      `SELECT DISTINCT json_extract(data,'$.exif.Model') AS model
       FROM records WHERE collection='photos'
         AND json_extract(data,'$.exif.Model') IS NOT NULL
       LIMIT 100`,
    ),
  ])

  const agg = aggRows?.[0] || {}
  const albums = (albumRows || [])
    .map((row) => {
      try {
        return JSON.parse(String(row.data))
      } catch {
        return null
      }
    })
    .filter(Boolean)

  return {
    photos: Number(agg.n) || 0,
    albums: albums.length,
    hidden: Number(agg.hidden) || 0,
    trash: Number(trashRows?.[0]?.n) || 0,
    tags: (tagRows || []).map((row) => String(row.tag)),
    storageBytes: Number(agg.bytes) || 0,
    recentPhotos: parsePhotoRows(recentRows),
    albumSummary: albums.map((album) => ({
      id: album.id,
      title: album.title,
      count: (album.photoIds || []).length,
      coverPhotoId: album.coverPhotoId,
    })),
    cameras: (cameraRows || []).map((row) => String(row.model)),
  }
}
