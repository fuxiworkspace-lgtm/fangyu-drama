# 房语漫剧 · Fangyu Drama

**你的 AI 漫剧创作工作台**

从剧本创作、角色场景整理、导演分镜到图片和视频制作，在一个工作台里组织你的创作流程。

[下载 Mac 安装包](https://github.com/fuxiworkspace-lgtm/fangyu-drama/releases/latest) · [查看更新记录](https://github.com/fuxiworkspace-lgtm/fangyu-drama/releases) · [项目仓库](https://github.com/fuxiworkspace-lgtm/fangyu-drama)

## 下载与安装

目前提供 **Apple 芯片 Mac（M 系列）**安装包：

1. 打开 [发布页面](https://github.com/fuxiworkspace-lgtm/fangyu-drama/releases/latest)，下载 `fangyu-drama-creative-roles-apple-silicon.dmg`。
2. 打开 DMG，将「房语漫剧」拖入「Applications」文件夹。
3. 在「应用程序」中打开房语漫剧。

当前安装包尚未经过 Apple 公证，首次打开时 macOS 可能显示安全提示。Intel 芯片 Mac 和 Windows 安装包暂未在本仓库发布。

## 能做什么

- **项目与剧集管理**：整理原始内容、剧本、素材和制作进度。
- **创作角色**：建立多套可切换的创作配置；每套包含「编剧剧本创作」「角色场景提取」「导演分镜拆解」「画面提示词」四个模块，可分别编辑系统提示词和技能。
- **素材制作**：从剧本中提取角色、场景和道具，管理角色图片及音色素材。
- **分镜与视频**：拆解镜头、生成提示词和视频，并拼接导出。
- **自定义 AI 服务**：在设置中填写服务商、API 地址、模型和密钥；实际可用能力以所选服务商的接口与账号权限为准。

## 开始使用

1. 在「设置 → AI 服务」添加需要使用的文本、图片或视频服务，并测试连接。
2. 在「设置 → Agent 配置」新建创作角色，按自己的风格编辑四个模块。
3. 创建项目和剧集，在项目页面或剧集工作台选择创作角色。
4. 录入原始内容，依次进行剧本创作、素材提取、分镜和视频制作。

切换创作角色只影响后续生成，已有内容不会因切换而自动改变。

## 本地开发

需要 Node.js 20 或更高版本，以及 npm。

```bash
git clone https://github.com/fuxiworkspace-lgtm/fangyu-drama.git
cd fangyu-drama

# 安装依赖
(cd backend && npm install)
(cd frontend && npm install)
```

分别在两个终端启动：

```bash
# 终端 1：后端，默认端口 5679
cd backend
npm run dev
```

```bash
# 终端 2：前端，默认端口 3013
cd frontend
npm run dev
```

打开 `http://localhost:3013`。AI 服务的密钥和模型配置通过应用内设置维护；请勿将个人密钥、数据库或生成素材提交到仓库。

项目由 Nuxt / Vue 前端、TypeScript / Hono 后端、SQLite 数据库和 Electron 桌面端组成。

## 项目来源与许可证

房语漫剧基于 [chatfire-AI/huobao-drama](https://github.com/chatfire-AI/huobao-drama) 修改和开发，感谢原项目及其贡献者。此仓库保留 [CC BY-NC-SA 4.0 许可证](LICENSE)：再使用和分发时请遵守署名、非商业使用及相同方式共享等条款。

原版仓库说明可在[历史版本](https://github.com/fuxiworkspace-lgtm/fangyu-drama/blob/97ff9e7297b3fbd60d58b40e5ba9ee862538f358/README.md)中查阅。
