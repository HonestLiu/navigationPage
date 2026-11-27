# Navigation Page

# Navigation Page

导航页部署在 Cloudflare Workers。开发时数据保存在当前浏览器；线上使用内置账号系统登录，数据同步到自动创建的 D1。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HonestLiu/navigationPage)

## 本地开发

```bash
npm install
npm run dev
```

## 一键部署

1. 点上方按钮，在 Cloudflare 授权 GitHub 并创建自己的仓库副本。
2. Cloudflare 按 `wrangler.jsonc` 自动创建 D1、构建 Worker，并连接仓库自动部署。
3. 打开 Worker 域名，首次访问时创建管理员账号。管理员生成邀请码给最多 9 位成员注册。

部署按钮会在你的 Cloudflare 账号下创建 Worker、D1 和 Workers Builds 自动部署。Worker 首次访问时自动初始化表结构，不需要手动上传 SQL。登录同一账号即可跨设备同步。

### 本机测试账号与云端同步流程

```bash
npm install
npm run cf:dev
```

打开 Wrangler 显示的 `http://localhost:8787`。这个模式用本地 D1 模拟账号和数据服务，不连接 Cloudflare 线上数据库；首次打开创建管理员账号，再生成邀请码，用另一个浏览器配置文件注册第二个用户。`.wrangler/state/` 保存本地测试数据库。

普通 `npm run dev` 仍是纯前端 localStorage 预览，不显示账号登录页。上线用 `npm run deploy`。

## 数据和服务

- 首次登录时，如果本机已有数据，会自动迁移到该登录邮箱对应的 D1 记录。之后所有设备登录同一邮箱即可读取同一份导航数据。
- 首个注册者为管理员，成员通过一次性邀请码注册；账号上限为 10。密码使用 PBKDF2 哈希保存，浏览器只持有 HttpOnly 会话 Cookie。
- 浏览器保留本地副本用于页面功能和首次迁移。D1 是云端同步主存储，建议保留导出备份。
- 一言和必应壁纸通过浏览器直接请求公开接口，第三方接口不可用时不会影响书签和工具。
- 上传壁纸保存在本机浏览器，建议使用小于 3 MB 的图片。
- 文件共享仍未启用；未来可用 R2 存放文件，D1 只存文件元数据。

## 浏览器扩展

原有扩展构建仍可使用 `npm run build:ext`。
