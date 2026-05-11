# wjw-cli

问卷网（wenjuan.com）命令行工具：项目列表/创建/结构、题目编辑、报表等。

## 安装

```bash
npm install -g wjw-cli
```

需 Node.js **≥ 18**。

## 使用

```bash
wjw init --api-key <问卷网服务访问令牌>
wjw --help
```

令牌：<https://www.wenjuan.com/member/common/mcp/>

## 从源码发布到 npm（维护者）

```bash
npm login
npm publish
```

`prepublishOnly` 会先执行 `npm run build`。若包名 `wjw-cli` 已被占用，请在 `package.json` 中改为作用域包（如 `@你的组织/wjw-cli`）并 `npm publish --access public`。
