# Locus · 云岫相册

一个面向个人使用的旅行相册，支持照片墙、相册、地图足迹与后台管理。
前端 React 19 + Vite 6，后端 Express 4，数据可存 Turso（libSQL），图片可存七牛云 Kodo，
也支持完全本地运行。

## 功能特性

**前台**

- 瀑布流照片墙，按批次加载，不做一次性全量渲染
- 相册浏览与相册详情，支持封面、隐藏相册
- 地图足迹：按经纬度聚合照片，支持定位筛选
- 照片详情：EXIF、标签、地点、点赞等表态
- 深色/浅色主题与多语言

**后台**

- 概览：照片、相册、存储与访问统计
- 照片管理：每批 24 张无限下滑、服务端搜索、批量操作、回收站
- 相册管理：新建、编辑、排序、设置封面、批量加入照片
- 设置：站点信息、品牌图、访问统计脚本
- 账户：邮箱、密码、头像管理

**工程能力**

- 数据层分页：`?limit=&offset=` + `X-Total-Count`，不把整库读进内存
- 本地 JSON 原子写：临时文件 + fsync + rename，保留 `.bak`
- Turso 不可用时进入只读降级，避免双写分叉
- 媒体处理移出请求链路：上传响应后异步生成缩略图
- 存储抽象：`local` / `qiniu` 双驱动，可扩展 S3、R2
- 备份/恢复脚本与单元、接口集成测试

## 技术架构

```
浏览器
  ├─ 静态资源（dist）───────────── CDN / EdgeOne Pages
  └─ /api/* ───────────────────── Express (Cloud Functions 或自托管 Node)
                                    ├─ server/store.js    业务层（集合按需加载）
                                    ├─ server/db.js       持久层（Turso / db.json）
                                    ├─ server/storage.js  图片存储适配器（本地 / 七牛）
                                    └─ server/media-queue.js 缩略图异步队列
```

- **前端**：React 19、React Router、Vite 6、Tailwind CSS 4、maplibre-gl、Motion
- **后端**：Express 4、multer、exifr、jsonwebtoken、bcryptjs、express-rate-limit
- **数据**：Turso（libSQL）或本地 `data/db.json`，同一套内存模型
- **图片**：本地磁盘或七牛 Kodo；七牛模式由浏览器直传，绕过函数请求体限制
- **部署**：EdgeOne Pages + Cloud Functions，静态资源与接口分离

### 数据层

| 模式 | 触发条件 | 位置 |
| --- | --- | --- |
| 本地 | 不填 `TURSO_DATABASE_URL` | `data/db.json` |
| Turso | 填了 `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` | 远程 libSQL |

启动时只加载 `users` 和 `settings`，照片、相册、回收站等集合在第一次真正访问时按需加载。
公共照片列表走数据库分页，相册列表只取每个相册前 3 张封面，统计页在 Turso 模式下用 SQL 聚合。

- 本地写入采用「临时文件 + fsync + rename」原子替换，并保留 `data/db.json.bak`
- 配置了 Turso 但连接失败时进入**只读降级**：允许浏览和登录，拒绝写操作，`/api/health` 返回 `status: degraded`
- 多实例写入通过 `meta.revision` 乐观锁避免内存快照互相覆盖
- 可用 `MEMORA_DATA_DIR` 指定独立数据目录（测试或多实例部署）

### 图片存储

| 模式 | 触发条件 | 说明 |
| --- | --- | --- |
| 本地 | `QINIU_*` 未配全 | 存 `public/uploads/`；HEIC/HEIF 转 JPEG，缩略图异步生成 640px WebP |
| 七牛 | `QINIU_ACCESS_KEY` / `SECRET_KEY` / `BUCKET` / `DOMAIN` 都填了 | 浏览器直传七牛，缩略图用 pfop 生成独立对象 |

存储层通过 `server/storage.js` 的适配器注册表统一：内置 `local` / `qiniu`，
后续接 S3、R2 只需实现同样的 `saveOriginal / createUploadTarget / probe / createThumbnail / remove`
接口并注册，业务路由不需要改。也可以用 `STORAGE_DRIVER=local|qiniu` 显式指定驱动。

七牛模式下上传流程：

1. 前端 `GET /api/admin/upload/mode` 得知当前是 `qiniu`
2. `POST /api/admin/upload/token` 拿到上传凭证（含 key、token、uploadUrl）
3. 浏览器把文件直接 PUT/POST 到七牛（不经过函数）
4. `POST /api/admin/upload/complete` 由服务端 probe 宽高与 EXIF 后落库

## 快速开始

```bash
npm install
cp .env.example .env      # 不填任何凭据也能跑：自动用 data/db.json + public/uploads
npm run dev               # API :3001 + Web :5173
```

打开 http://127.0.0.1:5173/ ，后台在 http://127.0.0.1:5173/admin 。

### 管理员账号

密码以数据库为准，不写在文档或代码里：

- 数据库里已有管理员：直接用它登录，后台「账户」页可改邮箱和密码，重启不会用环境变量覆盖
- 数据库为空（首次初始化）：
  - 在 `.env` 设置 `ADMIN_PASSWORD` 即用它作为初始密码
  - 留空则生成随机强密码，只在首次启动的控制台打印一次，登录后请立即修改
- 生产环境首次部署（库内没有管理员）必须设置 `ADMIN_PASSWORD`，否则启动报错退出

## 配置

常用环境变量：

```
TURSO_DATABASE_URL      # 不填则用本地 data/db.json
TURSO_AUTH_TOKEN
QINIU_ACCESS_KEY        # 四项齐全才启用七牛
QINIU_SECRET_KEY
QINIU_BUCKET
QINIU_DOMAIN
JWT_SECRET              # 生产必填
ADMIN_EMAIL             # 仅空库初始化时使用
ADMIN_PASSWORD
STORAGE_DRIVER          # 可选：local | qiniu
```

七牛空间在亚太-新加坡（as0）时，上传域名需设置为
`QINIU_UPLOAD_HOST=https://upload-as0.qiniup.com`，默认域名会返回 `incorrect region`。

## 部署

`edgeone.json` 与 `cloud-functions/[[default]].js` 已就绪：

- `npm run build` 生成 `dist/`，由 EdgeOne Pages 的 CDN 托管静态资源
- 其余请求（含 `/api/*`）落到 Cloud Functions 里的 Express 实例

EdgeOne Cloud Functions 没有持久磁盘，**必须**配置 Turso + 七牛，否则数据与图片都无处可存。

自托管时直接 `npm start`，用本地磁盘与 `data/db.json` 即可。

## 备份与恢复

只备份数据库记录，不包含七牛/本地图片对象：

```bash
# 备份到 backups/locus-<时间>.json
npm run backup

# 恢复（Turso 已有数据时默认拒绝；--force 会全量覆盖）
npm run restore -- backups/locus-xxxx.json --force
```

备份文件附带 `storageKeys` 清单，可用来核对七牛对象是否齐全；
图片本身建议在七牛控制台开启版本管理或定期同步到另一个 Bucket。

## 目录

```
server/index.js       Express 路由
server/store.js       业务层（启动只加载用户/设置，其余集合按需加载）
server/db.js          持久层（Turso / db.json 双驱动，原子写 + 只读降级）
server/storage.js     图片存储适配器（本地 / 七牛，可扩展 S3、R2）
server/media-queue.js 本地缩略图异步队列
scripts/              迁移、备份、恢复与构建清理脚本
cloud-functions/      EdgeOne 函数入口
tests/                node:test 单元与 API 集成测试
```

## 参考与致谢

本项目的产品思路、数据模型和后台界面参考了以下开源项目：

| 项目 | 关系 | 许可证 |
| --- | --- | --- |
| [Album](https://github.com/qingyu-org/Album) | 主要参考对象：相册数据模型、后台布局与交互 | **MIT**（Copyright (c) 2025 Timothy Yin） |
| [ChronoFrame](https://github.com/HoshinoSuzumi/chronoframe) | Album 的上游项目，参考其相册与地图理念 | 当前版本 **AGPL-3.0-only**；`packages/contracts`、`packages/webgl-image` 为 **MIT**；切换前历史版本（commit `79db805` 及更早）为 **MIT** |

Locus 是独立的 JavaScript 实现，**没有包含** ChronoFrame 的 Go 源码或 `packages/` 代码。
如果后续从 Album 或 ChronoFrame 复制代码、界面素材或文档，请保留对应版权声明；
不要把当前 ChronoFrame 的 AGPL 代码直接放进本项目后继续以 MIT 发布。

主要第三方依赖的授权情况（具体以各包 `LICENSE` 为准）：

| 依赖 | 许可证 |
| --- | --- |
| React / React DOM / Express / cookie-parser / multer | MIT |
| bcryptjs / jsonwebtoken / express-rate-limit / @libsql/client / qiniu | MIT |
| maplibre-gl | BSD-3-Clause |
| sharp | Apache-2.0 |
| @tabler/icons-react / motion / clsx / dayjs / thumbhash | MIT |
| Vite / Tailwind CSS | MIT |
| @fontsource/pacifico、@fontsource/rubik | SIL Open Font License 1.1 |

## 许可证

本项目采用 **MIT** 许可证，完整文本见 [LICENSE](LICENSE)。
更详细的来源与依赖授权说明见 [NOTICE.md](NOTICE.md)。
