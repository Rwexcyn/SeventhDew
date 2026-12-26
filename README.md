<div align="center">

# 柒墨 · TeacherDB

### 本地优先的 AI 教师智能题库、新课讲义与组卷工作台

**从散落的 PDF / Word / 拍照试卷，到个人精校题库、初高中 40 节翻书式新课讲义、AI 原创命题、动态画板投屏与原生公式 Word / PPTX 导出。**

[![Desktop Releases](https://img.shields.io/badge/%F0%9F%92%BB_%E4%B8%8B%E8%BD%BD%E6%A1%8C%E9%9D%A2%E5%AE%A2%E6%88%B7%E7%AB%AF-Windows_.exe_%7C_macOS_.dmg-2563eb?style=flat-square)](https://github.com/Rwexcyn/SeventhDew/releases/latest)
[![Live Demo](https://img.shields.io/badge/%E2%9C%A8_%E5%9C%A8%E7%BA%BF%E4%BA%A4%E4%BA%92%E4%BD%93%E9%AA%8C-%E5%85%8D%E5%AE%89%E8%A3%85%E9%A2%84%E8%A7%88-4b9be0?style=flat-square)](https://rwexcyn.github.io/SeventhDew/)
[![Release](https://img.shields.io/badge/release-v1.0.0-3b82c4?style=flat-square)](https://github.com/Rwexcyn/SeventhDew/releases/tag/v1.0.0)
[![Local-First](https://img.shields.io/badge/Local--First-SQLite-2c6ba3?style=flat-square)](#数据与安全)
[![Upstream](https://img.shields.io/badge/Forked_from-robbinpanda%2FTeacherDB-5b9bd5?style=flat-square&logo=github)](https://github.com/robbinpanda/TeacherDB)
[![Online](https://img.shields.io/badge/%E5%8E%9F%E7%89%88%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-teacherdb.cn-0f766e?style=flat-square)](https://teacherdb.cn)

[![柒墨 · 晴空蓝教师智能工作台](docs/images/fork-cover.png)](docs/images/fork-cover.png)

[💻 下载桌面客户端（Win / Mac）](https://github.com/Rwexcyn/SeventhDew/releases/latest) · [✨ 在线交互体验](https://rwexcyn.github.io/SeventhDew/) · [v1.0 旗舰特性](#柒墨-v10-旗舰特性全景) · [快速开始](#快速开始) · [真实使用场景](#真实使用场景) · [原版在线体验 teacherdb.cn](#在线体验最新功能与交流群) · [完整功能清单](docs/features.md)

</div>

> **关于本仓库（柒墨 · Fork 增强版说明）**
> **柒墨**（原「拣题 · 晴空蓝增强版」）基于原作者项目 **[robbinpanda/TeacherDB](https://github.com/robbinpanda/TeacherDB)** 进行深度二次开发与日常教学打磨，完整保留上游提交历史与原作者署名，版权与授权遵循上游原仓库规定。
>
> - 💻 **开箱即用桌面版**：前往 **[GitHub Releases](https://github.com/Rwexcyn/SeventhDew/releases/latest)** 直接下载 **Windows `.exe` 安装向导**或 **macOS `.dmg` 镜像**（已内置独立 Node.js 22 运行时，无需配环境或敲命令行）。
> - 👉 **免安装在线逛界面**：打开 **[晴空蓝在线交互体验站](https://rwexcyn.github.io/SeventhDew/)**，纯前端零 API 消耗体验知识星图、动态画板 2.0、讲义工厂、按套工作台、课堂投屏激光笔与 A4 组卷预览。
>
> **本 Fork 核心新增与进化：**
> - **柒墨 UI 2.0 与双风格视觉**：全新清透晴空淡蓝设计语言，支持 **`简约 / 炫彩` × `清透 / 护眼 / 夜间`** 6 种外观一键切换、可折叠三分组侧栏（`⌘\`）、备课驾驶舱与全局 **`⌘K` 命令面板**。
> - **知识星图 & 初高中 40 节翻书式新课目录讲义**：复习模式基于真实题量点亮知识星座网络；新课模式内置**人教 A 版高中五册 18 章（22 节）+ 初中数学逻辑递进 6 篇（18 节）**完整目录，左侧如翻书目录逐级展开，右侧宽屏呈现公式精讲、示范例题、题库智能配题与 AI 生成新课。
> - **AI 原创命题工坊 & 动态数学画板 2.0**：支持蓝图原创、多题融合仿写、靶向补弱与带图命题 4 种模式，内置「独立盲解 + 沙箱 Python AST 数学验算 + 四维评分自动修订」三道质量门禁；内置迷你 GeoGebra 动态数学画板（函数图像、隐圆/阿氏圆、圆锥曲线、3D 外接球与截面、概率统计）及平面/多面体/统计矢量题图。
> - **微专题讲义工厂、课堂投屏 & 教学全闭环**：内置高频微专题一键导出学生学案、教师版 Word 与 **16:9 高清公式 `.pptx` 课件**；课堂投屏支持分步解析、120fps 渐隐激光笔、顺滑贝塞尔板书、画板分屏抽屉、私房教学批注与半年防撞题履历；支持组卷双向细目表体检、考后二次过关卷与学生分层错题巩固单。
> - **按套工作台 0 Token 答案对齐、毫秒级性能与备份时光机**：纯答案/同套解析走 0 Token 快通道并无损提取 Word 公式与解析图；消除前端冗余大包并采用 SQLite 单次 CTE 聚合，百兆题库路由响应仅 `5–22 ms`；支持本地 + iCloud Drive 在线热备份与安全回滚。
>
> 如需使用原版或体验官方托管版，请前往上游仓库 **[robbinpanda/TeacherDB](https://github.com/robbinpanda/TeacherDB)** 或 **[teacherdb.cn](https://teacherdb.cn)**。

---

## 为什么做「柒墨」

老师电脑里往往攒了几百套试卷，但“有一堆文件夹”不等于“有趁手的备课台”：找题靠翻 PDF、上新课缺现成脉络与例题、出变式怕算错、组卷排版还要反复调公式。

**柒墨**把一线教师日常「**录题 → 上新课 → 命题 → 组卷 → 投屏讲评**」整条备课链路装进一个极速、清爽的本地桌面应用：

```text
导入 PDF / Word / 照片  →  套卷识题 & 0 Token 答案对齐  →  对照原卷审校入库
       ↓
翻书式新课讲义 / 知识星图 / AI 原创命题 / 动态画板投屏 / 微专题工厂  →  导出可编辑 Word / PDF / PPTX
```

原卷、页面图、题图、SQLite 题库和加密模型密钥 **100% 保存在本机**；AI 负责扛下机械录入与初稿生成，每一道题的入库与课堂呈现始终由老师掌控。

---

## 柒墨 v1.0 旗舰特性全景

| 模块 | 解决什么教学痛点 |
| --- | --- |
| 📖 **翻书式新课目录讲义** | 内置**高中五册 18 章（22 节）+ 初中六篇（18 节）**共 40 节完整课程讲义（随学段自动切换，默认折叠清爽按需点开），配套核心公式、易错警示、「怎么用」示范例题、题库智能配题与 **AI 定制新课** |
| ✨ **交互式知识星图** | 将真实题库题量、错题与考点共现映射为可缩放拖拽的发光星座图，一眼看清薄弱板块并一键跳题库或讲义 |
| 🧪 **AI 原创命题工坊** | 支持**蓝图原创、多题融合、靶向补弱、带图命题** 4 种模式；经过「独立盲解 → Python AST 数学验算 → 四维评分（未达标自动修订）」严苛校验后方可入库 |
| 🧭 **动态数学画板 2.0 & 矢量题图** | 内置函数与导数切线、隐圆/阿氏圆、圆锥曲线、3D 立体外接球与动态截面、正态分布与直方图交互画板；题图支持平面函数、通用三维多面体（自动虚实遮挡与视角旋转）及概率统计矢量重绘 |
| 🪄 **微专题讲义工厂 & PPTX 课件** | 精选高频微专题自动匹配原题与梯度变式，一键导出**学生版学案 Word、教师解析版 Word 与带演讲者备注的 16:9 `.pptx` 课件** |
| 🖥️ **课堂投屏工作台** | 大字重排题干与分步揭晓答案解析，内置 **120fps 渐隐激光笔**、增量贝塞尔手写板书、动态画板分屏抽屉、教师私房批注浮窗，自动记录投屏履历防撞题 |
| 🗂️ **按套工作台 & 0 Token 答案对齐** | 按「套」聚合识别与审核进度；纯答案 Word/PDF 与同套解析走 0 Token 快通道，自动展开横向答案表并无损挂载 OMML/MathType 公式与解析配图 |
| 📝 **原生公式 Word / PDF 组卷 & 考后过关** | 保存组卷后分别导出学生卷与解析卷（Word 分式/根式/矩阵/分段函数均为**双击可编辑的原生 OMML 公式**），支持**双向细目表体检**、考后 3 分钟生成**二次过关卷**与学生分层巩固单 |
| 🛡️ **一键备份时光机** | 支持运行期 SQLite 在线热备份至**本地或 macOS iCloud 云盘**，全文件 SHA-256 + 外键完整性校验，还原前自动创建安全保护点，绝不丢数据 |
| 💻 **Windows & macOS 独立安装包** | GitHub Releases 提供内置 Node.js 22 的 `.exe` 与 `.dmg` 独立桌面客户端，支持 `简约 / 炫彩` 双风格与 `⌘K` 全局命令面板，核心页面毫秒级响应 |

---

## 核心能力一览

| 维度 | 能力说明 |
| --- | --- |
| 📚 **多格式批量导入** | 支持 **PDF、Word（`.docx`/`.doc`）与多图拍照组卷**；支持长图自动分页、暂停/恢复、动态并发（1–100 份）与断点续跑 |
| 🧩 **个人识题规则（Skills）** | 内置 12 个年级、10 个学科默认规则；支持上传样卷生成个人 Skill，经试识别并排复核后启用 |
| ✅ **对照原卷精细审校** | 原卷支持 Mac 触控板双指光标锚点缩放（`40%–220%`），支持跨页题切换、自由框选手动补题、单题删除、高清裁剪题图/答案图（答案图绝不漏入学生卷） |
| 🔎 **紧凑题库与难度分层** | 按「学段 × 学科」严格隔离；支持多词组合检索、近期用题排除、难度标注筛选、随手录单题/截图识题、卡片内轻量直接编辑与多层文件夹 |
| 🪄 **双阶段审校变式生成** | 基于已复核原题生成梯度变式，执行「命题 → 确定性规则校验 → 隔离上下文独立审校评分（≥75 分）→ 人工采用」闭环，支持幂等重放防重复计费 |
| 📦 **分享迁移与成本统计** | 支持导出 JSON、Markdown 或含题图与目录的 `.jianti` 共享包；按月与模型透明统计输入/缓存/输出 Token 与估算成本 |
| 🔒 **本地优先 & 密钥加密** | SQLite（WAL）与原卷/裁剪图全留本机；模型 API Key 经 **AES-GCM** 加密存储，接口永不回传明文 |

---

## 真实使用场景

以下截图均来自实测运行（上海高三数学区级模考与校级练习，参见 [试卷来源](https://github.com/robbinpanda/Math-Papers-For-GaoKao)）：

### 1. 按套工作台：统一掌控识别与审核进度
选择学段、学科与模型后批量拖入 PDF / Word / 照片，按「套」一目了然查看识别进度、审核进度、差 ≤3 题快速收尾、高频教研直达与一键出周测入口。

[![工作台：晴空淡蓝按套工作台，实时查看识别与审核进度](docs/images/fork-workspace.png)](docs/images/fork-workspace.png)

### 2. 我的题库：清爽筛题、难度分层、随手录题与一键投屏
左侧知识点树搭配顶部题型/难度/年级筛选，题卡展示原生 LaTeX 公式、知识点与来源标签，支持随手录单题、轻量直接编辑、生成变式与课堂投屏讲题。

[![我的题库：晴空淡蓝题库列表，支持难度筛选、变式与直接编辑](docs/images/fork-bank.png)](docs/images/fork-bank.png)

### 3. 试卷库：彩色状态胶囊与按套归档管理
集中管理上传原卷套与个人组卷作品，直观呈现已入库/待审核状态胶囊、原卷套文件数与快速重建原卷入口。

[![试卷库：彩色状态胶囊与原卷套管理](docs/images/fork-papers.png)](docs/images/fork-papers.png)

### 4. 实时预览 A4 成卷，一键导出可编辑 Word / PDF
左侧调整模板、题序与分值并查看双向细目表与知识点分布，右侧所见即所得预览，顶部切换 `Word` / `PDF` 分别下载学生卷与解析答案。

[![组卷：调整模板、题目顺序并实时预览 A4 试卷](https://cdn.jsdelivr.net/gh/robbinpanda/TeacherDB@6ec7e22512a540336b9bbe77fc3a5cfa063dcc54/docs/images/paper-builder.png)](docs/images/paper-builder.png)

### 5. 模型 Token 与成本一目了然
按月追踪各模型输入、缓存命中、输出 Token 与处理页次，配置单价后自动估算每页成本。

[![模型用量：按月份和模型统计 Token 与估算费用](https://cdn.jsdelivr.net/gh/robbinpanda/TeacherDB@6ec7e22512a540336b9bbe77fc3a5cfa063dcc54/docs/images/model-usage.png)](docs/images/model-usage.png)

---

## 快速开始

### 方式一：下载桌面独立客户端（Windows / macOS 免配环境，推荐）

直接前往 **[GitHub Releases 下载页](https://github.com/Rwexcyn/SeventhDew/releases/latest)** 下载对应系统的「**柒墨**」安装包（已内置独立 Node.js 22 运行时与预构建前后端引擎，**无需手动安装 Node.js 或敲命令行**）：

- **Windows 10 / 11（64 位）**：下载 `Qimo-*-win-x64-setup.exe` 双击安装，支持自定义安装路径并自动创建桌面「柒墨」快捷方式。（首次运行若弹出 Windows SmartScreen 蓝色提示，点击 **「更多信息」→「仍要运行」** 即可。）
- **macOS（Apple Silicon M1–M4）**：下载 `Qimo-*-mac-arm64.dmg` 打开后将「柒墨」拖入 `Applications（应用程序）`。（由于未附加付费 Apple 开发者证书签名，首次打开若提示无法验证开发者或已损坏，请在「应用程序」中右键点 **「打开」**，或在终端执行一次 `xattr -cr /Applications/柒墨.app`。）
- **数据独立与无缝升级**：安装包模式下题库数据库、试卷文件与备份存放在系统用户数据目录（可在顶部菜单 **「柒墨 / 文件 → 打开题库数据目录」** 一键打开），后续下载新版本直接覆盖安装即可，原有题库 100% 保留。

---

### 方式二：从源码本地运行（适合开发者或启用 Python Word 导入）

#### 环境要求
- **Node.js `22.13+`**（项目要求 Node.js 22）与 `npm`
- **Chrome、Edge 或 Chromium**（用于服务端生成 PDF；常见安装路径自动检测）
- 一个支持图片输入的视觉模型 API（启动后在界面内配置）
- *可选*：**Python 3.11+**（启用 `.docx`/`.doc` Word 原卷导入与后台 PDF 分页）；**LibreOffice**（导入旧版 `.doc` 与固定版式 Word 试卷）

#### Windows 双击脚本启动
双击项目根目录的 `启动题库.cmd`（首次自动安装依赖并构建，就绪后自动打开浏览器）；停止服务双击 `关闭题库.cmd`。

#### 命令行启动（Windows / macOS / Linux）

```bash
# 1. 纯 Node 模式启动（支持 PDF / 图片导入与 Word / PDF / PPTX 导出）
npm install
npm run local

# 2. 若需启用 Word 试卷直接导入（.docx / .doc）与后台 PDF 分页：
npm run local:python
```

启动后访问 **<http://localhost:3050>**（默认网页端口 `3050`、API `3051`；开发热更新使用 `npm run dev`）。

### 首次使用 5 步上手

1. 打开左侧「**设置与用量 → 模型配置**」，新增多模态模型（支持 OpenCode、OpenRouter、Gemini、OpenAI、Anthropic 等协议），填写 API Key 并通过连接测试。
2. 回到「**工作台**」，选择学段（如高中/初中）、学科（如数学）、模型与并发数。
3. 点击「**导入试卷**」批量拖入 PDF / Word 或通过「图片组卷」上传试卷照片，对照原卷审校入库（或一键入库高置信度题目）。
4. 在「**知识星图 → 新课目录**」翻阅 40 节初高中新课讲义并挂载例题，或在「**原创命题工坊**」与「**讲义工厂**」生成原创题与微专题学案/课件。
5. 在「**智能组卷**」预览 A4 排版与双向细目表，一键导出原生公式 **Word（`.docx`）** 或 **PDF**，或直接开启**课堂投屏**讲题。

> **支持的模型协议**：OpenAI Chat Completions · OpenAI Responses · Anthropic Messages · Gemini GenerateContent（含流式）。详见 [模型服务适配](docs/model-services.md) 与 [架构说明](docs/architecture.md)。

---

## 在线体验最新功能与交流群

除了在本地使用柒墨开源桌面版，你也可以访问上游原作者维护的托管在线版 **[https://teacherdb.cn](https://teacherdb.cn)** 体验云端协作特性，或扫码加入 **TeacherDB 使用反馈交流群**与其他老师交流组卷和识题技巧：

<div align="center">

<a href="docs/images/wechat-group.jpg"><img src="https://cdn.jsdelivr.net/gh/robbinpanda/TeacherDB@53d0fe67d605557402b99d06c6fb3c1d9f379525/docs/images/wechat-group.jpg" alt="TeacherDB 使用反馈交流群微信二维码" width="240"></a>

</div>

---

## 数据与安全

源码模式下默认存放在项目根目录 `data/`，桌面独立安装包模式下存放在系统 `userData/data/`（也可通过 `JIANTI_DATA_DIR` 自定义到其他磁盘或 NAS）：

```text
data/
├── teacher-question-bank.sqlite3   # 题库与业务数据（WAL + 外键 + 原子事务）
├── files/                          # 原卷、页面图与高清裁剪题图
└── .model-key-secret               # 本机自动生成的密钥加密材料
```

- 模型 API Key 使用 **AES-GCM** 加密落盘，接口只返回脱敏片段；长期自托管部署可在 `.env` 中固定 `MODEL_KEY_ENCRYPTION_SECRET`。
- 可随时在界面内打开 **「设置与用量 → 备份时光机」** 一键创建带 SHA-256 校验的本地或 iCloud 云盘热备份，也可通过命令行执行 `npm run backup` / `npm run restore`。

---

## 常用开发与运维命令

| 命令 | 用途 |
| --- | --- |
| `npm run local` / `npm run local:python` | 一键构建并启动本地服务（后者启用 Word 导入与后台 PDF 分页） |
| `npm run dev` | 启动开发热更新服务器（端口 `3050`） |
| `npm run build` / `npm start` | 创建生产构建 / 启动生产服务 |
| `npm test` / `npm run lint` | 运行全量自动化测试（391 项） / ESLint 检查 |
| `npm run desktop:stage` / `npm run desktop:smoke` | 组装桌面独立运行包 / 执行打包产物冷启动冒烟校验 |
| `npm run doctor` / `npm run backup` | 环境诊断 / 命令行数据快照备份校验 |

---

## 技术栈与项目结构

- **桌面与前端**：Electron · Next.js 16 · React 19 · TypeScript 5 · Tailwind CSS 4 · KaTeX · JSXGraph · HTML5 Canvas
- **后端与存储**：NestJS 11 · SQLite (`better-sqlite3`, WAL + CTE) · Drizzle ORM · Node.js 22
- **文档与媒体**：`docx`（原生 OMML 公式导出）· 原生 `.pptx` 课件引擎 · FastAPI + `processor/word`（可选 MathType/OMML 解析）· PDF.js · Sharp · Chromium

<details>
<summary><b>展开查看：目录结构、当前边界与相关文档索引</b></summary>

```text
app/          Next.js 页面、API 路由与 UI 2.0 主题样式（清透淡蓝 / 简约 & 炫彩）
components/   工作台、审校、题库、知识星图、翻书式新课讲义、动态画板、讲义工厂、组卷等组件
db/           Drizzle Schema、版本化迁移与 SQLite 连接池
desktop/      Electron 跨平台桌面壳、玻璃态淡蓝启动页与安装包构建配置
lib/          识题、套卷对齐、原创命题、动态画板、矢量绘图、组卷、Word/PPTX 导出与备份引擎
processor/    可选 Python 文档处理服务（PDF 后台分页、Word/MathType 解析）
scripts/      本地进程守护、跨平台打包组装、冒烟测试、诊断与备份恢复脚本
tests/        391+ Node.js 自动化单元测试与 Playwright 浏览器测试
docs/         功能清单、架构说明、在线交互体验站（docs/demo）与截图
```

### 当前边界
- 独立桌面安装包与默认纯 Node 模式原生支持 PDF / 图片导入及 Word / PDF / PPTX 导出；Word 原卷直接导入（`.docx`/`.doc`）需在源码模式下通过 `npm run local:python` 启动（旧版 `.doc` 另需 LibreOffice）。
- 服务端导出 PDF 会自动检测调用本机 Chrome、Edge 或 Chromium 浏览器。
- AI 识题与命题虽经多重规则与验算校验，正式印发前仍建议老师在审校/预览页核对关键公式、配图与答案。

### 相关文档
- [完整功能实现清单](docs/features.md)
- [Word 导出技术说明](docs/word-export.md)
- [Word 导入技术说明](docs/word-import.md)
- [系统架构说明](docs/architecture.md)
- [模型服务适配](docs/model-services.md)
- [教学资源管理路线图](docs/resource-library-roadmap.md)

</details>
