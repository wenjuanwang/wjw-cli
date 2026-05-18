# wjw-cli

问卷网（[wenjuan.com](https://www.wenjuan.com/)）命令行工具：项目列表/创建/结构、题目编辑、报表等。

源码仓库：[github.com/wenjuanwang/wjw-cli](https://github.com/wenjuanwang/wjw-cli)

**环境要求：** Node.js **≥ 18**

## 安装

### 从 npm 安装（推荐）

```bash
npm install -g @wenjuanwang/wjw-cli
```

安装后使用 `wjw` 命令。

### 从 GitHub 源码安装

```bash
git clone https://github.com/wenjuanwang/wjw-cli.git
cd wjw-cli
npm install
npm run build
npm install -g .
```

说明：

- 必须先执行 `npm install` 与 `npm run build`，CLI 入口在编译后的 `dist/` 目录。
- 仓库不提交 `dist/` 与 `node_modules/`（见 `.gitignore`），克隆后需本地编译。
- 仅本地调试、不全局安装时，可用：`npm run wjw -- <子命令> …`（例如 `npm run wjw -- --help`）。

## 使用

```bash
wjw init --api-key <问卷网服务访问令牌>
wjw --help
```

令牌获取：<https://www.wenjuan.com/member/common/mcp/>

令牌保存在本机 `~/.wjw-cli/api_key`；其它命令从该文件读取。删除令牌：`wjw clear api-key`。

常用命令示例：

```bash
wjw project list
wjw project create --title "示例" --ptype survey --questions @questions.json
wjw project structure --project-id <id>
wjw report get --project-id <id>
```

题目 JSON 结构说明见仓库内 [`references/project_json_structure_guide.md`](references/project_json_structure_guide.md)。

## 开发

```bash
npm install
npm run build      # 编译 TypeScript → dist/
npm run dev        # 监听源码变更并重新编译
npm run wjw -- --help
```

## 许可证

MIT
