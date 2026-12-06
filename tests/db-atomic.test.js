import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atomicWriteJson } from '../server/db.js'

test('atomicWriteJson 写入后 JSON 可解析，并保留上一版 .bak', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memora-atomic-'))
  const file = path.join(dir, 'db.json')
  try {
    atomicWriteJson(file, { version: 1, photos: [] })
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, 1)

    atomicWriteJson(file, { version: 2, photos: [{ id: 'a' }] })
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, 2)
    assert.equal(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')).version, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('atomicWriteJson 并发写入不会留下半个 JSON 或临时文件', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memora-atomic-concurrent-'))
  const file = path.join(dir, 'db.json')
  try {
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        Promise.resolve().then(() =>
          atomicWriteJson(file, { index, payload: 'x'.repeat(5000) }),
        ),
      ),
    )
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(typeof parsed.index, 'number')
    const leftovers = fs.readdirSync(dir).filter((name) => name.includes('.tmp-'))
    assert.deepEqual(leftovers, [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('配置了 Turso 但连接失败时进入只读降级，不写本地 db.json', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memora-readonly-'))
  const previous = {
    dataDir: process.env.MEMORA_DATA_DIR,
    url: process.env.TURSO_DATABASE_URL,
    token: process.env.TURSO_AUTH_TOKEN,
  }
  try {
    process.env.MEMORA_DATA_DIR = dir
    process.env.TURSO_DATABASE_URL = 'libsql://127.0.0.1:1'
    process.env.TURSO_AUTH_TOKEN = ''

    // 用 query 参数绕开模块缓存，拿到一份全新的 db 模块。
    const db = await import(`../server/db.js?readonly=${Date.now()}`)
    await db.initDb()
    assert.equal(db.isReadOnly(), true)
    assert.match(db.getDbStatus().degradedReason || '', /Turso 连接失败/)

    await db.flushDb({ users: [], photos: [] })
    assert.equal(fs.existsSync(path.join(dir, 'db.json')), false)
  } finally {
    if (previous.dataDir === undefined) delete process.env.MEMORA_DATA_DIR
    else process.env.MEMORA_DATA_DIR = previous.dataDir
    if (previous.url === undefined) delete process.env.TURSO_DATABASE_URL
    else process.env.TURSO_DATABASE_URL = previous.url
    if (previous.token === undefined) delete process.env.TURSO_AUTH_TOKEN
    else process.env.TURSO_AUTH_TOKEN = previous.token
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
