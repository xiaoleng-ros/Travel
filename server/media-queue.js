// ---------------------------------------------------------------------------
// 轻量媒体队列：把缩略图生成从上传请求链路里挪出去。
//
// 说明：
// - 本地模式才有磁盘，所以队列只处理本地原图；七牛模式直接用 pfop 异步处理。
// - 队列是进程内的，适合单实例/自托管；EdgeOne 无持久盘，生产不会走本地链路。
// - 任务失败只记录日志，不影响已经入库的照片（前端会继续回退原图）。
// ---------------------------------------------------------------------------
import fs from 'node:fs'
import { saveDb, updatePhoto } from './store.js'

const QUEUE = []
let active = 0
const MAX_CONCURRENCY = 1

export function enqueueThumbnail({ photoId, originalPath, thumbPath, thumbKey, width = 640 }) {
  if (!photoId || !originalPath || !thumbPath || !thumbKey) return
  QUEUE.push({ photoId, originalPath, thumbPath, thumbKey, width })
  setImmediate(runNext)
}

export function mediaQueueStatus() {
  return { pending: QUEUE.length, active }
}

function runNext() {
  while (active < MAX_CONCURRENCY && QUEUE.length) {
    const job = QUEUE.shift()
    active++
    generate(job)
      .catch((err) => console.warn('[media] 缩略图生成失败:', job.photoId, err.message))
      .finally(() => {
        active--
        if (QUEUE.length) setImmediate(runNext)
      })
  }
}

async function generate({ photoId, originalPath, thumbPath, thumbKey, width }) {
  if (!fs.existsSync(originalPath)) return
  // 关键：sharp 是原生模块，不能在模块顶层静态导入。
  // EdgeOne 等 Serverless 运行时没有对应平台二进制，静态导入会让函数冷启动直接
  // 崩溃（表现为所有 /api 请求 502）。七牛模式下也不会走到这里，按需加载即可。
  const sharp = (await import('sharp')).default
  await sharp(originalPath)
    .rotate()
    .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(thumbPath)

  // 更新内存记录并触发一次立即写回；照片已被删除时 updatePhoto 返回 null。
  const updated = updatePhoto(photoId, {
    thumbnailKey: thumbKey,
    thumbnailUrl: `/${thumbKey}`,
  })
  if (updated) saveDb(true)
}
