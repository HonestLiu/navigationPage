# Navigation Page

一个可自托管的个人导航页，面向 Cloudflare Workers 部署。网页静态资源由 Workers Assets 提供，账号和跨设备同步数据保存在 Cloudflare D1。无需单独购买服务器或配置第三方身份认证服务。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HonestLiu/navigationPage)

## 功能

- 分类导航、网站标签、收藏、常去网站和最近访问记录。
- 多搜索引擎、自定义网站和引擎、图标与备注设置。
- 便签、待办、时钟、番茄钟、剪贴板及多种实用工具。
- 壁纸、主题、强调色、首页小部件和布局设置。
- 访客模式：数据保存在当前浏览器，不需要先登录。
- 内置账号：使用邮箱和密码登录，在多个设备间同步导航数据。
- 本地优先启动与离线页面缓存：先打开当前设备保存的数据，联网后自动校验并同步。
- JSON 备份与恢复，便于迁移或留存副本。

## 部署到 Cloudflare

### 从仓库 Fork 后部署

1. 点击页面顶部的 **Deploy to Cloudflare** 按钮，按 Cloudflare 页面提示授权 GitHub，并将本项目 Fork 到自己的账号。
2. 按 Cloudflare 部署向导选择刚创建的仓库并创建 Worker。如果从控制台开始操作，则在 Workers & Pages 中连接该仓库并启用 Git 自动部署。
3. 保留仓库中的 `wrangler.jsonc` 配置。Worker 入口为 `src/worker.ts`，前端构建输出目录为 `dist`，D1 绑定名称为 `DB`。
4. 确认 Worker 已绑定一个 D1 数据库，变量名称必须为 `DB`。如果部署向导没有创建数据库，请在 Cloudflare 控制台创建 D1 并绑定，然后在 `wrangler.jsonc` 的 `d1_databases` 配置中填入对应的 `database_id`；`database_name` 可改成自己的数据库名称。
5. 等待首次构建部署完成，打开 Worker 提供的域名。数据库表会在首次账号接口请求时自动初始化，无需手动导入 SQL。第一次创建账号的用户会成为管理员。

之后推送到 Fork 仓库的提交会触发 Cloudflare 自动构建和部署。手动部署可使用下文的 Wrangler 命令。

### 账号与邀请

- 首次创建管理员账号需要有效邮箱和至少 12 位密码。
- 管理员可在右上角账号菜单进入账号设置，生成有效期 72 小时的一次性邀请码。
- 其他用户使用邀请码注册。总账号数最多为 10 个；管理员和未使用的邀请码也会占用可用名额。
- 登录会话有效期为 30 天，通过 HttpOnly Cookie 保存；密码使用 PBKDF2 哈希保存。连续登录失败会触发短暂限制。
- 未登录时可以继续以访客身份使用网页；访客数据只保存在该浏览器。登录后，首次同步会将当前浏览器已有数据迁移到该账号。

## 本地运行

需要 Node.js 和 npm。

### 纯前端预览

```bash
npm install
npm run dev
```

访问 Vite 显示的本地地址。此模式使用浏览器 `localStorage`，适合预览页面和单浏览器使用；账号接口不可用，也不会连接线上 D1。

### 本地测试账号和同步

```bash
npm install
npm run cf:dev
```

该命令先构建前端，再通过 Wrangler 启动 Worker，并使用 Wrangler 本地 D1 数据库模拟账号与云端数据接口。打开 Wrangler 显示的地址（通常为 `http://localhost:8787`），首次访问创建管理员即可。测试数据存放在 `.wrangler/state/`，不会写入 Cloudflare 线上数据库。

## 手动部署与开发命令

先登录 Cloudflare：

```bash
npx wrangler login
```

然后在项目目录执行：

```bash
npm run deploy
```

常用命令：

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 前端预览 |
| `npm run build` | 构建静态资源到 `dist/` |
| `npm run cf:dev` | 构建并启动本地 Worker 与 D1 |
| `npm run deploy` | 构建并部署到 Cloudflare Workers |
| `npm run typecheck` | 执行 TypeScript 类型检查 |

## 数据存储与备份

- 登录用户的站点、搜索引擎、页面设置、便签、待办和工具数据会同步到 D1，并在浏览器保留本地缓存。
- Worker 部署会注册 Service Worker 缓存页面外壳和静态资源；首次成功访问后，断网时仍可重新打开页面并使用已缓存的数据。账号校验和数据同步需要网络。
- 用户账号、密码哈希、会话和邀请码也保存在 D1。壁纸图片保存在各自浏览器本地，不会随账号同步。
- 页面设置中的“备份”可以导出或恢复导航数据。恢复备份会替换备份所覆盖的站点、搜索引擎和设置；建议在恢复前先导出当前数据。
- 一言和必应壁纸来自公开第三方接口；这些接口暂时不可用时，不影响本地导航和工具。
- D1 是登录用户跨设备同步的云端存储。重要数据请定期通过页面备份，并结合 Cloudflare 提供的数据库备份能力留存。

## 项目结构

```text
.
├── functions/api/auth.ts   # 账号、会话、邀请码与 D1 数据接口
├── public/                 # 静态公共资源与响应头配置
├── src/                    # 导航页、功能模块及 Worker 入口
├── css/style.css           # 页面样式
├── index.html              # 页面结构
├── vite.config.ts          # 前端构建配置
└── wrangler.jsonc          # Worker、Assets 与 D1 配置
```

## 技术栈

Vite、TypeScript、Cloudflare Workers、Workers Assets 和 Cloudflare D1。
