// ---------------------------------------------------------------------------
// 构建后清理：public/uploads 和 public/seed-thumbs 都是本地测试资源，
// Vite 会把 public/ 整个复制进 dist/，如果不清理，本地测试图片会被当成
// 静态资源发布到 EdgeOne。生产图片走七牛/对象存储，不需要把这些目录打包。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targets = [
  path.join(ROOT, 'dist', 'uploads'),
  path.join(ROOT, 'dist', 'seed-thumbs'),
]

for (const target of targets) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true })
    console.log(`[build] 已从 dist 移除本地测试资源目录: ${path.relative(ROOT, target)}`)
  }
}
