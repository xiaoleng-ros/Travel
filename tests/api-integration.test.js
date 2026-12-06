import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function waitForHealth(baseUrl, child) {
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('服务进程提前退出')
    try {
      const res = await fetch(`${baseUrl}/api/health`)
      if (res.ok) return
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('等待服务启动超时')
}

test('API：分页、鉴权、上传和并发表态', { timeout: 120000 }, async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memora-api-'))
  // 测试自带的种子数据：不依赖本地 data/seed，避免把私人照片带进测试或 CI。
  const seedDir = path.join(dataDir, 'seed')
  fs.mkdirSync(seedDir, { recursive: true })
  const seedPhotos = Array.from({ length: 4 }, (_, index) => ({
    id: `test-photo-${index + 1}`,
    title: `Test Photo ${index + 1}`,
    description: 'integration fixture',
    width: 100,
    height: 100,
    aspectRatio: 1,
    dateTaken: '2026-01-01T00:00:00Z',
    storageKey: '',
    thumbnailKey: '',
    fileSize: 1024,
    lastModified: '2026-01-01T00:00:00Z',
    originalUrl: '',
    thumbnailUrl: '',
    tags: ['test'],
    exif: { Make: 'Test', Model: 'TestCam' },
    latitude: 31.2 + index,
    longitude: 121.5 + index,
    country: 'Test',
    city: 'Test',
    locationName: 'Test Location',
    isLivePhoto: 0,
  }))
  fs.writeFileSync(path.join(seedDir, 'photos.json'), JSON.stringify(seedPhotos))
  fs.writeFileSync(
    path.join(seedDir, 'albums.json'),
    JSON.stringify([
      {
        id: 1,
        title: 'Test Album',
        description: 'integration fixture',
        coverPhotoId: seedPhotos[0].id,
        photoIds: seedPhotos.map((photo) => photo.id),
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        isHidden: false,
      },
    ]),
  )
  fs.writeFileSync(path.join(seedDir, 'settings.json'), JSON.stringify({}))
  const port = await freePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      MEMORA_LISTEN: '1',
      PORT: String(port),
      MEMORA_DATA_DIR: dataDir,
      MEMORA_SEED_DIR: seedDir,
      MEMORA_UPLOAD_DIR: path.join(dataDir, 'uploads'),
      ADMIN_EMAIL: 'admin@memora.local',
      ADMIN_PASSWORD: 'test-admin-pass-123',
      JWT_SECRET: 'test-jwt-secret',
      TURSO_DATABASE_URL: '',
      TURSO_AUTH_TOKEN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout.on('data', (chunk) => (logs += chunk))
  child.stderr.on('data', (chunk) => (logs += chunk))

  let uploadedId = null
  try {
    await waitForHealth(baseUrl, child)

    // 公共分页：只返回一页，但总数通过响应头返回
    const pageRes = await fetch(`${baseUrl}/api/photos?limit=2&offset=0`)
    assert.equal(pageRes.status, 200)
    const page = await pageRes.json()
    assert.equal(Array.isArray(page), true)
    assert.equal(page.length, 2)
    assert.ok(Number(pageRes.headers.get('x-total-count')) > 2)

    // 地图接口只返回带坐标的照片
    const geoRes = await fetch(`${baseUrl}/api/photos/geotagged?limit=10`)
    assert.equal(geoRes.status, 200)
    const geo = await geoRes.json()
    assert.ok(geo.length > 0)
    assert.ok(geo.every((photo) => typeof photo.latitude === 'number' && typeof photo.longitude === 'number'))

    // 相册列表带封面；相册详情只返回该相册的照片
    const albumsRes = await fetch(`${baseUrl}/api/albums`)
    assert.equal(albumsRes.status, 200)
    const albums = await albumsRes.json()
    assert.ok(albums.length > 0)
    assert.ok(Array.isArray(albums[0].covers))
    const firstAlbum = albums.find((album) => album.photoIds.length > 0)
    assert.ok(firstAlbum)
    const albumPhotosRes = await fetch(`${baseUrl}/api/albums/${firstAlbum.id}/photos`)
    assert.equal(albumPhotosRes.status, 200)
    const albumDetail = await albumPhotosRes.json()
    assert.ok(albumDetail.photos.length > 0)

    // 未登录不能访问管理端
    assert.equal((await fetch(`${baseUrl}/api/admin/stats`)).status, 401)

    // 登录后拿到会话 Cookie
    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@memora.local', password: 'test-admin-pass-123' }),
    })
    assert.equal(loginRes.status, 200)
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0]
    assert.match(cookie, /memora_session=/)

    const statsRes = await fetch(`${baseUrl}/api/admin/stats`, { headers: { Cookie: cookie } })
    assert.equal(statsRes.status, 200)

    // 管理端分页 + 服务端搜索：搜索结果必须来自服务端过滤，而不是前端全量筛选
    const keyword = page[0].title || page[0].id
    const searchRes = await fetch(
      `${baseUrl}/api/photos?limit=1&offset=0&q=${encodeURIComponent(keyword)}`,
      { headers: { Cookie: cookie } },
    )
    assert.equal(searchRes.status, 200)
    const searched = await searchRes.json()
    assert.equal(searched.length, 1)
    assert.ok(Number(searchRes.headers.get('x-total-count')) >= 1)

    // 上传一张 1x1 PNG，验证 multer + sharp + 入库链路
    const form = new FormData()
    form.append('files', new Blob([PNG], { type: 'image/png' }), `test-${Date.now()}.png`)
    form.append('lastModified', JSON.stringify([Date.now()]))
    const uploadRes = await fetch(`${baseUrl}/api/admin/upload`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form,
    })
    assert.equal(uploadRes.status, 200)
    const uploaded = await uploadRes.json()
    assert.equal(uploaded.photos.length, 1)
    uploadedId = uploaded.photos[0].id

    // 未登录不能修改照片；登录后可以修改
    const patchBody = JSON.stringify({ title: 'integration-test' })
    const noAuthPatch = await fetch(`${baseUrl}/api/admin/photos/${uploadedId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: patchBody,
    })
    assert.equal(noAuthPatch.status, 401)
    const patchRes = await fetch(`${baseUrl}/api/admin/photos/${uploadedId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: patchBody,
    })
    assert.equal(patchRes.status, 200)

    // 并发表态：串行化写入不应崩溃，两个请求都应成功
    const react = (fingerprint) =>
      fetch(`${baseUrl}/api/photos/${uploadedId}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'like', fingerprint }),
      })
    const reactions = await Promise.all([react('fp-a'), react('fp-b')])
    assert.deepEqual(
      reactions.map((res) => res.status),
      [200, 200],
    )

    // 清理上传的测试照片（先移入回收站再彻底删除对象）
    await new Promise((resolve) => setTimeout(resolve, 300))
    await fetch(`${baseUrl}/api/admin/photos/${uploadedId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    })
    await fetch(`${baseUrl}/api/admin/photos/${uploadedId}/purge`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    })
  } catch (err) {
    err.message += `\n--- server logs ---\n${logs}`
    throw err
  } finally {
    child.kill()
    await new Promise((resolve) => child.once('exit', resolve))
    fs.rmSync(dataDir, { recursive: true, force: true })
    if (uploadedId) {
      const uploads = path.join(ROOT, 'public', 'uploads')
      for (const name of fs.existsSync(uploads) ? fs.readdirSync(uploads) : []) {
        if (name.startsWith(`${uploadedId}.`)) {
          fs.rmSync(path.join(uploads, name), { force: true })
        }
      }
      fs.rmSync(path.join(uploads, 'thumbs', `${uploadedId}.webp`), { force: true })
    }
  }
})
