# 开源协议与来源说明

本文档说明 Travel（Memora）自身的许可证、参考项目以及主要第三方依赖的授权情况。
本文档不是法律意见；如果用于商业分发，请自行复核并保留所有版权声明。

## 1. Travel 自身

- 许可证：**MIT**，完整文本见 [LICENSE](LICENSE)。
- 你可以：使用、修改、分发、商用、闭源二次开发、再许可。
- 你必须：在所有副本或实质性部分中保留版权声明和 MIT 许可文本。
- 你不可以：删除或隐藏原作者版权声明后声称完全由自己原创。

## 2. 参考项目 Album

Travel 的产品思路和数据模型参考了：

- **Album / Memora**：<https://github.com/qingyu-org/Album>
- Album 的许可证：**MIT**
- Album 的版权声明：`Copyright (c) 2025 Timothy Yin`

Album 采用 MIT，允许修改、分发、商用和再许可。如果你把 Album 的代码、界面素材或文档直接复制进 Travel，请同时保留 Album 的 MIT 版权声明。

## 3. Album 的上游 ChronoFrame

Album 的 README 说明它是 **ChronoFrame 的 Go 硬分叉**。两者许可证并不完全相同：

| 项目 | 许可证 |
| --- | --- |
| Album | MIT |
| ChronoFrame（当前版本） | **AGPL-3.0-only** |
| ChronoFrame 的 `packages/contracts/` | MIT |
| ChronoFrame 的 `packages/webgl-image/` | MIT |
| ChronoFrame 许可证切换前的历史版本（commit `79db805` 及更早） | MIT |

因此：

- 只参考 **MIT 时期的 ChronoFrame** 或 **Album** 的代码，可以按 MIT 处理，但要保留原始版权声明。
- 不要直接把 **当前 ChronoFrame 的 AGPL 代码**复制进 Travel 后继续以 MIT 发布；AGPL 要求衍生作品保持 AGPL，并且通过网络提供服务时要向用户提供对应源码。
- Travel 目前是独立的 JavaScript 实现，没有包含 ChronoFrame 的 Go 源码或 `packages/` 代码；如果后续引入，请单独标注并遵守其许可证。

## 4. 主要第三方依赖

以下仅为常见依赖的授权概况，具体以 `node_modules/<包>/LICENSE` 和 `package-lock.json` 为准：

| 依赖 | 常见许可证 |
| --- | --- |
| React / React DOM | MIT |
| Express / cookie-parser / multer | MIT |
| bcryptjs / jsonwebtoken / express-rate-limit | MIT |
| @libsql/client | MIT |
| qiniu | MIT |
| sharp | Apache-2.0 |
| maplibre-gl | BSD-3-Clause |
| @tabler/icons-react | MIT |
| motion / clsx / dayjs / thumbhash | MIT |
| Vite / Tailwind CSS | MIT |
| @fontsource/pacifico、@fontsource/rubik | SIL Open Font License 1.1 |

分发时请保留第三方依赖各自的版权与许可声明。前端构建产物中如果包含字体文件，也需要保留对应的 OFL 声明。

## 5. 用户内容

用户上传的照片、视频、头像等内容的版权归上传者所有，不在本项目代码许可证的覆盖范围内。部署者需要自行确保拥有这些内容的展示和分发权利。
