# 月语 · YueYu

一款AI聊天软件，支持接入各类大模型，支持记忆与角色性格编辑，支持桌宠功能

月语是一款本地优先的 Windows 像素桌宠。它把桌面动画、AI 对话和跨会话记忆放在同一个应用里。聊天记录和记忆保存在本机的 SQLite 数据库中。使用 AI 对话时，应用会向你配置的模型服务发送请求及所需上下文。

## 本地运行

准备 Windows 10 或 11，以及 Node.js 24 LTS。克隆本仓库后，在仓库根目录运行：

```powershell
Copy-Item app/.env.example .env
Set-Location app
npm ci
npm exec -- electron-builder install-app-deps
npm run dev:app
```

在仓库根目录的 `.env` 中填写 OpenAI 兼容服务的 `base_url`、`api_key` 和 `model`。`model_fast` 可留空，此时沿用主模型。也可以在应用设置中配置模型。开发时应用会在仓库根目录创建 `data/`。请妥善保管该目录、真实 `.env` 和应用导出的备份。

`install-app-deps` 会为 Electron 准备 SQLite 原生依赖。如果预编译包不可用，Windows 上的源码编译需要 Python 和 Visual Studio 的 C++ 构建工具。参见 [Electron 原生模块文档](https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules)。

## 检查与构建

在 `app/` 内运行：

```powershell
npm run lint
npm test
npm run build
npm run build:portable
```

前端构建输出到 `app/dist/`。便携版打包输出到仓库根目录的 `dist/`，首次打包需要下载 Electron 和打包工具。便携版会在可执行文件旁创建 `YueYu-Data/`。

本项目采用 [MIT 许可证](LICENSE)。自定义 Windows 启动器沿用 [electron-builder 的开源许可](app/build/LICENSE.electron-builder)。
