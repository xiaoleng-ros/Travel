// ---------------------------------------------------------------------------
// 从 backups/*.json 恢复数据库。
//
// 用法：
//   npm run restore -- backups/memora-xxx.json
//   npm run restore -- backups/memora-xxx.json --force
//
// 说明：
// - Turso 目标库已有数据时默认拒绝；--force 会全量覆盖 records/settings/meta。
// - 只恢复数据库记录，不恢复七牛/本地图片对象。
// - 恢复前建议先跑一次 npm run backup。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { initDb, replaceAll } from '../server/db.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const fileArg = args.find((arg) => !arg.startsWith('--'))
const force = args.includes('--force')

async function main() {
  if (!fileArg) {
    console.error('用法：npm run restore -- backups/memora-xxx.json [--force]')
    process.exit(1)
  }
  const file = path.isAbsolute(fileArg) ? fileArg : path.resolve(ROOT, fileArg)
  if (!fs.existsSync(file)) {
    console.error(`找不到备份文件：${file}`)
    process.exit(1)
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  const db = {
    users: raw.users || [],
    photos: raw.photos || [],
    albums: raw.albums || [],
    albumPhotos: raw.albumPhotos || [],
    settings: raw.settings || {},
    reactions: raw.reactions || [],
    trash: raw.trash || [],
    createdAt: raw.createdAt || new Date().toISOString(),
  }

  const driver = await initDb()
  if (driver !== 'turso') {
    console.error('当前不是 Turso 模式，已中止（避免误写本地 db.json）。')
    console.error('如需恢复本地数据，直接替换 data/db.json 即可。')
    process.exit(1)
  }

  const { createClient } = await import('@libsql/client')
  const probe = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  })
  const existing = await probe.execute('SELECT COUNT(*) AS n FROM records')
  const count = Number(existing.rows[0]?.n) || 0
  if (count > 0 && !force) {
    console.error(`目标库已有 ${count} 条记录。确认覆盖请加 --force。`)
    process.exit(1)
  }

  await replaceAll(db)
  console.log(
    `[restore] 完成：照片 ${db.photos.length} / 相册 ${db.albums.length} / ` +
      `用户 ${db.users.length}`,
  )
  console.log('[restore] 注意：图片对象不在备份内，请确认七牛/本地图片仍然存在。')
}

main().catch((err) => {
  console.error('[restore] 失败:', err.message)
  process.exit(1)
})
