# superShell · super-shell-client

基于 **Tauri 2 + React 19 + xterm.js** 的 SSH 终端客户端。终端区域在视觉与交互上对齐
VS Code（Dark Modern / Light Modern 设计令牌），终端内核、连接管理与 AI 面板按分层架构组织，
可通过设置在内置演示（Mock）与 Java(Spring) 服务之间切换。

---

## 1. 能力概览

### 终端

- **xterm.js 内核**：WebGL 渲染（失败自动回退 DOM）、Unicode 11 宽度、Fit、Search、
  WebLinks、Serialize（导出日志）。
- **会话与视图解耦**：终端实例按「标签」而不是「组件挂载」管理。分组拖拽、标签切换、
  跨分组移动都不会重建实例，回滚缓冲与正在运行的输出保持连续。
- **VS Code 默认外观**：14px / lineHeight 1 / block 光标 / 不闪烁 / scrollback 1000 /
  最小对比度 4.5 / 左侧 20px gutter / 14px 滚动条 / 编辑器分组 1px 分隔线。
- **拖拽吸附分屏**：标签与整组都可以拖拽；指针在分组边缘 25%（保底 40px）内会吸附到
  左 / 右 / 上 / 下，中心区域为「并入该分组」；落在标签上显示插入竖线并排序。
  角落（左下、右上等）按归一化距离取更近的一条边，与 VS Code 的 5 区判定一致。
- **查找**：`Ctrl+F`，支持区分大小写 / 全词 / 正则（`Alt+C/W/R`），`Enter` / `Shift+Enter`
  上下跳转，实时 `n/m` 计数。
- **剪贴板**：`Ctrl+Shift+C/V`、`Ctrl+C`（有选区时复制，无选区保持 SIGINT）、
  `Ctrl+V`、`Shift+Insert`；多行 / 超长粘贴先确认；行尾补位空白自动清理；
  LF/CRLF 归一为终端回车且不自动执行最后一行。
- **右键菜单**：复制 / 粘贴 / 全选 / 查找 / 清屏 / 清空回滚 / 向右/向下拆分 /
  重新连接 / 复制会话 / 导出日志 / 关闭。
- **字体缩放**：`Ctrl+=` / `Ctrl+-` / `Ctrl+0` 或 `Ctrl+滚轮`，不影响其他标签。
- **配色方案**：VS Code（跟随外观）、One Dark、Dracula、Nord、Monokai、
  Solarized Dark/Light、GitHub Light。
- **明暗切换过场**：状态栏 / 标题栏的配色切换按钮（语义图标 `color-mode`）、命令面板切换主题时，
  克隆当前界面并套用目标主题，以左上角为圆心用 `clip-path` 圆形裁剪向右下角扩散
  （320ms 线性）——圆内是**可读的目标主题界面**（终端为带 ANSI 颜色的 DOM 快照 + 块状光标），
  圆外保留原界面；扩散结束后同步切换真实主题（含所有 xterm 实例）并淡出克隆层（100ms）。
  克隆层会逐项对齐当前这一帧的状态，否则过场里会出现"状态跳变"：
  滚动位置（`scrollTop` 必须在挂到文档后写，脱离文档时赋值会被裁成 0）、
  表单值 / 选中项、`:hover` 与 `:focus-visible`（克隆层没有指针，会退回未交互样式；
  连"父级 hover 才露出的子按钮"如 `.xl-server-row:hover .xl-server-row__more` 一起补）、
  正在播的 CSS 动画相位（负 `animation-delay` 对齐）。
  另外整段过场期间会临时冻结 CSS `transition`（`html.xl-theme-freeze`）：
  否则切换瞬间每个按钮会各自渐变 100ms，看起来就是"按钮闪一下"。
  尊重 `prefers-reduced-motion`，模态打开时退化为瞬时切换。
- **快捷命令**：侧栏「快捷命令」面板，点击即发送多行命令；支持
  `{{time}}` `{{date}}` `{{host}}` `{{clipboard}}` `{{selection}}` 模板变量；
  条目可增删改、按使用频率排序。

### 连接与会话

- 服务器分组、搜索、颜色标记、双击连接、连接探活、右键菜单、表单校验。
- **新建/编辑连接分两段**：基础（名称、地址、端口、账号、认证方式）默认展开，
  高级（连接超时、保活间隔、登录后执行、压缩、严格主机密钥、备注）挂在
  「高级设置」二级标题下，展开后字段直接铺在同一张表单上（不套灰卡片），
  超长内容由表单自身滚动。
- **执行命令浮层**（服务器右键「执行命令…」或命令面板）：直接调
  `/api/v1/ssh/terminal/exec`，一次性执行、只看输出，复用已建立的终端会话。
- 连接生命周期与终端会话分离：`connect → openTerminal → write/read/resize → close → disconnect`。
- 断线 / 认证失败落到分组错误态，可重试；关闭有前台进程的标签先确认。

### AI 助手

- 智能体列表来自 `/api/v1/query_ai_agent_config_list`，会话由 `/create_session` 建立。
- **流式优先**：`/chat_stream` 逐事件接收；连接失败 / 空响应时自动降级到 `/chat`
  一次返回，并在过程栏标注「普通会话」。
- **执行过程 = 一行运行摘要 + 24px 披露行**（视觉对齐 DeepSeek Harness）：
  顶部 33px 显示「执行中 12.4s · 2 次工具调用 · 2 个子智能体」，执行中自动展开、
  结束后自动收拢成一行；展开后「深度思考 / 每次工具调用 / 每个子 agent」各占一行，
  行内是「图标 + 标题 · 摘要 ↗」，再点开才铺细节。
- **整块透明底**：不套卡片、不叠二级底色，层级只靠字号（13 / 12 / 11px）、字重与三级墨色区分。
- **流光用双层扫光**（`TextShimmer`）：遮罩 + `transform` 位移走合成层，
  1.5s `steps(48)` 循环、末尾 1/3 静止，真正无缝无限循环；`prefers-reduced-motion` 下自动关闭。
- 会话消息带 `terminalSessionId`：同一台机器上打开的终端就是 Agent 的执行目标。

---

## 2. 目录结构

```
src/
├─ services/                 # 领域服务（不依赖 React）
│  ├─ api/
│  │  ├─ index.ts            # API 门面：按设置切换实现，终端可快照传输层
│  │  ├─ httpApi.ts          # Java 服务实现（SuperShellApi）
│  │  ├─ http/
│  │  │  ├─ client.ts        # fetch 封装、统一响应、超时/取消
│  │  │  ├─ ssh.ts           # /api/v1/ssh 连接 CRUD / connect / check
│  │  │  ├─ terminal.ts      # /api/v1/ssh/terminal + 50ms 轮询传输
│  │  │  └─ agent.ts         # Agent 列表 / 会话 / SSE 流
│  │  └─ mock/               # 内置演示实现（mock shell、种子数据）
│  └─ terminal/
│     ├─ XtermEngine.ts      # xterm 实例：渲染器、插件、尺寸、键位、剪贴板、查找
│     ├─ registry.ts         # 标签 → 实例注册表（跨挂载复用）
│     ├─ terminalOptions.ts  # 设置 → xterm options、粘贴归一化
│     ├─ terminalThemes.ts   # 配色方案（VS Code registry 值）
│     └─ quickCommands.ts    # 快捷命令执行 / 模板渲染
├─ components/
│  ├─ workspace/             # 分屏网格、标签、终端视图、查找、拖拽、右键菜单
│  ├─ sidebar/               # 连接列表、连接表单、快捷命令面板
│  ├─ settings/              # 设置对话框（通用 / 外观 / 终端 / AI / 权限 / 关于）
│  └─ ...
├─ stores/                   # zustand：ui / server / terminal / chat / approval / quickCommand
├─ types/                    # 领域类型与 API 契约（settings、terminal、api…）
└─ utils/                    # 纯函数：网格、SplitView 算法、快捷键匹配、校验
```

### 设计约束

- **依赖倒置**：页面与 store 只依赖 `SuperShellApi` 契约；Mock 与 HTTP 是同一契约的两个实现。
- **单一职责**：`XtermEngine` 只管终端实例；`paneDrag` 只管指针拖拽；`dropZones` 是纯几何；
  `editorGrid` 是纯树结构；`services/api/http/*` 只做协议适配。
- **开闭**：新增 API 方法不需要改门面（Proxy 转发）；新增配色 / 快捷命令 / 设置项都是数据驱动。
- **无循环依赖**：终端内核不 import store；快捷键通过纯函数 + `xl:shortcut` 语义事件解耦。

---

## 3. Java API 契约

后端默认地址 `http://localhost:8091`，统一响应 `{ code, info, data }`，`code` 为
`0000`（兼容 `0` / `200`）表示成功。

### SSH 连接 `/api/v1/ssh`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/create_connection` | 创建连接（body 见 `SshConnectionPayload`） |
| POST | `/update_connection` | 更新连接 |
| POST | `/delete_connection?connectionId=` | 删除 |
| GET | `/get_connection?connectionId=` | 单条查询 |
| GET | `/connection_list?userId=default` | 列表 |
| POST | `/connect?connectionId=` | 建立 SSH 连接 |
| POST | `/disconnect?connectionId=` | 断开 |
| — | ~~`/check_connection`~~ | 后端未提供；探活改为 `connect` + 列表状态回读 |

### 终端 `/api/v1/ssh/terminal`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/open` | `{connectionId, cols, rows}` → `{sessionId, initialOutput}` |
| POST | `/write` | `{sessionId, input}`（前端 10ms 合批） |
| GET | `/read?sessionId=` | 轮询输出缓冲（50ms） |
| POST | `/resize` | `{sessionId, cols, rows}`（仅在 cols/rows 变化时发送） |
| POST | `/close?sessionId=` | 关闭会话 |
| POST | `/exec` | `{sessionId, command}` → `{output}`，一次性执行 |

轮询连续 3 次失败或返回包含 `[连接已断开]` 时判定断连并写入提示。

### AI `/api/v1`

`query_ai_agent_config_list`、`create_session`、`chat`（非流式）、`chat_stream`
（JSON 行事件流，`ResponseBodyEmitter` 输出）。

| event | 字段 | 前端处理 |
| --- | --- | --- |
| `thinking` | `content` / `fullText` | 追加到「深度思考」正文，逐字显现 |
| `sub_agent` | `agentName` / `status` | 过程栏登记子智能体（dispatched / done） |
| `text` | `content` / `fullText` | 直接替换为当前步全文 |
| `tool_call` | `toolCallId` / `toolName` / `status` | 过程栏新增一条工具（执行中） |
| `tool_result` | `toolCallId` / `content` / `status` | 回填结果与成功/失败 |
| `round_end` | `stepInfo.currentStep/maxSteps` | 更新步数 |
| `done` | `content` / `result.stopReason` | 收尾，记录耗时 |
| `error` | `content` | 标记失败并保留已收到的内容 |

`: heartbeat` 注释行由解析层忽略。

> 后端尚未提供的 AI 会话历史、提示词优化、审批回传，前端做了本地兜底并在代码中标注，
> 接口就绪后替换 `httpApi.ts` 对应函数即可。

---

## 4. 设置

| 分区 | 内容 |
| --- | --- |
| 通用 | 自动重连、登录后执行命令、数据源（Mock / HTTP）、服务地址 |
| 外观 | VS Code Dark Modern / Light Modern |
| 终端 | 字号、行高、字间距、光标样式/闪烁、渲染器、配色、选中即复制、右键行为、多行粘贴确认、平滑滚动、回滚缓冲、响铃（终端字体为硬编码等宽栈，不可更改） |
| AI 助手 | 默认模型 / 智能体 |
| 权限规则 | 权限模式与规则列表 |

设置持久化在 `localStorage`（`xl.ui.v1`，v2 迁移自 v1），终端设置保存后热更新，
不重建实例、不清屏。

---

## 5. 快捷键

| 快捷键 | 行为 |
| --- | --- |
| `Ctrl+K` / `Ctrl+Shift+P` / `F1` | 命令面板 |
| `Ctrl+B` | 切换主侧栏 |
| `Ctrl+Shift+A` | 切换 AI 面板 |
| `Ctrl+Shift+E` | 连接列表 |
| `Ctrl+Shift+Q` | 快捷命令 |
| `Ctrl+`` | 聚焦终端 |
| `Ctrl+T` / `Ctrl+W` | 新建 / 关闭终端标签 |
| `Ctrl+Shift+5` / `Ctrl+Shift+3` | 向右 / 向下分屏 |
| `Ctrl+PageUp` / `Ctrl+PageDown` | 切换标签 |
| `Ctrl+F` | 终端查找 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | 字体缩放 / 重置 |
| `Ctrl+,` | 设置 |

> 焦点在终端里时快捷键同样生效：xterm 会停止事件冒泡，引擎命中后转成
> `xl:shortcut` 语义事件交给主视图执行（等价 VS Code keybinding 服务）。

---

## 6. 开发与测试

```bash
pnpm install
pnpm dev          # http://localhost:1420
pnpm build        # tsc + vite build
pnpm test         # vitest：吸附几何 / 网格树 / 设置归一化 / HTTP 客户端 / 终端选项 / 快照
pnpm tauri dev    # 桌面壳
```

对接后端（`D:\idea projects\super-shell-server`，默认 `:8091`）：

```bash
# 需要 MySQL 与 AI Key，后端启动后前端默认就连它
export SUPER_SHELL_DB_PASSWORD=...
export SUPER_SHELL_AI_API_KEY=...
mvn -pl super-shell-server-app spring-boot:run

curl http://127.0.0.1:8091/api/v1/query_ai_agent_config_list
```

设置 → 通用 → 数据源可以在「Java 服务 / 内置演示」之间切换；服务地址改动即时生效
（终端实例在创建时快照传输层，旧会话不受影响）。

端到端验证脚本在 `tmp/`（Playwright + 本机 Edge，仅本地使用）：

- `tmp/behavior.mjs`：终端输入输出、分屏、拖拽合并、查找计数、右键菜单、快捷命令、
  设置热更新、标签关闭释放实例、控制台零错误。
- `tmp/drag-extra.mjs`：标签换序插入线、下方吸附、整组拖拽合并。
- `tmp/http-api-test.mjs`：起一个假 Java 服务，验证连接列表、会话打开、输入发送、
  轮询输出、resize、关闭的完整链路。
- `tmp/ssh-crud-test.mjs`：真实后端上的连接增删改查、高级参数落库、连接失败提示。
- `tmp/thinking-test.mjs`：真实后端的深度思考链路——thinking 逐字累积、过程栏先于正文、
  回答完整落地、展开可见思考原文。
- `tmp/chat-fallback-test.mjs`：拦截 `chat_stream` 验证自动降级到 `chat`。
- `tmp/theme-reveal.mjs`：主题圆形揭示的克隆内容、终端文本快照、换色时序、连点与减弱动效。
- `tmp/theme-fidelity.mjs`：克隆层与当前帧的一致性——消息滚动位置、hover 态颜色、
  终端彩色快照与光标块、双向切换、过场期间无二次变色（逐帧采样）。
- `tmp/theme-flicker.mjs`：逐帧采样所有按钮的 computed style，统计"变了两遍"的元素。
- `tmp/theme-hover-subtree.mjs`：父级 hover 控制子按钮显隐的场景 + 切换同步耗时。

---

## 7. 已知边界

- **思考内容的来源**：`thinking` 事件由后端从模型响应的 `reasoning_content` 采集后下发
  （`ReasoningTap` 在 RestClient 上旁路解析——Spring AI 1.1.8 自己会把这个字段丢掉）。
  模型需支持推理通道（当前配置 `deepseek-reasoner`）；换成非推理模型时不会产生思考事件，
  过程栏只显示执行中的流光与工具/子 agent 统计。
- **工具调用流水**：工具在 Spring AI 内部执行，ADK 事件里拿不到
  `function_call` / `function_response`，因此前端**不虚构**工具条目；
  子智能体产出（`ssh_diagnosis_result` / `ssh_change_result`）会以 `sub_agent` 事件上报。

- 演示模式（Mock）的终端是本地模拟 shell，不产生网络连接。
- 四分之一分屏在二叉分组树里无法表达（VS Code 同样只提供 4 向拆分），
  角落拖拽取更近的一条边。
- AI 会话历史 / 提示词优化 / 审批决策在后端接口就绪前由前端兜底。
- SFTP、端口转发、会话日志录制等 electerm 能力依赖后端文件通道，暂未包含。
