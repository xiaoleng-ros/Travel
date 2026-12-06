# Memora · 清羽相册

个人旅行相册。React 19 + Vite 6 前端，Express 4 后端，数据可存 Turso（libSQL），
图片可存七牛云 Kodo。

## 本地开发

```bash
npm install
cp .env.example .env      # 不填任何凭据也能跑：自动用 data/db.json + public/uploads
npm run dev               # API :3001 + Web :5173
```

打开 http://127.0.0.1:5173/ ，后台在 http://127.0.0.1:5173/admin 。

### 管理员账号

密码不写在文档或代码里，**以数据库为准**：

- 数据库里已有管理员：直接用它在后台登录，后台「账户」页可改邮箱和密码；重启不会用环境变量覆盖。
- 数据库为空（首次初始化）：
  - 在 `.env` 里设置 `ADMIN_PASSWORD` 即用它作为初始密码；
  - 留空则生成一个随机强密码，**只在首次启动的控制台打印一次**，登录后请立即到「账户」页修改。该密码不会写入任何文件。
- 生产环境首次部署（库内没有管理员）必须设置 `ADMIN_PASSWORD`，否则启动会报错退出，避免出现无人知晓的随机密码。

## 数据存储

两种模式，由 `.env` 决定，**未配置时自动退回本地**：

| 模式 | 触发条件 | 位置 |
| --- | --- | --- |
| 本地 | 不填 `TURSO_DATABASE_URL` | `data/db.json` |
| Turso | 填了 `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` | 远程 libSQL |

启动时只加载 `users` 和 `settings`，照片、相册、回收站等集合在第一次真正访问时按需加载；
公共照片列表走数据库分页（`?limit=&offset=` + `X-Total-Count`），不会把整库读进内存。
管理端照片页同样是下滑自动加载（每批 24 张）+ 服务端搜索，不使用翻页按钮；
相册列表只取每个相册前 3 张封面，统计页在 Turso 模式下用 SQL 聚合，不加载照片全表。

- 本地 JSON 写入采用「临时文件 + fsync + rename」原子替换，并保留 `data/db.json.bak`。
- 配置了 Turso 但连接失败时，服务进入**只读降级模式**：允许浏览和登录，拒绝写操作，`/api/health` 返回 `status: degraded`，不会偷偷写本地 `db.json` 造成双写分叉。
- 可用 `MEMORA_DATA_DIR` 指定独立数据目录（测试或多实例部署）。

Turso 模式下首次启动若远端为空，会自动把 `data/db.json` 导入一次。
也可以手动迁移：

```bash
npm run migrate            # 目标库有数据时拒绝执行
npm run migrate -- --force # 强制覆盖
```

## 图片存储

同样两种模式：

| 模式 | 触发条件 | 说明 |
| --- | --- | --- |
| 本地 | `QINIU_*` 未配全 | 存 `public/uploads/`；HEIC/HEIF 转 JPEG，缩略图在响应后异步生成 640px WebP |
| 七牛 | `QINIU_ACCESS_KEY` / `SECRET_KEY` / `BUCKET` / `DOMAIN` 都填了 | 浏览器直传七牛，缩略图用 pfop 生成独立对象 |

存储层通过 `server/storage.js` 的适配器注册表统一：内置 `local` / `qiniu`，后续接 S3、R2
只需实现同样的 `saveOriginal / createUploadTarget / probe / createThumbnail / remove`
接口并注册，业务路由不需要改。也可以用 `STORAGE_DRIVER=local|qiniu` 显式指定驱动。

> 七牛空间在**亚太-新加坡（as0）** 时，上传域名必须用 `QINIU_UPLOAD_HOST=https://upload-as0.qiniup.com`，
> 默认的 `upload.qiniup.com` 会返回 `incorrect region`。

> **缩略图不使用 URL query**（`?imageView2/...`）。自定义域名的 CDN 若开启了「过滤参数」，
> 缓存键不包含 query，同一个 key 的不同处理参数会互相污染（实测 `?attname=` 返回 `?imageInfo` 的 JSON）。
> 因此上传完成后由服务端调 pfop 把缩略图落成 `thumbs/<name>.webp` 真实对象，宽高则由 `server/image-size.js` 解析文件头得到。


七牛模式下上传流程：

1. 前端 `GET /api/admin/upload/mode` 得知当前是 `qiniu`
2. `POST /api/admin/upload/token` 拿到上传凭证（含 key、token、uploadUrl）
3. 浏览器把文件直接 PUT/POST 到七牛（**不经过函数**，绕开 6 MB 请求体限制）
4. `POST /api/admin/upload/complete` 由服务端 probe 宽高与 EXIF 后落库

## 头像

后台「账户」页可以上传头像，走的是和照片一样的两种模式，但**独立于照片集合**：

| 接口 | 说明 |
| --- | --- |
| `GET /api/profile/avatar/mode` | 返回 `provider`（`qiniu` / `local`）与 8MB 上限 |
| `POST /api/profile/avatar/token` | 七牛模式：签发只允许写 `…/avatars/u<id>-<时间戳>.webp` 的上传凭证 |
| `POST /api/profile/avatar/complete` | 七牛模式：校验 key 属于当前用户后写库 |
| `POST /api/profile/avatar` | 本地模式：multer 收文件，sharp 裁成 512×512 WebP |
| `DELETE /api/profile/avatar` | 删除头像，`users[].avatar` 与 `settings.app.avatarUrl` 都置空 |

要点：

- 前端先用 canvas 居中裁成 512px 方形再上传，所以七牛链路不需要跑 pfop。
- 写库时同时更新 `users[].avatar` 与 `settings.app.avatarUrl` —— 后者决定**未登录访客**在首页/登录页看到的头像。
- **没有默认头像**：没上传就是空字符串，前端只渲染一个空白圆环，不放任何占位图，也不显示首字母。
- 换头像会删除上一张自己生成的对象；外部链接、以及「设置」里手填的品牌图不会被删。
- `complete` 只接受 `avatarKeyPrefix(user.id)` 开头的 key，避免借这个接口覆盖照片对象。
- 七牛 CDN 开了 Referer 防盗链时，本地 `localhost` 会拿到 403（七牛返回 HTML，浏览器按 ORB 拦掉）。所以所有头像 `<img>` 都带 `referrerPolicy="no-referrer"`，不发送 Referer 即可正常加载。
- Referer 白名单里要同时放行 `portal.qiniu.com`，否则**七牛控制台的文件详情预览**会显示「预览失败」（控制台也是从 `portal.qiniu.com` 取图）。
- `complete` 用七牛 rs 管理接口的 `stat`（约 0.4s）确认对象存在，不从 CDN 拉字节。CDN 回源慢的时候，`.stat` 这条路径能把整个上传从 30 秒级压到 1 秒内。
- 前端直传七牛时 `XMLHttpRequest.withCredentials` 必须是 `false`：七牛 CORS 返回 `Access-Control-Allow-Origin: *`，带凭证的请求会被浏览器直接挡掉。

## 部署到 EdgeOne

仓库已带 `edgeone.json` 与 `cloud-functions/[[default]].js`：

- 静态产物由 `npm run build` 生成到 `dist/`，EdgeOne Pages 的 CDN 直接托管
- 其余请求（含 `/api/*`）落到 Cloud Functions 里的 Express 实例

部署前在 EdgeOne 控制台配置环境变量：

```
TURSO_DATABASE_URL
TURSO_AUTH_TOKEN
QINIU_ACCESS_KEY
QINIU_SECRET_KEY
QINIU_BUCKET
QINIU_DOMAIN
JWT_SECRET
# 仅当目标库里没有任何管理员时才需要；库内已有管理员则无需配置，也不应配置
ADMIN_EMAIL
ADMIN_PASSWORD
```

> 生产首次部署必须设置 `ADMIN_PASSWORD`（库内没有管理员时）。密码以数据库为准，
> 不要在任何文档、脚本或聊天记录里明文保存它。

注意：EdgeOne Cloud Functions 没有持久磁盘，**必须**配置 Turso + 七牛，
否则数据与图片都无处可存。

多实例写入通过 Turso 的 `meta.revision` 做乐观锁：如果另一个函数实例已经先写过数据，
本次写入会被取消并进入只读模式，`/api/health` 返回 `status: degraded` 和冲突原因，
避免两个内存快照互相覆盖。遇到这种情况重启/重新部署当前实例即可。

## 备份与恢复

只备份数据库记录，不包含七牛/本地图片对象：

```bash
# 备份到 backups/memora-<时间>.json
npm run backup

# 恢复（Turso 已有数据时默认拒绝；--force 会全量覆盖）
npm run restore -- backups/memora-xxxx.json --force
```

备份文件里附带 `storageKeys` 清单，可用来核对七牛对象是否齐全；图片本身请在七牛控制台
开启版本管理或定期同步到另一个 Bucket。

## 目录

```
server/index.js       Express 路由
server/store.js       业务层（启动只加载用户/设置，其余集合按需加载）
server/db.js          持久层（Turso / db.json 双驱动，原子写 + 只读降级）
server/storage.js     图片存储适配器（本地 / 七牛，可扩展 S3、R2）
server/media-queue.js 本地缩略图异步队列
scripts/              迁移与验证脚本
cloud-functions/      EdgeOne 函数入口
tests/                node:test 单元与 API 集成测试
```

## 开源协议

Travel 使用 **MIT** 许可证，完整文本见 [LICENSE](LICENSE)。

参考项目与上游授权：

- **Album**（<https://github.com/qingyu-org/Album>）：MIT，Copyright (c) 2025 Timothy Yin。
- **ChronoFrame**（Album 的上游）：当前版本 **AGPL-3.0-only**；`packages/contracts`、
  `packages/webgl-image` 为 MIT；许可证切换前的历史版本（commit `79db805` 及更早）仍为 MIT。

Travel 是独立的 JavaScript 实现，没有包含 ChronoFrame 的 Go 源码。若你从 Album 或
ChronoFrame 复制了代码、素材或文档，请保留对应版权声明，并注意不要把 AGPL 代码
直接放进 MIT 项目。更完整的说明见 [NOTICE.md](NOTICE.md)。
