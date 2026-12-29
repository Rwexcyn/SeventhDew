<div align="center">

# 柒墨 · TeacherDB

### 本地优先的 AI 教师智能题库、新课讲义与组卷工作台

**从散落的 PDF / Word / 拍照试卷，到个人精校题库、初高中 40 节翻书式新课讲义、AI 手写解题步骤批改、8+3+3+5 整卷命题大师、动态画板投屏与原生公式 Word / PPTX 导出。**

[![Desktop Releases](https://img.shields.io/badge/%F0%9F%92%BB_%E4%B8%8B%E8%BD%BD%E6%A1%8C%E9%9D%A2%E5%AE%A2%E6%88%B7%E7%AB%AF-Windows_.exe_%7C_macOS_.dmg-2563eb?style=flat-square)](https://github.com/Rwexcyn/SeventhDew/releases/latest)
[![Live Demo](https://img.shields.io/badge/%E2%9C%A8_%E5%9C%A8%E7%BA%BF%E4%BA%A4%E4%BA%92%E4%BD%93%E9%AA%8C-%E5%85%8D%E5%AE%89%E8%A3%85%E9%A2%84%E8%A7%88-4b9be0?style=flat-square)](https://rwexcyn.github.io/SeventhDew/)
[![Release](https://img.shields.io/badge/release-v1.0.0-3b82c4?style=flat-square)](https://github.com/Rwexcyn/SeventhDew/releases/tag/v1.0.0)
[![Local-First](https://img.shields.io/badge/Local--First-SQLite-2c6ba3?style=flat-square)](#数据与安全)
[![Upstream](https://img.shields.io/badge/Forked_from-robbinpanda%2FTeacherDB-5b9bd5?style=flat-square&logo=github)](https://github.com/robbinpanda/TeacherDB)

[![柒墨 UI 2.0 · 晴空蓝教师智能工作台](docs/images/fork-cover.png)](docs/images/fork-cover.png)

[💻 下载桌面客户端（Win / Mac）](https://github.com/Rwexcyn/SeventhDew/releases/latest) · [✨ 在线交互体验 2.0](https://rwexcyn.github.io/SeventhDew/) · [UI 2.0 旗舰特性](#柒墨-ui-20-旗舰特性全景) · [实机高清图集](#界面预览柒墨-ui-20-实机高清图集) · [快速开始](#快速开始) · [完整功能清单](docs/features.md)

</div>

> **关于本仓库（柒墨 · Fork 增强版说明）**
> **柒墨**（原「拣题 · 晴空蓝增强版」）基于原作者项目 **[robbinpanda/TeacherDB](https://github.com/robbinpanda/TeacherDB)** 进行深度二次开发与日常教学打磨，完整保留上游提交历史与原作者署名，版权与授权遵循上游原仓库规定。
>
> - 💻 **开箱即用桌面版**：前往 **[GitHub Releases](https://github.com/Rwexcyn/SeventhDew/releases/latest)** 直接下载 **Windows `.exe` 安装向导**或 **macOS `.dmg` 镜像**（已内置独立 Node.js 22 运行时，无需配环境或敲命令行）。
> - 👉 **免安装在线逛界面 2.0**：打开 **[柒墨 UI 2.0 在线交互体验站](https://rwexcyn.github.io/SeventhDew/)**，纯前端零 API 消耗体验 **40 节翻书式新课讲义、简约/炫彩双风格切换、AI 原创命题工坊、手写解题步骤批改、8+3+3+5 命题大师难度曲线、知识星图、动态画板 2.0 与课堂投屏互动工具箱**。
>
> **本 Fork 核心新增与进化：**
> - **柒墨 UI 2.0 与双风格视觉**：焕新露珠笔尖「柒墨」徽标与清透晴空淡蓝设计语言，支持 **`简约 / 炫彩` × `清透 / 护眼 / 夜间`** 6 种外观一键切换、可折叠三分组侧栏（`⌘\`）、备课驾驶舱与全局 **`⌘K` 命令面板**。
> - **课堂 & 批改 & 整卷蓝图三大王牌**：
>   - 📸 **AI 手写解题批改与步骤诊断**：拍照或 `⌘V` 粘贴学生手写答卷，逐行核算步骤分、精准揪出分类讨论漏解或代数变形失误，并从本地题库秒配 2 道同考点巩固题重练。
>   - 🖥️ **课堂投屏互动工具箱**：在分步解析、120fps 激光笔、贝塞尔板书与动态画板抽屉基础上，内置**随堂练/全屏考试倒计时、趣味不重复随机抽签点名、当堂全班易错一键汇评**。
>   - 📐 **8+3+3+5 整卷智能命题大师 + 难度波浪曲线**：选定考点范围与难度比例，自动执行「**题库优选好题 + 缺口考点 AI 原创补题（Python 验算入库）**」两阶段成套，实时绘出整卷难度波浪曲线。
> - **知识星图 & 初高中 40 节翻书式新课目录讲义**：复习模式基于真实题量点亮知识星座网络；新课模式内置**人教 A 版高中五册 18 章（22 节）+ 初中数学逻辑递进 6 篇（18 节）**完整目录，左侧如翻书目录逐级展开，右侧宽屏呈现公式精讲、示范例题、题库智能配题与 AI 生成新课。
> - **AI 原创命题工坊 & 动态数学画板 2.0**：支持蓝图原创、多题融合仿写、靶向补弱与带图命题 4 种模式，内置「独立盲解 + 沙箱 Python AST 数学验算 + 四维评分自动修订」三道质量门禁；内置迷你 GeoGebra 动态数学画板（函数图像、隐圆/阿氏圆、圆锥曲线、3D 外接球与截面、概率统计）及平面/多面体/统计矢量题图。
> - **微专题讲义工厂、0 Token 答案对齐与备份时光机**：高频微专题一键导出学生学案、教师版 Word 与 **16:9 高清公式 `.pptx` 课件**；按套工作台纯答案/解析走 0 Token 快通道无损提取 Word 公式与配图；百兆题库路由响应 `5–22 ms`，支持本地 + iCloud Drive 热备份与安全回滚。
>
> 如需查看上游原始项目，请访问 **[robbinpanda/TeacherDB](https://github.com/robbinpanda/TeacherDB)**。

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

## 柒墨 UI 2.0 旗舰特性全景

| 模块 | 解决什么教学痛点 |
| --- | --- |
| 📸 **AI 手写解题批改与步骤诊断** | 拍照或 `⌘V` 粘贴学生手写解答过程，AI 严格对齐满分**逐行给步骤分**，精准定位**分类讨论漏解、代数变形失误、定义域遗漏**等关键断点，并从本地题库自动配 **2 道同考点巩固题**一键导出订正重练 Word 或投屏讲评 |
| 📐 **8+3+3+5 整卷智能命题大师** | 内置新高考 **`8+3+3+5`（19 题 150 分）**、综合卷 `8+4+4+6` 与周测 `6+2+2+2` 标准蓝图；按考点与难度比例执行「**题库优选好题 + 缺口考点 AI 原创补题入库**」，实时生成**整卷难度波浪曲线**与梯次吻合度 |
| 🖥️ **课堂投屏工作台 & 互动工具箱** | 大字重排与分步揭晓答案解析，配备 **随堂练悬浮钟 / 全屏考试倒计时、Excel 名单/座号不重复趣味抽签、当堂易错题一键汇入错题本**，以及 **120fps 渐隐激光笔**、贝塞尔板书、动态画板抽屉与私房批注 |
| 📖 **翻书式 40 节新课目录讲义** | 内置**高中五册 18 章（22 节）+ 初中六篇（18 节）**共 40 节完整课程讲义（随学段自动切换，默认折叠清爽按需点开），配套核心公式、易错警示、「怎么用」示范例题、题库智能配题与 **AI 定制新课** |
| ✨ **交互式知识星图** | 将真实题库题量、错题与考点共现映射为可缩放拖拽的发光星座图（静止自动 0% CPU 待机），一眼看清薄弱板块并一键跳题库或讲义 |
| 🧪 **AI 原创命题工坊** | 支持**蓝图原创、多题融合、靶向补弱、带图命题** 4 种模式；经过「独立盲解 → Python AST 数学验算 → 四维评分（未达标自动修订）」严苛校验后方可入库 |
| 🧭 **动态数学画板 2.0 & 矢量题图** | 内置函数与导数切线、隐圆/阿氏圆、圆锥曲线、3D 立体外接球与动态截面、正态分布与直方图交互画板；题图支持平面函数、通用三维多面体（自动虚实遮挡与视角旋转）及概率统计矢量重绘 |
| 🪄 **微专题讲义工厂 & PPTX 课件** | 精选高频微专题自动匹配原题与梯度变式，一键导出**学生版学案 Word、教师解析版 Word 与带演讲者备注的 16:9 `.pptx` 课件** |
| 🗂️ **按套工作台 & 0 Token 答案对齐** | 按「套」聚合识别与审核进度；纯答案 Word/PDF 与同套解析走 0 Token 快通道，自动展开横向答案表并无损挂载 OMML/MathType 公式与解析配图 |
| 📝 **原生公式 Word / PDF 组卷 & 备份时光机** | 导出**双击可编辑原生 OMML 公式**的学生卷与解析卷，支持双向细目表体检与考后二次过关卷；支持本地 + iCloud 云盘 SHA-256 热备份与安全回滚；提供内置 Node.js 22 的 `.exe` / `.dmg` 桌面安装包 |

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

## 界面预览（柒墨 UI 2.0 实机高清图集）

### 1. 按套工作台 & 备课驾驶舱：柒墨新徽标与教研高频直达
焕新露珠笔尖「柒墨」徽标、可折叠三分组侧栏（`⌘\`）与全局 `⌘K` 快速跳转；顶部备课驾驶舱直达 AI 原创命题、手写步骤批改、40 节新课讲义与动态画板 2.0，下方按「套」实时掌控原卷与解析的识别及审核进度。

[![按套工作台与备课驾驶舱：柒墨 UI 2.0 晴空淡蓝实机界面](docs/images/fork-workspace.png)](docs/images/fork-workspace.png)

### 2. 简约 / 炫彩双风格 × 清透 / 护眼 / 夜间三主题
一键在灵动毛玻璃「**炫彩风格**」与零背景干扰扁平「**简约风格**」间切换，自由搭配清透晴空蓝、暖纸护眼与深色夜间主题，首屏防闪烁同步，兼顾课堂展示与长时间沉浸审卷。

[![柒墨 UI 2.0 简约与炫彩双风格及护眼三主题实机对比](docs/images/fork-styles.png)](docs/images/fork-styles.png)

### 3. 翻书式 40 节新课目录讲义：初高中完整脉络按需展开
内置**人教 A 版高中数学五册 18 章（22 节）+ 初中数学六篇（18 节）**共 40 节课程体系，左侧如翻书目录逐级点开，右侧宽屏呈现核心公式定理、讲授点拨、「怎么用」示范例题、本地题库智能配题与 AI 定制新课。

[![翻书式 40 节新课目录讲义：高中五册与初中六篇完整课堂讲义](docs/images/fork-lessons.png)](docs/images/fork-lessons.png)

### 4. AI 手写解题批改与步骤诊断：逐行给分 + 揪出漏解 + 题库秒配巩固题
拍照或 `⌘V` 粘贴学生手写解答过程，AI 严格对齐满分逐行核算步骤分，精准定位哪一步**分类讨论漏解**或**代数变形出错**并给出规范订正写法，同时从本地题库自动优选 **2 道同考点巩固题**一键导出重练单或投屏讲评。

[![AI 手写解题批改与步骤诊断：逐行步骤分核算与同考点错题重练](docs/images/fork-handwriting.png)](docs/images/fork-handwriting.png)

### 5. 8+3+3+5 整卷智能命题大师 & 整卷难度波浪曲线
锁定考点范围与基础/中档/拔高比例，第一阶段从本地题库按大题内部梯次优选好题，第二阶段对缺口考点自动调用 **AI 原创补题 + Python 验算入库**，实时绘出**整卷难度波浪曲线**与梯次吻合度，一键成套进入 A4 排版。

[![整卷智能命题大师：8+3+3+5 标准蓝图与整卷难度波浪曲线](docs/images/fork-master-paper.png)](docs/images/fork-master-paper.png)

### 6. AI 原创命题工坊：三关防翻车门禁与矢量题图一体出齐
支持蓝图原创、多题融合、靶向补弱与带图命题 4 种模式；每道候选原创题均经过「**隔离答案独立盲解 + 沙盒 Python AST 数学验算 + 四维百分制评分修订**」，并自动配齐高清矢量几何/函数/统计图。

[![AI 原创命题工坊：独立盲解、Python 沙盒验算与矢量题图](docs/images/fork-studio.png)](docs/images/fork-studio.png)

### 7. 交互式知识星图 & 动态数学画板 2.0
知识星图根据真实题量、错题与考点共现点亮可缩放星座网络；动态数学画板 2.0 内置圆锥曲线、函数导数切线、隐圆/阿氏圆、3D 外接球与动态截面、正态分布交互探究，并可随时在课堂投屏中分屏呼出。

| 交互式知识星图（`/knowledge-map`） | 动态数学画板 2.0（`/math-lab`） |
| --- | --- |
| [![交互式知识星图](docs/images/fork-starmap.png)](docs/images/fork-starmap.png) | [![动态数学画板 2.0](docs/images/fork-mathlab.png)](docs/images/fork-mathlab.png) |

### 8. 课堂投屏互动工具箱、我的题库与试卷库
课堂投屏内置**随堂练悬浮倒计时 / 全屏考试钟、趣味不重复随机抽签点名、当堂易错一键汇入错题本**及 120fps 激光笔板书；题库与试卷库支持多维难度筛选、原生 LaTeX 公式渲染与彩色状态胶囊归档。

[![课堂投屏互动工具箱：随堂倒计时、随机抽签点名与当堂易错汇评](docs/images/fork-presenter.png)](docs/images/fork-presenter.png)

| 我的题库（难度分层 · 变式 · 一键投屏） | 试卷库（彩色状态胶囊 · 原卷套与组卷归档） |
| --- | --- |
| [![我的题库 UI 2.0](docs/images/fork-bank.png)](docs/images/fork-bank.png) | [![试卷库 UI 2.0](docs/images/fork-papers.png)](docs/images/fork-papers.png) |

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
| `npm test` / `npm run lint` | 运行全量自动化测试（408 项） / ESLint 检查 |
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
tests/        408+ Node.js 自动化单元测试与 Playwright 浏览器测试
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
