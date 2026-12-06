// ---------------------------------------------------------------------------
// 备份当前数据库（Turso 或本地 data/db.json）到 backups/ 下的 JSON 快照。
//
// 用法：
//   npm run backup
//
// 说明：
// - 只备份数据库记录，不包含七牛/本地图片对象；图片请用七牛控制台或对象存储
//   的版本/生命周期功能单独备份。
// - 快照里包含一个 storageKeys 清单，方便核对图片对象是否齐全。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomicWriteJson, getDriver, initDb, loadDb } from '../server/db.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function main() {
  const driver = await initDb()
  if (driver !== 'turso' && driver !== 'json') {
    throw new Error(`不支持的数据库驱动：${driver}`)
  }
  const db = await loadDb()
  const storageKeys = new Set()
  for (const photo of db.photos || []) {
    if (photo.storageKey) storageKeys.add(photo.storageKey)
    if (photo.thumbnailKey) storageKeys.add(photo.thumbnailKey)
  }
  for (const user of db.users || []) {
    if (user.avatarKey) storageKeys.add(user.avatarKey)
  }

  const dir = path.join(ROOT, 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = path.join(dir, `memora-${stamp}.json`)
  atomicWriteJson(file, {
    ...db,
    backup: {
      createdAt: new Date().toISOString(),
      driver,
      counts: {
        users: db.users?.length || 0,
        photos: db.photos?.length || 0,
        albums: db.albums?.length || 0,
        albumPhotos: db.albumPhotos?.length || 0,
        reactions: db.reactions?.length || 0,
        trash: db.trash?.length || 0,
      },
      storageKeys: [...storageKeys].sort(),
    },
  })
  console.log(`[backup] 已写入 ${path.relative(ROOT, file)}`)
  console.log(
    `[backup] 照片 ${db.photos?.length || 0} / 相册 ${db.albums?.length || 0} / ` +
      `图片对象清单 ${storageKeys.size} 个`,
  )
}

main().catch((err) => {
  console.error('[backup] 失败:', err.message)
  process.exit(1)
})
