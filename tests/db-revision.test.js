import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function emptyDb() {
  return {
    users: [],
    photos: [],
    albums: [],
    albumPhotos: [],
    settings: {},
    reactions: [],
    trash: [],
    createdAt: new Date().toISOString(),
  }
}

test('Turso 修订号：两个实例先后写入时，后写实例进入只读，避免覆盖', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memora-revision-'))
  const previousDataDir = process.env.MEMORA_DATA_DIR
  process.env.MEMORA_DATA_DIR = dir
  const url = pathToFileURL(path.join(dir, 'test.db')).href
  try {
    // 用 query 参数拿到两份独立的模块状态，模拟两个 EdgeOne 实例。
    const a = await import(`../server/db.js?instance=a-${Date.now()}`)
    const b = await import(`../server/db.js?instance=b-${Date.now()}`)

    assert.equal(await a.initDb({ url, token: '' }), 'turso')
    assert.equal(await b.initDb({ url, token: '' }), 'turso')

    const dbA = await a.loadDb()
    const dbB = await b.loadDb()

    dbA.photos.push({ id: 'a', title: 'A' })
    await a.flushDb(dbA)
    assert.equal(a.isReadOnly(), false)

    dbB.photos.push({ id: 'b', title: 'B' })
    await b.flushDb(dbB)
    assert.equal(b.isReadOnly(), true)
    assert.match(b.getDbStatus().degradedReason || '', /其他实例已写入/)

    // 数据库里只保留先写入的 A，B 没有覆盖它。
    const check = await import(`../server/db.js?instance=check-${Date.now()}`)
    await check.initDb({ url, token: '' })
    const rows = await check.queryRows("SELECT id FROM records WHERE collection='photos'")
    assert.deepEqual(rows.map((row) => String(row.id)), ['a'])
    a.closeDb()
    b.closeDb()
    check.closeDb()
  } finally {
    if (previousDataDir === undefined) delete process.env.MEMORA_DATA_DIR
    else process.env.MEMORA_DATA_DIR = previousDataDir
    // Windows 上 libSQL 的文件句柄可能延迟释放，重试几次再清理。
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
  }
})
