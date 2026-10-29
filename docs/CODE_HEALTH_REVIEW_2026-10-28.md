# 花间代码体检报告（2026-10-28）

本文保留首次源码体检的证据与建议，历史行号对应当时源码。后续已按用户要求实施第一至第四部分，当前状态见 [修复记录](<CODE_HEALTH_FIXES_2026-10-28.md>)。B03/B04 的玩法判断已由用户明确撤销：训练假人正常伤害花盘/花瓣，也被友方索敌。B05 按用户要求实现蛋本体战斗，不采用隐藏本体伤害的旧建议。

首次体检没有修改业务代码，重点是重复实现、模块耦合、冗余特判、共享边界和能从调用链证明的问题。下面未撤销的因果描述记录的是修复前状态，不表示当前源码仍保留该问题。

审阅覆盖服务端全部三个模块、浏览器端模块与 DOM/CSS、shared 全部 62 个 JavaScript 文件（含 22 种花瓣、19 种怪物）、工具脚本和测试代码。工具与测试的审阅重点是入口、隔离、观察对象及现行接口的一致性。本轮没有运行测试、语法检查、浏览器检查，没有启停服务，也没有读取玩家存档、依赖或 upstream 参考项目。

以下“确认”表示源码和调用链能够支持结论，不表示已经在浏览器复现或取得本轮测试结果。旧测试的断言不能反过来覆盖用户当前调参。行号对应本轮审阅时的源码。

## 结论与优先级

项目并非到处都需要合并。独立内容模块、自动发现、共享圆几何、蜈蚣的独立节段以及配置兼容导出，已有合理边界。没有发现大量物种各自复制私有玩法算法的现象。

主要问题集中在三处：

1. 同一个事实有多个读取入口：类型模块与类型定义、槽位元数据与实际绘制条目、客户端状态与隐藏 DOM。
2. 通用机制的边界不完整：发送是否成功没有向调用方反馈；业务回执与可丢弃的视觉事件混在一起；共享配置反向依赖内容目录。
3. 验证代码没有跟随产品入口和数据模型迁移，既可能误报，也可能观察不到真实绘制路径。

优先级：P1 表示可能锁住关键操作或丢失必要同步；P2 表示明确的行为、呈现或验证缺陷；P3 表示低影响边界、扩展风险或维护项。架构建议与当前玩法 bug 分栏，避免混淆。

## 一、当前代码中可确认的行为问题

### B01 · P1 · 必要同步被当作可丢消息处理，合成可以永久停在等待状态

**位置：**[发送门槛](<E:/Codes/web/florr/server/index.js#L44>)、[清空事件队列与资料脏标记](<E:/Codes/web/florr/server/index.js#L304>)、[事件裁剪](<E:/Codes/web/florr/server/index.js#L321>)、[发起合成](<E:/Codes/web/florr/public/client.js#L852>)、[合成回执处理](<E:/Codes/web/florr/public/client.js#L537>)。

**触发：**连接仍存活，但某次发送时 `bufferedAmount >= 1MB`；或者一次广播中某玩家的相关事件超过 200 条，较早的合成结果被裁掉。

**因果：**

- `send` 直接跳过发送，调用方不知道跳过了。
- `profileDirty` 随后仍被设为 false。之后只有位置快照，不会自动补发这次丢掉的完整背包/天赋资料。
- 所有事件先 `splice(0)` 取走，再对每个玩家只发末尾 200 条；合成结果与命中、粒子所需的临时事件使用同一通道。
- 客户端在发起合成时置 `craftPending`，没有请求超时或按资料修订号恢复的机制。资料更新本身也不清除此标记；结果事件丢失而连接没有断开时，合成按钮会持续禁用，材料展示也不能正常释放。

**建议：**先让发送函数返回是否入队成功，仅在成功后清资料脏标记。把合成/装备/天赋结果做成带 `requestId` 的明确业务响应，与可裁剪的视觉事件分开；客户端为请求设置超时与重同步入口。这里需要统一的是“命令完成契约”，单纯抽一个发送工具函数还不够。

### B02 · P2 · 字体初始化被 CSP 拦截，是上一轮修改引入的回归

**位置：**[HTML 内联模块](<E:/Codes/web/florr/public/index.html#L12>)、[服务端 CSP](<E:/Codes/web/florr/server/index.js#L60>)、[字体变量初始化](<E:/Codes/web/florr/public/typography.js#L36>)、[DOM 字体规则](<E:/Codes/web/florr/public/style.css#L17>)。

**触发：**通过项目当前 HTTP 服务加载页面。

**因果：**`script-src 'self'` 不允许这段无 nonce/hash 的内联模块。客户端入口又已移除 `applyTypography()`，因此没有后备调用。DOM 的统一字重和描边宽度变量一直未初始化，部分颜色虽有白色回退，也不能补足字体与黑边。Canvas 的文字函数直接读取配置，不因此一并失效。

**建议：**将这段初始化放入同源外部模块，或恢复受 CSP 允许的入口调用。保留当前安全策略和唯一的 `GAME_TEXT` 参数入口，不靠放宽内联脚本权限修复。

### B03 · 已撤销 · 训练假人伤害花盘是预期行为

用户已明确训练假人可以有伤害。旧报告根据当时根规范得出的“应排除花盘伤害”建议不再适用；已同步根规范，保留正常花盘/花瓣伤害、碰撞与 DPS 结算。假人仍不死、不移动、无奖励。没有新增训练目标伤害豁免。

### B04 · 已撤销玩法判断 · 友方应攻击训练假人

两处 `MOB_TYPES[type].training` 的错层读取原本是无效排除条件。用户确认友方索敌训练假人正确，因此处理方式是删除这些排除条件，保留正常友方索敌、接触战斗、假人反击和友方死亡回充；不把读取改成有效豁免。对应回归见 [蛋与训练战斗](<../tests/egg-combat.test.js>)。

### B05 · P2 · 蛋卡提示的“伤害”不对应实际结算

**位置：**[提示窗伤害行](<E:/Codes/web/florr/public/petal-tooltip.js#L33>)、[蚂蚁蛋定义](<E:/Codes/web/florr/shared/content/petals/antEgg.js#L23>)、[甲虫蛋定义](<E:/Codes/web/florr/shared/content/petals/beetleEgg.js#L19>)、[跳过蛋本体攻击](<E:/Codes/web/florr/server/world.js#L724>)、[孵化阶级](<E:/Codes/web/florr/server/world.js#L891>)、[友方攻击数值](<E:/Codes/web/florr/server/world.js#L703>)。

**触发：**查看两种蛋卡的属性提示。

**因果：**提示窗无条件展示按花瓣倍率放大的 `stats.damage`。蛋本体不走普通花瓣战斗；实际攻击来自低一阶孵化单位的 `mobStats`。例如普通蛋显示 19，实际友方原始接触伤害为 10；稀有蛋显示 171，实际孵出的罕见友方原始伤害为 30。这里比较的是减护甲前的原始值，不把护甲差异误当错误。

**本轮处理：**用户要求蛋本体也有耐久和伤害，现已让每枚 pop 充能复用普通花瓣移动与战斗，使用定义和天赋计算真实 HP/伤害。击碎该枚只 reload，正常存活到计时结束才孵化；提示窗继续显示真实本体伤害与每枚耐久，并另列孵化信息。没有隐藏伤害行，也没有改用户基础数值来凑显示。

### B06 · P3 · 掉落过期边界在拾取与清理两处不一致

**位置：**[拾取判断](<E:/Codes/web/florr/server/world.js#L929>)、[过期清理](<E:/Codes/web/florr/server/world.js#L1067>)。

**触发：**某 tick 的世界时间恰好等于 `drop.expires`，且该 tick 恰逢快照发送时可表现出来。

**因果：**拾取用 `expires <= time`，清理却用 `<`。这个边界 tick 中，卡已经不能拾取，却仍留在世界及可能发送的快照中，下一 tick 才被清走。影响小，不属于库存丢失。

**建议：**统一过期谓词，最小修改是清理也用 `<=`。现有过期回归关注“不能捡到”，还应覆盖同一边界时实体已移除。

### R01 · 条件性可靠性缺口 · 保存失败的异常边界不一致

**位置：**[同步落盘](<E:/Codes/web/florr/server/store.js#L132>)、[join 中直接 flush](<E:/Codes/web/florr/server/index.js#L242>)、[后台保存捕获](<E:/Codes/web/florr/server/index.js#L345>)、[关闭流程](<E:/Codes/web/florr/server/index.js#L374>)。

后台保存有异常捕获，而 join 和关闭流程没有等价边界。若写入或 rename 失败，join 的 WebSocket 回调会抛出未处理异常；关闭中的 flush 失败也会跳过后续关闭步骤。没有证据表明当前磁盘正在失败，因此不把它表述成已经发生的事故。

**建议：**让存储层保持 dirty 以便重试，协议层显式处理保存失败；关闭过程用明确的错误收集和清理顺序，避免一次写盘异常阻断所有清理。不要静默宣称保存成功。

## 二、应优先收敛的复用与耦合

### A01 · P2 维护优先 · 槽位资料与实际绘制条目仍保留重叠运动状态

**证据：**[服务端槽位/环条目快照](<E:/Codes/web/florr/server/world.js#L1182>)、[两数组分别采样](<E:/Codes/web/florr/public/snapshot-buffer.js#L101>)、[真实绘制](<E:/Codes/web/florr/public/client.js#L1144>)、[真实投影](<E:/Codes/web/florr/public/client.js#L1584>)。

当前 `petals` 与 `ring` 的职责已经不同：前者是装备、耐久和冷却槽位；后者是实际绘制的运动单元，一个蛋槽可有多个单元。保留两种结构本身合理，问题是普通花瓣的位置、速度等仍在两份结构中同时发布、采样，旧消费者还会把槽位坐标当真实画面。

**方向：**保留槽位元数据与多单元映射，但让运动与实际绘制只有一个入口；死亡效果、调试探针、测试统一按绘制单元身份读取。不要把多充能单元强行压回单个槽位，也不要为了去重删除必要的装备状态。

### A02 · P2 维护优先 · 隐藏 DOM 同时充当状态容器、命令入口和 Canvas 数据源

**证据：**[面板显隐和业务布尔状态](<E:/Codes/web/florr/public/client.js#L282>)、[资料写入 DOM](<E:/Codes/web/florr/public/client.js#L624>)、[Canvas 读取合成结果](<E:/Codes/web/florr/public/canvas-ui.js#L1551>)、[Canvas 读取聊天 DOM](<E:/Codes/web/florr/public/canvas-ui.js#L1775>)、[Canvas 读取 Toast DOM](<E:/Codes/web/florr/public/canvas-ui.js#L1931>)。

IME 和语义 DOM 桥有必要保留；问题是业务状态分布于客户端变量、DOM 的 class/text/disabled 和 CanvasUI 的临时队列。改变一个入口时，必须同时知道其他表示，容易出现“按钮显示已完成，但请求仍挂起”等不同步问题。

**方向：**建立明确的 UI 状态与动作接口，Canvas 消费状态，DOM 镜像同一状态并承接焦点/输入法/无障碍。临时动画队列仍属于呈现层。先迁移合成和面板状态这类边界清楚的部分，不做一口气替换整套 UI 的重写。

### A03 · P2 维护优先 · 库存基础规则与 UI 临时预留混在不同私有实现中

**证据：**[服务端 available](<E:/Codes/web/florr/server/world.js#L307>)、[客户端 freeCount](<E:/Codes/web/florr/public/client.js#L578>)、[CanvasUI freeCount](<E:/Codes/web/florr/public/canvas-ui.js#L133>)、[存档装备占用校验](<E:/Codes/web/florr/server/store.js#L71>)、[乐观移动应用](<E:/Codes/web/florr/public/canvas-ui.js#L113>)。

多处都在计算“库存减主副槽占用”，但 Canvas 还减去正在拖起的卡，服务端还支持排除目标槽，存档加载还要修复非法装备。它们相关，但不是完全相同的操作，不能简单替换成一个参数越来越多的大函数。

**方向：**提取无副作用的装备占用统计和基础可用量计算；服务端验证、存档修复与客户端临时预留分别组合这个基础。乐观移动与权威移动共用明确的移动描述及不变量，服务器继续独立验证。当前 inventory→slot 已调用服务端 `equip`，不是三套全部重复，不能误报。

### A04 · P3 扩展阻碍 · “共享配置”反向依赖总目录

**证据：**[balance 反向导入 catalog](<E:/Codes/web/florr/shared/config/balance.js#L3>)、[catalog 顶层等待内容加载](<E:/Codes/web/florr/shared/catalog.js#L8>)、[注册器动态导入](<E:/Codes/web/florr/shared/content/registry.js#L108>)。

新增内容模块若仅想复用花盘半径等公共常量，也会通过 balance 依赖 catalog；catalog 此时正在等待该内容模块，形成顶层异步等待环。目前内容没有这样导入，所以不是当前启动故障；但公共参数无法安全供内容复用，确实会逼出私抄值或绕行。

**方向：**拆开不依赖目录的常量、按 definition 计算的纯属性函数、按 type 查询目录的适配。配置应处于依赖底层，目录适配处于上层。保留现有兼容导出，不复制第二套数值。

### A05 · P3 扩展契约 · 定义、效果输出和内容组的验证规则不一致

**证据：**[基础定义非负约束](<E:/Codes/web/florr/shared/content/registry.js#L29>)、[效果输出验证](<E:/Codes/web/florr/shared/content/petal-stats.js#L27>)、[扩展 hook 注册](<E:/Codes/web/florr/shared/content/registry.js#L67>)。

基础定义要求伤害、治疗、毒伤、移速等非负；效果合并结果只验证有限数，除 hp/reload/radius 外可放入负值。注册器也接受怪物的 `effects`、花瓣的 `behavior/presentation/encounters`，但实际消费端不使用这些错组导出，导致“注册通过、能力静默无效”。

当前 22 种花瓣没有效果 hook，现有类型也没有错放这些导出，故这是扩展边界风险，不计为当前玩法 bug。

**方向：**对效果合并后的允许字段复用同一数值契约，并按内容组拒绝不适用的扩展。不要在每个物种私有代码里补校验。

### A06 · P3 清理 · 复制的无效脚手架应删除，不应再提成公共方法

**证据：**例如 [sand](<E:/Codes/web/florr/shared/content/petals/sand.js#L20>)、[heavy](<E:/Codes/web/florr/shared/content/petals/heavy.js#L20>)、[claw](<E:/Codes/web/florr/shared/content/petals/claw.js#L21>) 保留未用的相位、摆动参数、`phase/walk` 计算及全量绘图导入。另 [世界清理循环](<E:/Codes/web/florr/server/world.js#L1069>)仍清理没有实际写入消费者的 `petal.hits` 遗留状态。

涉及同类花瓣脚手架的种类为 sand、shell、coral、claw、fang、pearl、dahlia、yucca、heavy、pincer、web、wing。各类型的有效外观参数仍应由类型维护。

**方向：**删除确认未使用的导入、变量和状态维护。这里没有需要共享的有效动画算法，抽公共工具只会把死代码搬家。

### A07 · P3 性能复用候选 · 空间候选查询没有共享给索敌与花瓣处理

**证据：**[友方全表索敌](<E:/Codes/web/florr/server/world.js#L670>)、[普通怪物目标查找](<E:/Codes/web/florr/server/world.js#L974>)、[花瓣构造全量障碍](<E:/Codes/web/florr/server/world.js#L719>)、[已有圆身体空间网格](<E:/Codes/web/florr/shared/mob-bodies.js#L134>)。

拥挤解算已有空间网格，但索敌和花瓣候选查询仍各自扫描集合；多人、多充能召唤后，多个阶段重复过滤同一批空间实体。本轮没有性能采样，不能给出已测的卡顿比例或把它说成当前卡顿的唯一原因。

**方向：**把圆形实体的空间候选索引和查询做成可复用能力，按模拟阶段构建或更新，最终接触仍做圆与圆判定。各索敌策略保留自己的目标资格和距离规则；不能用一个 tick 起点的过期索引硬服务所有移动后的查询。

## 三、验证代码本身的问题

这些结论来自静态调用链和断言比对，本轮没有运行对应脚本或采集失败日志。

### T01 · P2 · 浏览器验收入口仍依赖已经替换的交互

**证据：**[已注册脚本](<E:/Codes/web/florr/package.json#L14>)、[旧合成流程](<E:/Codes/web/florr/tools/browser-check.js#L43>)、[不存在的 Canvas tab](<E:/Codes/web/florr/tools/ux-check.js#L175>)、[旧键位与稀有度浮层](<E:/Codes/web/florr/tools/canvas-v3-check.js#L30>)、[按钮辅助的 disabled 断言](<E:/Codes/web/florr/tools/canvas-test-utils.js#L33>)。

旧流程点背包卡后直接合成；现在点卡会优先自动装备，合成需要先暂存材料，未暂存时按钮禁用。其他入口仍查找当前 Canvas 不再创建的 `craftTab/bagTab` 命中区域，或发送 B/H/O 旧快捷键。按现行代码推导，这些脚本会在早期步骤失败或等待超时，后半段联机、重连、存档等验收不能据此宣称覆盖完成。

**建议：**迁移到当前 Z/C/X/Esc、独立面板和 `craft-cell-*` 暂存流程，共用当前动作/命中区域辅助。修测试，不恢复已删除的产品界面。

### T02 · P2 · 白闪探针用宽高猜实体类型，滤掉所有当前怪物样本

**证据：**[过滤条件](<E:/Codes/web/florr/tools/canvas-effects-check.js#L59>)、[怪物采样断言](<E:/Codes/web/florr/tools/canvas-effects-check.js#L225>)、[当前正方形怪物边界](<E:/Codes/web/florr/public/ui-config.js#L293>)、[缓存表面生成](<E:/Codes/web/florr/public/game-effects.js#L441>)。

探针以“正方形就是花瓣”作区分，怪物采样跳过 `width === height`。当前怪物边界为 100×100，统一缩放后仍为正方形，真实怪物样本会全部被过滤。因此即使白闪正确，怪物统计也不能通过相应断言。

**建议：**根据实际实体/缓存层身份分类，而非猜图像形状。该探针会被多份验收复用，修一处公共辅助即可。

### T03 · P2 · 假人回归 fixture 在接触断言前就构造出非法坐标

**证据：**[fixture](<E:/Codes/web/florr/tests/accumulated-regressions.test.js#L49>)、[定义不含 radius](<E:/Codes/web/florr/shared/content/mobs/dummy.js#L18>)、[非有限坐标拒绝](<E:/Codes/web/florr/server/world.js#L503>)。

测试使用 `MOBS.dummy.radius` 计算位置，但当前半径来自 `mobStats`，该属性不存在，结果是 NaN；生成怪物时即被拒绝，后面的耐久损耗断言不会执行。

**建议：**从当前共享属性解析取半径，先断言 fixture 坐标有效，再验证行为。不能把这种 fixture 失败误判为花瓣耐久机制坏了。

### T04 · P2 · 一部分断言仍锁定旧数值模型

**证据：**[治疗倍率断言](<E:/Codes/web/florr/tests/content-hooks.test.js#L107>)、[当前治疗公式](<E:/Codes/web/florr/shared/content/petal-stats.js#L17>)、[旧怪物成长断言](<E:/Codes/web/florr/tests/accumulated-regressions.test.js#L83>)、[当前表驱动属性](<E:/Codes/web/florr/shared/config/balance.js#L71>)。

明确例子：定义 `heal=2`、传入 `scale=4`，效果 hook 没覆盖 heal，却断言结果为 4；当前公式结果为 8。怪物测试仍按旧指数公式和定义上的私有 radius 断言，而当前按稀有度表和 baseSize 解析。

**建议：**测试迁移到当前规则。验证公式的用例使用明确的局部输入；验证产品配置的用例以当前配置契约为依据。不要为了修断言回退用户调参。

### T05 · 重要覆盖缺口 · 运动与防穿透探针没有观察实际绘制对象

**证据：**[平滑采样槽位](<E:/Codes/web/florr/tools/smoothing-check.js#L133>)、[防穿透采样槽位](<E:/Codes/web/florr/tools/ux-check.js#L329>)、[运动单测 fixture](<E:/Codes/web/florr/tests/snapshot-buffer.test.js#L35>)、[实际 ring 绘制](<E:/Codes/web/florr/public/client.js#L1144>)。

平滑和防穿透探针读 `player.petals`，实际绘制与投影读 `player.ring`；现有运动单测 fixture 也没有 ring。因此即使这些指标正常，也不能证明多充能条目或本次统一环条目采样正常。平滑脚本还主要检查样本量、帧数、输入，没有对应运动跳变质量门槛。

**建议：**按槽位和充能单元身份测量实际 ring，覆盖普通与多充能共同路径、出生、结束、换装及不同到包间隔。明确哪些脚本只是诊断采样，哪些必须对行为质量作断言。

## 四、需要规则依据才能判定的问题

### D01 · 死亡施毒者是否保留击杀、经验与掉落归属

**证据：**[毒伤致死传递施毒者](<E:/Codes/web/florr/server/world.js#L1017>)、[奖励对象筛选](<E:/Codes/web/florr/server/world.js#L568>)、[掉落保护归属](<E:/Codes/web/florr/server/world.js#L593>)。

普通贡献者必须仍 alive，但 killer 只要存在就会被追加。因此施毒者死亡但未断线时，持续毒伤杀死怪物后仍可能得到击杀、经验和掉落保护。这个路径可以从代码确认；“死亡助攻不算、持续伤害击杀仍算”也可能是有意设计，不能仅凭两处条件不同就认定 bug。

**本轮处理：**保留并明确现有资格：死亡但仍连接的施毒 killer 可得击杀、经验和保护掉落，死亡助攻不追加，断线施毒者对象已移除则不恢复归属。已在 [战斗回归](<../tests/egg-combat.test.js>) 覆盖这些分支，没有擅改奖励语义；用例尚未执行。

### D02 · 小地图与世界画面采用不同的位置时间基准

**证据：**[世界画面采样](<E:/Codes/web/florr/public/client.js#L1566>)、[可见 Canvas 小地图读最新快照](<E:/Codes/web/florr/public/canvas-ui.js#L1055>)。

世界位置走延迟插值，小地图标记直接读最新到达的快照，因此标记按状态包更新，并可能领先于世界位置。时基差异是事实，但现有约束只要求方形、等比例映射，没有明确要求两者同一呈现时刻，故不直接列为确定玩法 bug。

**本轮处理：**两个地图入口注入主体同一份 renderedScene，包含同一延迟采样位置和已处理的死亡成员过滤；保留方形与等比例映射，不再各自选择最新原始快照。尚未做运行画面验证。

## 五、建议的处理顺序

1. 先修 B01 的业务响应可靠性和 B02 初始化回归；B03/B04 按用户确认保留假人伤害与敌对性，清理无效排除，不添加豁免。
2. 同步修 T01–T04，使已有验收与现行产品契约一致；补齐 T05 的实际绘制路径观察，以及本轮关键 bug 的有意义回归用例。执行仍遵守用户当轮授权。
3. 沿实际依赖收敛 A01–A03：绘制运动入口、UI 状态、基础库存规则。每次只迁移一条垂直调用链，保留兼容入口直到消费者迁完。
4. 调整 A04 的配置依赖层级，再收紧 A05 扩展契约；最后清理 A06 死脚手架。
5. 单独修提示窗真实属性和掉落边界，不借机改平衡、经验、物种画法或已删除的界面。

## 六、没有判为缺陷的内容

- 类型模块自动发现与大部分内容所有权已经成立；不存在为了每个新增物种修改中央绘图判断链的普遍现象。
- 蜈蚣各圆节独立状态、出生外观身份与断链身份分离，在本轮已查调用链中一致；服务器约束和客户端插值修复职责不同，不能仅因算法相似就合并。
- 根目录配置 facade 是兼容导出，实际值维护在 config；这是单一数值来源，不是两份配置。
- inventory→slot 的服务端移动已经复用 `equip`，没有证据支持把全部装备入口说成相互独立的重复实现。
- 蛋的充能/孵化生命周期与普通花瓣不同，这些能力差异应保留；运动共享不意味着删除所有能力条件。
- `clamp` 等短小纯函数在几处重复，不是本轮的主要成本，单为消除这种重复建立大 utils 层收益很低。
- 存档入口使用 `Object.hasOwn` 校验内容 ID，已排除把目录对象原型属性直接当作存档类型绕过的候选。

首次体检阶段没有修改业务代码。后续已按用户最新规则实施第一至第四部分，逐项状态见 [修复记录](<CODE_HEALTH_FIXES_2026-10-28.md>)；实现和验证源码已保存，但未运行测试、语法、浏览器或应用检查，没有启停服务，也不将历史通过记录当作当前结果。
