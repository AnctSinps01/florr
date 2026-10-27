# Florr 本地服务器工作区

当前继续开发和体验的版本是 **花间**。Flowrix 保留完整源码、配套产物和存档作为参考，默认不启动。二者均独立于官方 florr.io，不连接官方账号或服务器。

| 版本                 | 地址                  | 启动                                                | 适合什么                                       |
| -------------------- | --------------------- | --------------------------------------------------- | ---------------------------------------------- |
| Flowrix 开源替代     | http://127.0.0.1:3001 | 双击 `start-flowrix.cmd` 或 `npm run start:flowrix` | 更丰富的现有玩法、地图、花瓣和账户系统         |
| 花间：本目录独立实现 | http://127.0.0.1:3000 | 双击 `start-garden.cmd` 或 `npm start`              | 直接修改 JavaScript 权威服务器和 Canvas 客户端 |

要求 Node.js 22+（本次使用24.18.0），本次已安装依赖和下载预编译产物。重新下载工作区后，在本目录运行：

```powershell
npm ci --cache .cache/npm
npm start
```

Flowrix 运行仓库内已配套的 WASM 产物，不需要安装 C++ 编译器，也不需要安装其可选 WebTransport 依赖。启动器默认只监听127.0.0.1；游戏窗口打开上述地址即可。终端保持运行，Ctrl+C退出。不要同时重复启动同一端口。

## Flowrix

来源：[flowrix-io/florr_clone](https://github.com/flowrix-io/florr_clone)，下载于2026-10-25，`web` 分支，完整源码和许可证位于 `upstream/flowrix/`。

```powershell
npm run start:flowrix
```

默认端口3001。自定义端口：

```powershell
$env:FLOWRIX_PORT='3101'
npm run start:flowrix
```

上游 `npm run start_nobuild` 使用 POSIX 环境表达式，不适用于 Windows cmd；本工作区的启动器已经处理。`tools/loopback.cjs` 把 Node 网络监听绑定到本机，并把Windows数据库路径转换成WASM可识别的正斜杠路径；这是避免“能玩但存档只在内存中”的关键适配，没有修改上游生成的双端代码。服务端数据库保存在 `data/flowrix-inventory.json`，管理密钥由上游生成到 `data/admin_db_key.txt`，均不属于公开静态资源。

第一次进入会建立游客账户；使用游戏账户菜单设定用户名/密码后便于跨浏览器找回。上游有账户创建速率限制，自动化反复清空浏览器身份会消耗这个额度。正常刷新保留浏览器身份即可。

上游含完整 C++ 源码、地图与JSON图鉴。

本地管理员：先在游戏内创建自己的账户并设定名字；正常停止服务后，在 `data/flowrix-inventory.json` 的 `users` 表中找到该用户名，添加 `"admin": true`，再启动。不要在服务运行时编辑，因为内存存档会覆盖修改。管理员进入后可用皇冠图标或聊天 `/admin gui` 打开刷怪、发放花瓣等面板。详细说明见[上游管理文档](upstream/flowrix/cpp/docs/admin-dashboard.md)。验证脚本仅创建公开测试账户 `localcheck`，未给任何账户设置管理员。

**修改地图或协议后必须用其 Emscripten 工具链一起重建客户端和服务端**：内容哈希和协议版本必须配套。此次已验证的是仓库预编译产物，不是本机从C++源码重建。详细规则见上游 `AGENTS.md` 和源代码文档；根目录研究说明有项目对比。

## 花间操作与规则

可调的主体与怪物成长参数集中在 [shared/balance.js](shared/balance.js)：当前 `FLOWER_RADIUS=24`、击退参数为 `6`，感知 aggro 倍率为 `1.5`；怪物血量、伤害直接按 `MOB_RARITY_TABLE` 每阶取值（所有 mob 的基础 hp/damage 已统一为1）；半径 = `baseSize × (该阶size / 普通阶size)`，`baseSize` 默认全局 `MOB_BASE_SIZE`，单个 mob 可用 `definition.baseSize` 覆盖最低阶大小但不改变各阶比例；mob 不再保存私有 radius。出生地训练假人同样按该表展示 8 阶体型。怪物默认按 `MOB_ARMOR_TABLE` 获得固定点数护甲，单个怪物可用 `definition.armor` 私有表覆盖；伤害不超过护甲时完全无伤，毒伤不受护甲影响。怪物经验按基础 `xp × MOB_XP_TABLE[稀有度]` 结算，单个怪物可用 `definition.xpTable` 私有倍率表覆盖。改后重启服务器并刷新网页。花瓣弹簧与感知参数仍在 [shared/petal-physics.js](shared/petal-physics.js)，不覆盖手动调参。

- WASD／方向键移动，M切换鼠标跟随；左键／Space进攻，右键／Shift防御。Z打开背包，C打开合成，X打开天赋，Esc打开设置；对应面板再次触发可关闭。旧的默认操作提示不再常驻。背包默认按花瓣种类堆叠各稀有度，可切回展开模式。卡片只以右上倾斜的xN显示未装备数量，1不标注；展开模式的0库存卡立即补位，堆叠模式保留全已装备种类的灰色占位。
- 数字键1–9切换前九组主副槽，第10组按 **0**；数字小键盘也支持，长按和聊天／输入法组合态不会误切。手机短竖滑滚背包，长按约180ms后拖卡。Enter聊天。
- C打开合成工坊；同类同稀有度的**五枚未装备花瓣**尝试合成一枚高阶花瓣。普通100%，后续80%/60%/40%/25%/15%/10%；失败消耗2枚。普通点击每次向预览移入5张（不足时展示实际数量，可重复点堆叠卡继续+5），按住Shift点击可移入该种同等级全部可用卡；点击预览位可把已暂存的卡放回。原位只扣移走数量，合成结果到达后按 `consumed` 结算并归还余料，不消耗主副槽装备。
- 靠近掉落自动拾取。出生点与复活点不提供安全圈恢复或额外无敌期（`safeRadius=0`、`invulnerableUntil=0`）。死亡后点击“再次盛开”，保留背包、等级和经验，回出生点重生。
- 左上状态仅为两条胶囊，血条较长、经验较短，无背景板。经验默认显示lv，悬停显示本级已有/升级所需，支持k/m/b；[progression.js](<shared/progression.js>)的 `XP_CURVE` 从Lv1→2的15开始，早期每级×1.274取整到Lv30→31约16745，之后每级×1.1275，等级无上限。玩家基础生命/体伤也由 `PLAYER_STAT_CURVE` 提供：Lv1 216生命/27体伤，等比到Lv60的11634/1454，之后封顶但等级无上限。体伤每 0.25 秒对接触中的 mob 结算一次，并正常受护甲减免。花主体下均有小血条，自身不显示ID，他人条下左名字、右lv；lv按主副槽最高装备等级色，颜色唯一来源[rarities.js](<shared/rarities.js>)。
- 天赋总点数为等级×2，X图标右上显示剩余点数。root（1点）后分四条链：生命+20%→+100%、转速+0.1→+0.4 弧度/秒、冷却-25%→-75%、花瓣延伸+10→+30 单位（只作用于进攻/延展位，普通位和防御位为固定值），每级节点2点，先父后子，同分支只取最高阶。解锁与扣点由服务端验证并保存；购买不回血。节点定义在[talents.js](<shared/talents.js>)，布局和血条参数在[ui-config.js](<public/ui-config.js>)。
- 右侧奖励/花园巡游与最近拾取面板已移除。每5级解锁一个槽，最多10个。
- 当前地图为 **9600 × 12600**，包含六个区域：花园、沙漠、暮色森林、海洋、丛林、蚁穴地狱；区域按横纵坐标判断，旧区域整体放大约 1.5 倍，出生点仍在花园。
- 权威模拟25 tick/s，每tick统一结算碰撞和接触伤害；快照平均10次/秒，画面平滑插值。
- 花瓣弹簧、阻尼与单向吸附使用共享物理常量，保留用户手动调参。感知圈以预期轨道点为中心，而实际花瓣向范围内怪物受力；轨道仅按非空主槽均分，冷却中的已装备花瓣仍计数。`PETAL_ATTRACTION.weight` 设0关闭吸附。
- 游戏内可见界面统一Canvas绘制。背包、主副槽与地面掉落均为稀有度原色的圆角正方形卡片，装备栏没有整块白底。
- 花瓣和怪物受伤短暂沿模型轮廓闪白；花瓣耐久耗尽时复用 mob 的淡出、放大和轻微模糊动画。掉落从死亡中心用约0.26秒快速旋转散开、减速归正，落定后可自动拾取。
- 背包和装备卡片直接使用稀有度原色；背包和合成不保留卡片选中态或白边。装备卡片下方以本色显示剩余耐久，上方以同色暗版显示已消耗，reload 使用暗底和旋转扇区动画，完成后接回实时耐久。槽位卡拖起但未释放时仍挂在原槽上，耐久与 reload 继续按原槽动态；松手后才处理换位、卸下或归位。背包卡可直接装备到空槽，没有空位则回弹原位；堆叠卡不产生透视错位，取走高等级最后一张会露出仍可用的低等级卡。拖卡采用软跟随，落点按实际指针判断。副槽是主槽整体缩小版，点击槽位或数字键交换主副槽并带飞行动画；点击空槽也会把对面的卡换回来。
- 伤害数字仅显示怪物（包括独立蜈蚣节段）受到的伤害，从受伤实体中心出现；同一受伤对象和伤害类型在固定窗口累加，窗口结束后锁值。字号随伤害增长、沿随机微偏竖直的抛物线淡出，淡出阶段放大。物理红字、毒伤紫字；参数在 [public/client.js](public/client.js) 的 `DAMAGE_TEXT`。
- 出生点附近散落 8 个训练假人，对应普通到超级 8 个等级：自身无限生命、不动、无奖励；接触会正常造成伤害，花瓣也照常损耗耐久和冷却。假人会显示**当前玩家自己的 DPS**（从首次命中开始计算，6秒不受伤后重置），不同玩家互不影响；高等级假人按 `MOB_RARITY_TABLE.size` 展示体型。
- 当前共有21种花瓣、19种 mob 类型和8阶稀有度（普通到超级）；19种 mob 含训练 dummy、首领和蜈蚣类型，蜈蚣按类型计数而不是按节数拆算。类型定义与绘图按独立内容模块维护，见下方开发入口。
- 同一存档在另一窗口登录会接管连接；原窗口停止自动重试，避免互相踢出。想两人联机请用不同浏览器、浏览器配置或隐私窗口。
- 移动、HP、碰撞、冷却、掉落、等级、背包、合成和天赋均由服务器计算；客户端只提交输入和操作。

花间存档：`data/players.json`。浏览器 `localStorage` 保留48位随机身份令牌；清除站点数据会失去自动找回能力。它是本地开发身份系统，尚无账号密码找回功能。服务器每2秒原子保存，正常Ctrl+C会先保存；强制结束进程可能丢失最近2秒进度。

如需局域网体验花间，可明确设置：

```powershell
$env:HOST='0.0.0.0'
$env:PORT='3000'
npm start
```

本次未改防火墙、系统服务、反向代理或公网设置。默认保持本机访问。公网部署需另配HTTPS/WSS和正式账户方案。

## 验证

以下命令仅是手动参考；agent 须在本轮获得用户明确授权后才能运行。文档中的历史通过记录不代表当前代码已经通过验证。

```powershell
npm test
npm run test:browser
npm run test:ux
```

服务端测试覆盖权威移动、碰撞击杀、花瓣耐久、经验掉落、拾取、装备限制、合成成功/失败、任务、死亡复活、存档重启、真实双客户端WebSocket与畸形消息。测试使用 `tests/` 内独立临时存档。

浏览器测试需要项目内 Playwright Chromium：

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/ms-playwright"
$env:TEMP="$PWD/.cache"
$env:TMP=$env:TEMP
node node_modules/playwright/cli.js install chromium
npm run test:browser
```

浏览器测试自启动隔离服务器，不需要占用3000；依赖安装状态和运行结果以当前环境为准，历史通过记录不代表当前代码已经验证。截图和报告在 `artifacts/`。`node tools/inspect-flowrix.js` 检查3001的上游页面，会建立测试浏览器账户，不建议频繁重复清空身份运行。

浏览器控制台可看 `window.__florrDebug.state` / `.player` / `.metrics`。调试接口不提供绕过服务器权限的路径。网络协议说明见 `docs/PROTOCOL.md`；来源与Canvas实验见 `docs/RESEARCH.md`。

## 目录与后续修改

```text
server/                         花间 HTTP/WebSocket、存档、权威世界模拟
public/                         花间 Canvas 客户端与界面
shared/content/petals/<id>.js  花瓣类型定义、绘图、生态权重及可选行为
shared/content/mobs/<id>.js    mob 类型定义、绘图、生态权重及可选行为
shared/catalog.js               地图、稀有度与聚合导出；不是类型维护入口
shared/balance.js               主体、怪物成长与基础平衡参数
public/ui-config.js             卡片、槽位及界面通用配置
upstream/flowrix/               已部署的AGPL社区替代（含源码及预编译产物）
upstream/rrolf/                 AGPL研究参考，未编译
upstream/libreflorr/            GPL研究参考，未运行
tools/                          启动、Windows适配及浏览器验证
tests/                          世界、存档、真实WS/HTTP回归测试
data/                           运行时存档，勿公开
artifacts/                      浏览器截图及验证报告
.cache/                         npm与浏览器缓存，仅本目录
```

新对话和内容任务从以下入口开始阅读：

- [根目录 AGENTS.md](AGENTS.md)：项目总约束、任务入口和当前已确认规则。
- [内容目录规范](shared/content/AGENTS.md)：花瓣与 mob 独立类型模块的目录和接口约束。
- [项目交接](docs/PROJECT_HANDOFF.md)：当前工作区交接信息和时间快照。
- [内容开发契约](docs/CONTENT_DEVELOPMENT.md)：独立类型模块、自动发现和共享引擎协调方式。
- [内容任务提示词](docs/CONTENT_TASK_PROMPT.md)：可复用的内容开发任务模板。
- [UI 配置说明](docs/UI_CONFIGURATION.md)：卡片、槽位和通用界面参数的配置入口。

当前范围：花间是单进程共享PvE世界，未实现官方完整图鉴、海洋洞穴、交易、公会、跨服、账号恢复或官方协议；Flowrix拥有更多社区功能，但不应把它标为官方游戏。研究遇到官方Cloudflare验证，没有取得官方客户端源码或复制官方账号数据。

## 许可证

根目录自写的 `server/`、`public/`、`shared/`、`tools/`、`tests/` 采用MIT。`upstream/` 各自遵循原有许可证，**不受根MIT重新授权**：Flowrix/rrolf为AGPL，LibreFlorr为GPL。分发或对外运行修改过的AGPL版本时应按上游许可证提供相应源码。完整第三方来源见 `THIRD_PARTY.md`。

## 本机服务启停（新增）

| 服务               | 启动                                               | 保存存档后停止                                   |
| ------------------ | -------------------------------------------------- | ------------------------------------------------ |
| 花间，默认 3000    | `npm start` 或双击 `start-garden.cmd`              | `npm stop` 或双击 `stop-garden.cmd`              |
| Flowrix，默认 3001 | `npm run start:flowrix` 或双击 `start-flowrix.cmd` | `npm run stop:flowrix` 或双击 `stop-flowrix.cmd` |

停止命令可以从另一个终端执行，也适用于通过这些启动脚本在隐藏窗口启动的服务；端口修改后会自动读取实际监听地址。停止 Flowrix 只退出服务，保留上游源码、参考资料和存档。停止命令等待服务的现有退出处理完成；花间写入 `data/players.json`，Flowrix 写入 `data/flowrix-inventory.json`。Flowrix 启动终端的 Ctrl+C 也通过本机控制入口通知子进程保存退出。

启动时会在项目根目录 `.runtime/garden.json` 或 `.runtime/flowrix.json` 写入本机地址及随机控制凭证；该目录已排除版本控制，不在公开静态目录内，请勿分享凭证。控制入口仅允许本机来源、正确凭证和 `POST /__local/control/stop`，不按进程名称结束程序。退出时仅清理凭证仍匹配的本实例记录。

这些停止命令只适用于加载新版启动脚本的实例；修改前已运行的进程需要先在原终端正常 Ctrl+C 退出，再用上表命令启动。记录缺失、过期或鉴权失败时命令会说明原因，不会强杀进程；收到退出请求后超过 15 秒仍未确认退出，也会提示检查服务日志。
