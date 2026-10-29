# 新对话交接：花瓣与 mob 批量修改

记录日期：2026-10-27。本文供新对话和新子 agent 建立上下文；用户本轮要求优先。**数值是交接时源码快照，不是固定回写目标。修改前先读取当前文件，保留用户此后手调的值。**

## 阅读顺序

1. [根 AGENTS.md](<../AGENTS.md>)：全项目约束、检查与服务操作授权。
2. [内容目录 AGENTS.md](<../shared/content/AGENTS.md>)：类型归属、绘图与行为边界。
3. [CONTENT_DEVELOPMENT.md](<CONTENT_DEVELOPMENT.md>)：导出字段、hook 上下文、可复制示例及自动发现机制。
4. 本轮指定的类型文件和真正需要使用的共享接口。
5. 涉及界面时，再读 [UI_CONFIGURATION.md](<UI_CONFIGURATION.md>)。

[CONTENT_TASK_PROMPT.md](<CONTENT_TASK_PROMPT.md>) 是可复制的批量任务模板。历史研究、地图扩展与验证文档只作背景，不替代当前规范和源码。

## 最新补充：状态条、经验与天赋

- 2026-10-29 花瓣跟随改为名义轨道运动帧内的相对误差积分：刚度300、阻尼8保留，1200只限制额外追赶；普通/蛋充能共用平移、公转和向心前馈，扩收环仍由弹簧处理，总位移继续扫掠碰撞。掉卡出生与拾卡事件均可靠投递；每张掉卡按权威时刻单独映射年龄，避免全局特效钟超前时直接跳过飞行，保留原曲线/缓存/拾卡淡出。ant翅膀与口器共用原快慢speed和相位。已补运动、掉卡、迁移与径向卡面回归源码，仅静态审阅，未执行测试、浏览器/应用检查或服务操作。

- 2026-10-28 体检第一至第四部分修复见 [修复记录](<CODE_HEALTH_FIXES_2026-10-28.md>)；[原报告](<CODE_HEALTH_REVIEW_2026-10-28.md>) 保留历史证据，不再代表当前未修清单。训练假人伤害和敌对性是用户明确要求，旧 B03/B04 判断已撤销。
- 蚁穴 antHole 与 queen 是普通自然小怪，已删除 boss 与固定 encounters，不再原位定点重生或显示首领红点；当前数值、类型 ID 与画法保留。训练假人仍不死、不动，但伤害花盘、花瓣和友方，并被友方正常索敌。
- 普通花瓣与每枚 pop 蛋共用 active unit 身份、运动和圆形战斗；蛋有真实 HP/伤害，击碎只回充该枚，不孵化；正常活到计时结束才生成友方。ring 是唯一位置/速度/受伤与死亡模型源，槽位只保留卡面元数据，蛋槽卡继续按充能数量离散显示。
- 新共享层为 [equipment.js](<../shared/equipment.js>)、[空间索引](<../shared/spatial-index.js>)、[数值契约](<../shared/content/stat-contract.js>)、[命令协议](<../shared/protocol.js>) 与 [UI state](<../public/ui-state.js>)。balance 配置已无目录依赖，按类型查询只留上层适配。协议详情与兼容/去重窗口见 [PROTOCOL.md](<PROTOCOL.md>)；未知结果仅同步资料，不自动重发消耗命令。
- 字体通过同源外部 bootstrap 初始化，保留 CSP 和当前手调；两个地图入口与主体共用 renderedScene。新增和迁移了回归源码，本轮未执行测试、浏览器/应用检查或服务操作。

- 2026-10-28 普通文字审阅：关闭按钮、空槽加号、主副槽标签及首屏旧绿灰文字已收敛到普通文字色；姓名输入placeholder显式使用共享色。`paintText`第7参显式传填色，省略时默认`UI_COLORS.ink`，不继承之前绘图留下的`fillStyle`；等级/伤害/聊天语义色与用户指定颜色必须显式保留，禁止全局强制刷白。首屏独立初始化typography，不等待游戏内容目录。字体/描边/字号/布局和用户手调以当前源码为准。此项完成了源码入口梳理，未做浏览器或测试验证。

- 2026-10-28 环上运动修复：多充能花瓣的条目此前在服务端快照中把vx/vy写死为0，客户端也绕过普通槽位的位置回写。现在所有`ring`条目共用 [snapshot-buffer.js](<../public/snapshot-buffer.js>) 的位置采样/新生过渡与 [client.js](<../public/client.js>) 的圆形防穿透投影，移除了按`item.ring`跳过位置处理的分叉；槽位`petals`保留装备/冷却元数据。快照发布实际charge速度，旧零速但位移样本使用通用线性兼容。新条目从所属玩家采样起点进入共用过渡，不引用未来条目的先进位置；已消失条目不从历史复活。没有新增egg类型ID分支或独立动画参数，充能/孵化/数值未改。未执行测试或浏览器验证；真实速度同步属于服务端变更，需用户应用后刷新。

- 状态条已缩小：左上血条246×28、经验182×23，主体小条56×8；红色残影通过`damageHeightRatio=0.7`比绿色细且垂直居中。设置、右侧UI和槽内卡名白色填充，黑描边仍共用`GAME_TEXT`，分组填色在`UI_TEXT_FILL`。
- 右侧奖励/花园巡游已完全移除，前后端不再维护quest或领取入口；最近拾取面板也已移除，不要恢复，存档已有物品不回收。

- 血条统一覆盖玩家HUD/主体与所有mob，使用 [status-bars.js](<../public/status-bars.js>)：粗黑边和黑空槽，绿当前HP、红延迟受伤残影；HP立即变化，红层停留后追赶。红绿两端都圆头，丝血渐小渐淡，不按稀有度改血色。mob下方左名字、右等级名称且右字使用等级色；仍保留showLabel节段标签规则。
- 全游戏字体与黑边统一使用 [typography.js](<../public/typography.js>) 和UI配置 `GAME_TEXT`：Segoe UI/700，`outlineRatio` 当前用户手调0.10，线宽按实际字号算；HUD、提示窗、玩家/mob、伤害数字、数量角标和DOM不再维护各自描边。限宽文字按均匀缩后字号算，避免压扁导致黑边比例失真。血条颜色/残影时长在 `STATUS_BAR_STYLE` / `HEALTH_TRAIL`，mob尺寸在 `MOB_STATUS`。

- 左上无背景板的血条/较短经验条均为胶囊形，名字字号较大；经验平时显示lv，悬停显示本级已有/本级所需，数字支持k/m/b。主体下有小血条；本人不显示ID，他人血条下左名字右lv，lv取主副槽最高装备稀有度色。
- 等级色唯一入口 [rarities.js](<../shared/rarities.js>)；经验曲线入口 [progression.js](<../shared/progression.js>) 的 `XP_CURVE`：Lv1→2为15，早期每级×1.274、取整到Lv30→31约16745，之后每级×1.1275并取整；等级无上限。profile.xp是本级余量，旧档超过门槛按新曲线结转，不降级。
- 玩家基础生命/体伤也由 [progression.js](<../shared/progression.js>) 的 `PLAYER_STAT_CURVE` 提供：Lv1 216生命/27体伤，等比到Lv60的11634/1454，Lv60后数值封顶但角色等级无上限。体伤每 `PLAYER_BODY_HIT_INTERVAL`（0.25秒）对接触 mob 结算一次，并受护甲减免。
- X天赋面板：总点数=等级×2，图标数量角标显示剩余，复用库存角标。定义在 [talents.js](<../shared/talents.js>)：root花费1点，后续生命/转速/冷却/花瓣延伸/花瓣生命五条链各3–5个节点、每节点2点，先父后子；结果服务端校验并保存到profile.talents。
- 天赋同分支只取最高已解锁档位，不连乘。基础生命由 `PLAYER_STAT_CURVE.health` 提供，乘生命天赋后再加花瓣额外生命；转速天赋直接给总公转速度加固定弧度/秒，冷却天赋按 `基础reload × (1 - reloadBonus)` 缩短 petal cooldown（最高 -75%），延伸天赋只给**进攻/延展位**的轨道半径加固定单位，普通位和防御位使用 `PETAL_ORBIT` 中的固定基础值；花瓣生命天赋乘每片花瓣的最大耐久（最高+300%）。购买不治疗、不重建花瓣。
- [ui-config.js](<../public/ui-config.js>) 新增PLAYER_HUD、PLAYER_STATUS、COUNT_BADGE、TALENT_LAYOUT。协议见 [PROTOCOL.md](<PROTOCOL.md>)，配置见 [UI_CONFIGURATION.md](<UI_CONFIGURATION.md>)。本轮未执行测试或浏览器验证，服务端修改需要用户应用后刷新。

## 配置入口

- 浏览器 UI/场景/实体特效/客户端时序统一在 [`public/ui-config.js`](<../public/ui-config.js>)；新增的 `UI_PALETTE`、`PANEL_ART`、`SCENE_ART`、`PLAYER_ART`、`MOB_ART`、`MINIMAP_ART`、`DAMAGE_TEXT`、`MOB_DEATH`、`PARTICLES`、`EFFECTS`、`PETAL_TOOLTIP`、`CLIENT_TIMING`、`AUDIO` 都在该文件内按注释分区。绘制路径坐标和循环索引仍留在绘制函数中，避免把几何数据变成不可读的配置表。
- 客户端与服务端共用的玩法/时序值在 [`shared/config/`](<../shared/config/>)：`balance.js`、`simulation.js`、`progression.js`、`talents.js`、`rarities.js`、`petals.js`、`craft.js`。根目录同名的 `shared/balance.js` 等只做兼容 re-export，实际值只维护一份。
- 每个 mob / petal 的颜色、线宽、尺寸和动画参数放在该类型文件顶部的 `const ART = Object.freeze({...})`，只属于该类型，不进入 UI 配置或共享目录。这样新增类型不会增加公共配置，也不会让所有物种共享一份“外观常量”。
- 修改 UI/内容绘制后刷新页面；修改共享玩法文件、类型集合或行为后需要用户应用服务端变更。未授权时不运行检查或启停服务。

## 当前工程准备情况

开发对象是本目录的“花间”，游戏地址为 `http://127.0.0.1:3000`；不是修改参考仓库 `upstream/flowrix`。Node 服务端权威计算移动、生命、碰撞、冷却、装备、合成和掉落；浏览器使用原生 ES 模块与 Canvas。

交接时已有22种花瓣和19种 mob 类型，含训练假人和首领；蜈蚣的独立节段不是额外类型。真实类型集合始终以目录为准，不维护本文中的手工注册清单。

| 工作内容 | 源码入口 |
| --- | --- |
| 花瓣定义、图案、可选效果 | `shared/content/petals/<id>.js` |
| mob 定义、图案、掉落、生态、可选行为与遭遇 | `shared/content/mobs/<id>.js` |
| 自动发现与契约约束 | [registry.js](<../shared/content/registry.js>) |
| 低层绘图辅助 | [drawing.js](<../shared/content/drawing.js>) |
| 花瓣效果属性计算 | [petal-stats.js](<../shared/content/petal-stats.js>) |
| 聚合目录、地图、稀有度和合成规则 | [catalog.js](<../shared/catalog.js>) |
| 花盘半径、击退、mob 成长与两阵营固定索敌距离 | [balance.js](<../shared/balance.js>) |
| 花瓣弹簧、感知与单向吸附 | [petal-physics.js](<../shared/petal-physics.js>) |
| 共享圆形几何与碰撞 | [mob-bodies.js](<../shared/mob-bodies.js>) |
| 卡片、槽位、布局、输入与动画通用配置 | [ui-config.js](<../public/ui-config.js>) |

新增普通类型不需要向公共客户端、世界主循环或聚合目录手写类型分支。模块自己的 `definition`、`draw`、`spawns`、`behavior`、`effects`、`presentation`、`encounters` 按契约导出；不要把一套尚未实现的机制只写进说明文字。

## 批量与多 agent 分工

- 协调者先把用户清单映射到具体 ID、目标文件、外观/数值/行为/掉落的修改范围；不要凭中文名字另建重复类型。
- 每个子 agent 独占若干类型文件，收到本轮目标、文件列表、必读入口和验证授权范围。子 agent 不依赖父对话的隐含记忆。
- 保留已有文件名、`order`、未要求修改的属性、用户手调值和其他人的修改。类型 ID 关联存档、装备、掉落与同步，不随显示名称改变。
- 掉落跨类型协作先约定 ID，分别由文件拥有者修改。共享机制由协调者或单一集成 agent 统一实现接口，避免所有人同时修改公共文件。
- 类型模块不能反向导入目录/注册器造成循环。hook 使用文档中的上下文服务，不复制整个世界循环，不依赖未承诺的私有成员。
- 反馈列出已修改类型、真实实现的效果、公共接口变化和未验证的部分。不存在的机制不能宣称已可用。

## 不能被批量重绘或调参意外覆盖的约定

- 所有真实碰撞体是圆形；图案可以有椭圆、腿、触角和阴影，碰撞不能随轮廓改成长方形或胶囊。怪物局部 −X 为前，绘图基准半径24，实际缩放由外层处理。
- 蜈蚣按每个圆形节段独立处理生命、伤害、命中、死亡与掉落；恒定连接距离为相邻半径之和，所有节段仍参与圆形碰撞。只有逻辑头 aggro，其余节沿前节保持距离。`partIndex` / `partCount` 保持出生图案，断链只改变 `chainIndex` 等行为身份。
- 螃蟹的身体前后较窄、横向较宽；前钳在 −X 面，步足向后扫动并交替运动。仙人掌和蚁穴等静止对象不随机转向。
- 白闪沿模型轮廓显示；伤害数字只显示 mob（含蜈蚣节段），不显示花盘和花瓣受伤。拾取/掉落卡共用缓存，避免逐帧重复画图案或实时模糊。
- 感知以花瓣预期轨道点为中心，向怪物施力的是实际花瓣，不反向拖动怪物或感知圆。按非空主槽分配轨道；reload 中的普通花瓣仍占轨道位，蛋类按未孵化充能占位，已孵化生物不占位；环上只在 `pop` 阶段绘制蛋，reload 中不绘制，卡面 charge 单独显示。蛋类结束后等待 `definition.egg.popDelay`（默认0.7秒）孵出低一阶同类生物并强制黄色；蛋卡耐久=（`count` − reload中数量）/`count`，即pop中或对应ant存活才计耐久，蚂蚁蛋ID已迁移为 `antEgg`，默认数量由模块的 `BASE_BODY_COUNT` 维护（当前4），实际主体数由共享解析器读取，卡面从顶部绕中心等分；甲虫蛋默认1枚椭圆，同样使用通用径向入口。旧库存和主副槽 `egg` 在资料加载时迁移并合并同阶拥有量。
- 击败超级 mob 时向所有玩家发送聊天公告，文字使用超级稀有度颜色；传说蚁穴和蚁后不再发送 boss 击败提示。玩家死亡时清除其全部友方蚂蚁。
- 蛋孵出的单位是友方：不与玩家或玩家花瓣碰撞/伤害，和 mob 敌对并索敌，索敌距离同敌对 mob，固定为 `MOB_AGGRO_RADIUS=207.36` 世界单位，与种类、稀有度和体型无关；远离玩家超过 `ALLY_RECALL_RADIUS` 时召回，没有目标时也向玩家靠拢。友方与 mob 每 tick 按接触对结算 `ALLY_MOB_COMBAT_STEPS`（默认1）次，一个 mob 可被多个友方围攻，一个友方也可被多个 mob 同时攻击。友方死亡不给经验、不掉落，只让对应蛋充能重新 reload。
- 出生安全圈禁用，出生/复活不加额外无敌。训练假人不死、不移动，但接触会正常伤害玩家，并让花瓣损耗和 reload。小地图保持正方形，世界等比例显示。
- 背包快捷键为 Z、合成为 C、设置为 Esc；不要根据旧 README 中曾出现的 B/H/O 恢复键位。

## 最近完成的 UI 行为

这些是已落地代码的约定，不是本次内容任务需要重做的功能：

- 槽位卡片上暗下本色，按边框内高度线性显示消耗/剩余耐久；边框厚度与耐久内边距联动。
- reload 使用暗底和角速度 `nω`、`(n+1)ω` 两射线之间的本色扇区，`ω=2π/reload时长`。暗色由 RGB 各通道固定减量并截断到0–255产生，alpha 不变。完成后接回耐久显示。
- 从槽里拖起且未松手，卡仍实时读取来源槽的耐久与 reload；松手后的换位、卸下、归位使用原有去向规则。
- 背包和合成不保留选中白边。背包点卡优先空主槽、再空副槽，无空位则抬起放回。堆叠无透视偏移，取走高等级最后一张会露出剩余低等级卡。
- 合成普通点击每次向预览暂移5张，不足时展示实际可用数量；重复点同一堆叠继续移入，Shift 暂移全部。展示位不是持久选中状态，点预览位可返还；完成后清空，按服务端 `consumed` 精确返余；普通失败5−2返3。等待合成结果时即使关闭面板也先保留材料，结算后返余，避免提前返还已经消耗的卡。
- 合法 requestId 命令统一返回 `commandResult`，现代合成在同一消息内携带权威 profile 和 result，不再额外发旧 craft 事件；无 ID 客户端仍兼容可靠 profile/events 流。只按请求归属完成等待，无关 error 不清 pending；超时先 syncProfile，重同步失败转重连，不自动重试消耗。reload 快照含剩余 `cooldown`，不能只靠 ready 开关伪造进度。
- 参数统一在 UI 配置入口；绘图代码保留旧两常量的兼容 re-export，不另存一份参数。

## 当前手调数值快照

**以下只帮助识别旧文档差异，后续一律以当前源码为准，不能据此“恢复默认”。**

| 位置 | 交接时数值 |
| --- | --- |
| [balance.js](<../shared/balance.js>) | 花盘半径20；玩家基础移速 `PLAYER_BASE_SPEED=165`；受击击退 **6**；索敌距离固定为 `MOB_AGGRO_RADIUS=207.36` 世界单位，敌对 mob 与友方单位相同，与种类、稀有度和体型无关；所有移动 mob 默认速度 `MOB_BASE_SPEED=60`，`definition.speed` 可私有覆盖；mob 血量/伤害按 `MOB_RARITY_TABLE` 的每阶表取值（所有 mob 基础 hp/damage 已统一为1，表值即最终值，普通到超级各一行）；半径 = `baseSize × (该阶size / 普通阶size)`，`baseSize` 默认 `MOB_BASE_SIZE`，mob 私有 `definition.baseSize` 可覆盖最低阶大小、不改变比例；mob 不保存私有 radius；`MOB_ARMOR_TABLE` 提供按阶固定护甲，mob 私有 `definition.armor` 可覆盖；毒伤不吃护甲；mob 经验使用 `definition.xp × MOB_XP_TABLE`，mob 私有 `definition.xpTable` 可覆盖；`MOB_GROWTH` 仅作超范围兼容 |
| [petal-physics.js](<../shared/petal-physics.js>) | 吸附 `radiusMultiplier=4.5`、`weight=56`；其他弹簧和接触参数也按当前源码保留 |
| [ui-config.js](<../public/ui-config.js>) | `CARD_RELOAD_SPIN_N=3`、`CARD_DARKEN_AMOUNT=42`；有卡边框2.6，空卡边框1.6，内边距派生为1+2.6/2=2.3 |

历史聊天中曾使用过击退12、暗色减量48、旋转参数2等值，均不代表现在应使用的值。

## 生效与验证边界

- 纯 UI 配置或图案修改：刷新浏览器加载新模块。
- 新增/删除类型，或修改定义、掉落、生态权重、遭遇、行为、效果等服务端加载内容：由用户应用服务端变更并刷新页面。服务端 ES 模块不会因页面刷新自动重新加载。
- 未获得本轮明确要求，不运行测试、语法检查、浏览器验证或其他应用检查，不自行启动、停止或重启服务。文档中的示例命令不是执行授权。
- 独立内容架构较早阶段曾有测试通过记录；随后卡片交互与 UI 配置整理没有执行新一轮测试/浏览器验证，不能把历史通过结果当作当前已验证。
- 最初交接整理只修改文档；此后状态/经验/天赋及本次体检第一至第四部分已写入源码，范围见 [修复记录](<CODE_HEALTH_FIXES_2026-10-28.md>)。新增及迁移的验证代码尚未执行，本次没有服务操作。
