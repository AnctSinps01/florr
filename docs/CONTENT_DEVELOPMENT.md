# 独立内容开发

开始批量任务前先读[根规范](<../AGENTS.md>)、[内容目录规范](<../shared/content/AGENTS.md>)与[项目交接](<PROJECT_HANDOFF.md>)。可复用任务模板见 [CONTENT_TASK_PROMPT.md](<CONTENT_TASK_PROMPT.md>)。本页约定模块接口和示例；数值示例不是覆盖当前手调值的默认表。

花瓣和怪物以单类型模块开发。新增普通内容只增加自己的类型文件，不需要编辑中央类型清单、绘图分发分支或客户端主循环。

## 文件归属与自动发现

- 花瓣：`shared/content/petals/<id>.js`。
- 怪物：`shared/content/mobs/<id>.js`。
- 低层 Canvas 图形辅助：[drawing.js](<../shared/content/drawing.js>)。
- 发现、验证和顺序：[registry.js](<../shared/content/registry.js>)。

文件名就是持久类型 ID，必须匹配 `^[a-z][A-Za-z0-9_-]*$`。保持所有已有 ID 不变：背包存档、装备、掉落和网络快照用这些 ID 关联。辅助文件用 `_` 开头，发现器会忽略它；不要把无关可执行代码放入类型目录。

Node 在模块初始化时扫描两个目录并加载类型。浏览器读取服务器由同一份启动清单生成的虚拟 `manifest.js`，再加载相同模块。没有手工维护的 import 列表，也不需要 bundler。**新增或移除类型文件后，由用户重启服务，再刷新页面**。只刷新浏览器不会改变服务端已经加载的物种集合。

每个模块可以导出 `order`。已有内容保留原顺序；新类型省略时默认排序值为10000，同序再按 ID 排序。一般不需要为新类型调整其他模块的 `order`。

多智能体并行时，每个开发者只拥有分配给自己的类型文件，自己的 `definition`、绘图、刷怪权重、局部行为一起提交。共享引擎、世界规则、绘图辅助、物理求解器由集成任务修改。不要为了加一个物种，让所有开发者同时修改一个公共数组或大段类型判断。

## 模块的基础导出

| 导出 | 要求 | 用途 |
| --- | --- | --- |
| `definition` | 必需 | 名称、颜色、基础属性，怪物还包括掉落ID |
| `draw(ctx, entity, time, def)` | 必需 | 只绘制该类型的归一化图案 |
| `order` | 可选 | 显示及枚举顺序 |
| `spawns` | 怪物可选 | `{ garden: 2, jungle: 1 }`，生态ID对应整数权重 |
| `showLabel(entity)` | 可选 | 是否显示引擎绘制的名字，如蜈蚣仅在逻辑头显示 |
| `behavior` | 怪物可选 | 初始化、更新、死亡前处理、快照与约束的扩展 |
| `effects` | 花瓣可选 | `bonuses` 和 `onHit` 效果扩展 |
| `presentation` | 怪物可选 | `afterSample(ctx)` 修正当前类型的插值后呈现 |
| `encounters` | 怪物可选 | 固定遭遇数组或 `(bounds) => 数组`，由引擎管理生成与重生 |

`definition` 不重复写 `id`；注册器从文件名赋予身份。必需的 `name`、`zh`、`color` 是非空字符串。花瓣 `hp`、`reload`、`radius` 必须为有限正数；怪物只要求 `hp` 为有限正数。两类都必须提供有限且非负的 `damage`；速度、治疗和其他定义数值不能为负数或无穷大。基础定义和效果合并后的数值共用 [stat-contract.js](<../shared/content/stat-contract.js>) 的约束。

扩展必须放在对应内容组：`spawns/showLabel/behavior/presentation/encounters` 属于怪物，`effects` 属于花瓣；放错组时注册器报出类型路径，不静默忽略。`effects.bonuses` 只允许返回 `damage,hp,reload,radius,heal,bonusHp,poison,speed,spin,pickupRadius` 数值字段，不能替换 egg 等能力配置或注入符号字段。收到的 stats 是冻结浅拷贝，返回结果仍需满足相同正值/非负/有限约束。

花瓣的 `definition` 只写基础值；稀有度成长由 `RARITIES[rarity].scale` 在 `petalStats` 中统一应用，不在每个花瓣文件里维护各阶数值。可选 `definition.egg={ count, mob }` 声明蛋类：`count` 个独立充能和孵化目标 mob ID；`count` 必须为正整数，不再使用固定pop间隔。当前蚂蚁蛋、甲虫蛋的基础 `hp=1`、`damage=0`，继续沿用现有稀有度和生命天赋成长，不新增生命表。reload结束后进入在环 `pop` 状态，未受到正伤害就持续保留；一旦受到正伤害，命中的该枚立即破壳孵化，即使本次伤害致命或仍有剩余生命。蛋类按未孵化充能占轨道位，环上只在 `pop` 阶段绘制蛋、reload 中不绘制；卡面 charge 由卡槽独立显示。已孵化的友方单位使用 `rarityStatIndex(蛋等级)-1`（最低普通），因此唯一与永恒蛋均孵出超级友方，生命/伤害沿用原物种规则，大小统一取 `ALLY_SIZE_TABLE`，并保留强制黄色外观；友方死亡后才让对应充能重新 reload。卡面与环上单枚图案由模块的 `draw` 同时处理 `entity.ring`。怪物同理：`definition` 只写基础 `hp / damage`，当前所有 mob 的这两个基础值统一为 1，因此 `MOB_RARITY_TABLE` 的 hp/damage 就是各阶最终值；各阶倍率由该表统一提供。半径 = 默认最低阶半径 × `definition.baseSize` × (当前阶size / 普通阶size)；`baseSize` 是倍率，`1.0` 表示默认大小，省略按 `1` 处理，不改变各阶比例。mob 不再保存私有 `radius`。

稀有度显示ID为普通0至超级7、唯一（Unique）8、永恒（Eternal）9；颜色只在 [rarities配置](<../shared/config/rarities.js>) 维护。唯一与永恒共用第8属性阶，`rarityStatIndex(9)=8`，通用数值表只新增一行。无私有覆盖的花瓣伤害、耐久、治疗、毒伤、最大生命加成及基础拾取半径，保留Super基准3倍的默认成长；reload、碰撞半径、接触权重及能力数量沿用原有固定语义。移速/公转直接按归一化属性阶0..8取公共或私有表；`effects.bonuses` 在通用成长后以实际属性阶调用一次，私有结果直接覆盖，不再额外乘3。所有私有属性表提供9项，唯一与永恒同取索引8，可独立设置，不能通过读取Super项后乘3代替。自然刷怪和掉卡仍封顶Super，唯一只能由全服归属事务发放，永恒由Super概率合成发放；两者都是终止合成档。配方统一使用 [craft.js](<../shared/craft.js>) 的 `getCraftRecipe` / `craftTargets`，不能仅按 `rarity+1` 推断产物。

花瓣可选 `definition.contactWeight` 覆盖 [接触配置](<../shared/config/contact.js>) 的 `CONTACT_MOTION.petalWeight`（默认1）。该值为非负有限的接触权重系数，有效权重为 `radius² × contactWeight`；所有稀有度使用同一个系数，不乘生命/伤害的稀有度倍率、不按阶查表。系数越大，花瓣自身退让越少、mob分担越多；0表示花瓣只被推、不推动mob。省略字段才使用全局值，不能填null或无效数值，也不能通过 `effects.bonuses` 按阶覆盖。例如在某花瓣的基础 `definition` 中加入 `contactWeight: 3` 即可让该类型所有等级都使用三倍接触权重。

普通花瓣可用 `definition.bodyCount` 声明基础主体数（正安全整数，缺省1），用 `definition.bodyOrbitRadius` 指定卡面主体中心距离（非负有限数，缺省使用定义radius），`draw` 仍只画一个主体，由通用呈现器从正上方按实际数量等分。当前 [light.js](<../shared/content/petals/light.js>) 的基础主体数为5；每个普通主体独立移动、碰撞、受伤、破碎和reload，卡的移速、公转、治疗、加血等被动仍按卡计算一次。

蚂蚁蛋的正式ID为 `antEgg`，模块为 [antEgg.js](<../shared/content/petals/antEgg.js>)；基础数量只在模块 `BASE_BODY_COUNT` 配置，定义通过 `egg.count` 引用。服务端、卡面与提示共用 [multi-body.js](<../shared/presentation/multi-body.js>) 的 `resolvePetalBodyCount(definition, entity, talentState)`：先取权威 `entity.bodyCount / eggCount`，无权威数量时从 `definition.bodyCount / egg.count` 得到基础值；基础>=2才加duplicate档位，基础1不受影响，不能将已解析数量再次加成。库存堆叠 `entity.count` 与物理主体数无关。Duplicate分支仅两级 `duplicate1 / duplicate2`，均需2点、接在root后顺序解锁，分别提供总计+1/+2主体；不是1级加1、2级再加2。购买/撤回只增删末尾主体，保留已有主体的生命、位置和冷却；新增主体进入reload，删掉的蛋对应友方一并释放，不通过天赋刷新现有身体。卡槽快照发布实际总主体数；每个独立ring条目显式 `bodyCount:1`，避免五主体卡在环上被重复画25次。

多主体花瓣卡面统一复用 `drawRadialBodies / radialBodyLayout`：单主体居中，多主体从正上方 `-π/2` 起按 `2π/n` 绕中心等分。图案只调主体自身半径（或自身形状尺寸）与中心距离；模块按自身尺寸绘制，通用排布只接收 `{orbitRadius}` 并平移至各中心，不限制外边界、不设置最小间隙，也不因数量或重叠自动缩放。蚂蚁蛋卡面使用模块的 `cardRadius / cardOrbitRadius`，保留当前手调值；甲虫蛋保留自身椭圆尺寸，也使用该通用入口。卡面缓存键包含实际主体数，装备和拖动卡读取运行时数量，掉卡/拾卡沿用相同图案与数量维度。

功能花瓣可通过非负 `pickupRadius` 提供拾取**半径**加成。基础拾取半径在 [balance 配置](<../shared/config/balance.js>) 的 `PLAYER_PICKUP_RADIUS`（当前95）维护；各主槽加成相加，副槽不生效，与现有移速/公转被动一样在 reload 期间保留。新增 [磁铁](<../shared/content/petals/magnet.js>) 用本模块私有九项 `PICKUP_RADIUS_TABLE` 配合 `effects.bonuses` 直接提供每阶拾取半径加成；索引0–7初值为160、280、400、520、640、760、880、1000，索引8初值3000由唯一与永恒共用，所有项均可独立修改。私有结果不乘生命/伤害倍率，也不在顶阶再次乘3；旧 `definition.pickupRadius` / `pickupRadiusPerRarity` 配置入口已移除。敌对甲虫的掉落池包含磁铁，每张从四项中均匀抽取（磁铁单抽25%，不是每只必掉）；甲虫自然刷新于沙漠、森林和丛林，友方甲虫死亡不掉落。放大范围仍遵守掉落归属、可拾取时间和过期守卫，沿用原拾卡动画与可靠事件投递。

`definition.extend` 是可选布尔能力，默认允许延展；`false` 表示进攻/延展时仍取 `PETAL_ORBIT.normal`，不应用延伸天赋，普通与防御位仍按既有规则处理。轨道半径按每片声明选择，普通花瓣和多充能蛋共用同一计算路径，不在世界循环添加类型ID判断。磁铁声明 `extend:false`，碰撞与实际运动仍沿用普通花瓣的共享流程。

普通花瓣和蛋的每个物理充能共用轨道运动前馈。服务端每帧向 [petal-physics.js](<../shared/petal-physics.js>) 提供目标位置及可选 `target.motion={startX,startY,startVx,startVy,endVx,endVy}`，在名义轨道的世界轴误差空间积分原弹簧，包含花主体平移、切向和向心运动。`PETAL_MOTION` 的刚度300、阻尼8保持现值；提供运动帧时，`maxSpeed=1200` 只限制额外追赶速度及位移，不截断正常公转；没有运动帧的旧调用保留原世界速度上限。帧首和帧末使用同一本帧环距及槽位相位，因此延展、收拢或重排由弹簧误差处理，不作为瞬时携带位移。运动帧只在本次 update 的临时 Map 中传递，不持久化、不加入快照；ring继续发布真实世界速度。吸附仍以名义轨道点感知，实际总位移经过完整候选范围查询；接触由共享强力逐步解开，扫掠只守卫高速穿过整圆，不把已重叠条目投影到表面。无接触时保留整步解析弹簧，有接触候选时按接触配置细分并插值同一运动帧。

所有友方共用 [balance 配置](<../shared/config/balance.js>) 的 `ALLY_SIZE_TABLE`，按友方自身稀有度索引（蛋孵化后已经低一阶），不再读取敌对表的当前阶 size。保留原八阶尺寸，新增第8属性行取Super的3倍；显示等级9先经 `rarityStatIndex` 映射到8，不新增第二行。后续可单独调整，超出已知表范围沿用最后一项。半径由 `resolveAllyRadius` / `allyRadius` 统一解析：友方默认最低阶半径为 `MOB_BASE_RADIUS × BASE_MOB_SIZE × ALLY_SIZE_TABLE[0]`，公共基础倍率 `BASE_MOB_SIZE` 当前为1；物种声明了私有 `definition.baseSize` 时，沿用其最低阶绝对半径，不重新解释字段单位。最终半径为 `最低阶半径 × (ALLY_SIZE_TABLE[rarityStatIndex(rarity)] / ALLY_SIZE_TABLE[0])`，不读取敌对稀有度表。生命、伤害和护甲继续沿用原物种规则，敌对大小解析保持原样。

友方半径在统一生成入口、类型 `behavior.initialize` 之前确定；多节初始化必须沿用该半径计算节距，不得生成后再单独缩放。碰撞、快照、绘制和死亡动画均消费实体的同一个 `radius`，客户端不重复乘友方表；蛋本体和卡片仍用花瓣自身尺寸。

怪物 `definition.drops` 是已注册花瓣 ID 的数组。`spawns` 权重是0至1000的安全整数，0表示不加入该生态的随机池。固定首领和训练对象可以不导出随机权重。不要同时把固定首领放入普通随机池，除非这是明确的设计要求。

怪物默认使用 `MOB_ARMOR_TABLE` 的按阶固定护甲；`definition.armor` 可选，提供后完全覆盖该类型的全局护甲表。护甲是固定点数：实际伤害 = `max(0, 来伤 - armor)`，来伤不超过护甲时不扣血、不触发受伤效果；毒伤不吃护甲。普通至Super的私有短表仍沿用最后一项；唯一/永恒共用索引8，私有表未提供该项时取Super结果的3倍。

怪物经验为 `definition.xp × MOB_XP_TABLE[rarityStatIndex(稀有度)]`，其中表项是按阶基准经验，`definition.xp` 是该物种的独立经验倍率。当前所有可奖励mob的基础xp统一为1，因此实际获得经验等于表值；以后只改某物种的xp即可得到不同倍率，例如xp:2为两倍经验。`definition.xpTable` 可选，提供后完全覆盖该类型的全局基准经验表，仍乘该物种xp；最终奖励四舍五入。保留 `definition.xp: 0` 和 `training:true` 的零经验语义，友方单位死亡仍不发经验。普通至Super的私有短表仍沿用最后一项；唯一/永恒共用索引8，私有表未提供该项时取Super表值的3倍。

## 绘图与碰撞契约

引擎负责定位、旋转、按稀有度尺寸缩放，以及阴影、白闪、血条、名称、死亡效果和卡片背景。模块只画自己的形状：

- 怪物局部 **−X 朝前**，主体使用半径24的基准空间。引擎按实际 `radius / 24` 缩放，不能在模块里再做一次世界尺寸缩放。
- 花瓣使用约24×24的图案空间，外层已经施加旋转；不要重复调用 `rotate(time)`。
- `time` 是动画秒数，减少动态效果时可能为0。动画应允许 `time=0` 且输出静止图案。
- 使用 `ctx.save()` 与 `try/finally ctx.restore()`，平衡所有嵌套状态，不污染调用者的变换、透明度或颜色。
- 避免使用全局 `document`、`window`、浏览器图层或网络。模块会同时被 Node 加载，但真正绘制由浏览器执行。
- 图案需要保持在引擎约定的白闪绘制边界内，当前怪物通用边界为 `[-50,-50,100,100]`。更大图案应先扩展明确的引擎契约，而不是被裁掉后继续加画。

所有实际碰撞体都是圆形。腿、触角、爪和阴影不是额外碰撞箱，不能通过图案轮廓改变碰撞。蜈蚣每节是独立圆形实体，使用恒定节距和圆形碰撞共同约束。

所有已有实体碰撞对采用 [contact-forces.js](<../shared/contact-forces.js>) 的强接触力，不按整份重叠量直接挪至相切；允许短暂压缩，再逐帧推开。跨类型参数只在 [contact.js](<../shared/config/contact.js>) 的 `CONTACT_MOTION` 调节：`stiffness` 为接触刚度，`normalDamping` 只抵制接近方向速度，`drag` 衰减独立推速，`maxImpulse / maxSpeed` 限制异常响应，`petalWeight` 为全等级共用的花瓣接触权重系数，`maxStep` 用于花瓣接触子步。它们不修改轨道弹簧或吸附配置。

`accumulateCircleContact(a,b,{radiusA,radiusB,fixedA,fixedB,bounds,dt,velocityA,velocityB})` 只累计 `pushVx/pushVy`，不改位置。每对圆每步只注入一次响应，随后 `integrateContactMotion` 按指数衰减积分独立推速；不能在关节循环内重复注力。`velocityA/B` 是可选的真实总世界速度；默认 `body.vx/vy` 表示本步控制/约束速度，再加独立推速，不能用上帧快照速度重复反馈。mob之间（包括友方）的冲量按 `radius²` 逆权重分配：A分担 `rB²/(rA²+rB²)`，B分担 `rA²/(rA²+rB²)`，等径均分、大体型较少。固定对象不动；按当前推速预测本步墙边容量，受限份额转给另一方，积分后清被墙挡住的外向推速，不在墙内储能。

可选 `weightA/weightB` 是半径平方的额外系数，默认都为1；使用系数后以有效权重代替上述 `r²` 分担。`boundsA/boundsB` 默认继承 `bounds`，可单独为null以免限制允许跨地图边缘的花瓣。`dt` 控制本次采样的响应强度，`integrationDtA/integrationDtB` 默认等于dt，只用于预测各自下一次实际积分的墙边容量；mob反冲延后到世界步时，必须传世界步长，不能用花瓣子步高估容量。

花瓣对敌方mob采用双向接触力，普通花瓣、蛋的每枚pop充能及蜈蚣各独立节共用同一流程；固定/训练对象不动。世界为 `advancePetal` 的第七参数传 `{weight, bounds, obstacleStep, onObstacleImpulse}`，分别提供解析后的 `contactWeight`、mob边界、mob下一次统一积分步长与真实碰撞圆推速回调。没有回调的独立静态障碍调用仍视为固定物。花瓣反冲进入自身世界速度，mob反冲累加到真实圆的 `pushVx/pushVy`，留给下一世界步统一积分一次，不能在每个花瓣子步里再次积分mob。查询速度只叠加本花瓣阶段新增的反冲，避免把已进入实际速度的旧推速再次反馈。

花盘对敌方mob仍使用单向障碍受力，不新增与友方、其它花盘或其它花瓣的碰撞。花盘在花瓣模拟前积分接触位移，并将该平移计入目标运动帧；伤害仍使用本步采样过的接触，且跳过已被花瓣击杀的mob。原受伤击退距离转换为独立推速冲量，逐帧释放，死亡/重生清残留推速。快照只发布积分后的实际世界速度，不发布私有推速。

多节按各节半径单独受力。相邻节距仍是连接关节的硬约束，链头驱动保留；关节迭代与碰撞力完全分离。非邻接节段不再被服务端或客户端硬挤开；客户端保留真实软压缩，只重建相邻节距，不以绘图投影替代权威接触力。

模块可以导入低层 [drawing.js](<../shared/content/drawing.js>)，以及不依赖内容目录的 [balance 配置/纯解析](<../shared/config/balance.js>)，不能反向导入 [catalog.js](<../shared/catalog.js>)、按类型查目录的 [balance 适配](<../shared/balance.js>) 或注册器。这会产生“目录加载类型、类型反过来加载目录”的循环。跨类型效果通过引擎传入的上下文接口取得，不要在模块顶层读取全局目录。

蛋的每枚pop充能与普通花瓣共用移动和接触查询，但本体基础伤害为0；任何正接触伤害均让该枚立即破壳并孵化，无伤或零伤害不触发。不能再等待计时结束，也不能将受伤破壳改成直接reload；对应友方死亡后才回充。环条目和命中以 `unitKey` 区分同槽充能，不能以槽号把所有蛋同时判死。槽卡充能显示仍按未进入 reload 的数量离散计算。

蚁穴 antHole 和 queen 已取消 boss 与固定 encounters，作为普通自然生态小怪，不再原位定点重生或显示地图首领红点。训练假人仍不死、不移动，但正常伤害花盘、花瓣和友方，也是友方索敌目标；不新增训练伤害豁免。

## 类型私有绘制配置

每个类型文件可以在导入之后、`order` / `definition` 之前声明一个冻结的 `const ART = Object.freeze({...})`，集中存放本类型专用的颜色、线宽、图形尺寸、动画速度和生态外观参数。它只在本文件内使用：

- 不要把 mob / petal 的颜色、线宽或尺寸放进 `public/ui-config.js`、`shared/config/` 或其他公共文件；公共配置只属于跨类型规则。
- 不要把多个类型的外观合并成一个共享样式对象。共享文件只保留无默认样式值的通用绘制函数。
- 定义、掉落、生态权重、行为和稳定 ID 仍在各自模块中维护；`ART` 只负责视觉值，不参与存档或网络协议。
- 修改 `ART` 或纯绘制代码后刷新页面即可；修改定义、行为、掉落或类型集合时仍需要应用服务端变更。

## 新增普通花瓣示例

创建 `shared/content/petals/dew.js`，即可被发现。以下示例只使用已有属性，没有引入新的行为或物理机制：

```js
import { oval, BORDER } from "../drawing.js";

export const definition = {
  name: "Dew",
  zh: "露珠",
  color: "#bbdfed",
  damage: 7,
  hp: 18,
  reload: 1.8,
  radius: 8,
  heal: 0.6,
  description: "轻盈的露珠提供少量治疗。",
};

export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    oval(ctx, 0, 0, 8, 9, def.color, BORDER, 1.4);
    oval(ctx, -2, -3, 2, 2, "#ffffffaa", null);
  } finally {
    ctx.restore();
  }
}
```

示例属性是说明，不是对现有平衡的修改。花瓣还需要一种可获得的来源；在负责该怪物的任务中，为它的 `drops` 添加 `dew`。如果两个开发者分别负责该花瓣与怪物，先约定 ID，再各自编辑自己的文件。

## 新增普通怪物示例

创建 `shared/content/mobs/dewBug.js`：

```js
import { oval } from "../drawing.js";

export const definition = {
  name: "Dew Bug",
  zh: "露珠虫",
  color: "#86b3a0",
  hp: 72,
  damage: 11,
  speed: 42,
  xp: 16,
  drops: ["basic", "dew"],
};

export const spawns = { garden: 1, jungle: 2 };

export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    oval(ctx, 0, 0, 24, 24, def.color, "#3e4938", 2);
    for (const side of [-1, 1])
      oval(ctx, -15, side * 7, 2, 2, "#263e31", null);
  } finally {
    ctx.restore();
  }
}
```

这个怪物沿用通用移动、由 `MOB_AGGRO_RADIUS` 配置的固定世界单位索敌距离、接触伤害、独立生命与掉落。敌对 mob 与友方单位使用相同索敌距离，与种类、稀有度和体型无关；索敌中心与蜈蚣仅逻辑头触发 aggro 的规则保持原样。

通用仇恨使用 [balance配置](<../shared/config/balance.js>) 的 `MOB_TARGET_LOCK_SECONDS`（当前3秒）。首次从范围内的合法候选随机选择，并锁到本次截止时间；期间即使其他目标更近也不切换、不延长截止。到期有其他候选时随机换一个，只有原目标则继续并开始新一轮锁定。目标死亡、离开范围、断线或变为不合法阵营时立即重选；友方远离主人需要召回时优先召回并清锁。候选按实体去重，不按碰撞圆重复加权；训练假人仍是友方合法目标，静止物种不因此开始移动。仇恨目标及截止时间只存于服务端运行态，不加入快照或存档。

移动速度默认使用全局 `MOB_BASE_SPEED`；`definition.speed` 可提供全等级固定的私有绝对值覆盖。权重只写在自己的文件，地图不维护一份重复的怪物清单。额外行为在本类型的 `behavior` 中通过上下文实现；例如可用 `spawnMob` 召唤已注册怪物。只有缺少弹体等共享机制时，才单独设计引擎接口，不在客户端或世界主循环加一段 `type === "dewBug"` 特判。

## 特殊行为与上下文

所有 `behavior` hook 都接收**单个上下文对象 `ctx`**，不是位置参数。省略某个 hook 时沿用引擎默认行为。

| Hook | 返回值与调用时机 |
| --- | --- |
| `behavior.initialize(ctx)` | 返回 `Entity[]`；基础实体建立后执行，可展开为独立节段 |
| `behavior.update(ctx)` | 返回 `true` 则跳过通用移动；持续毒伤、战斗和其他通用结算继续执行 |
| `behavior.steer(ctx)` | 返回朝向角度；返回 `undefined` 使用默认朝向 |
| `behavior.beforeDeath(ctx)` | 本体从实体表删除成功后、奖励和死亡事件之前调用一次，用于拆链等局部清理 |
| `behavior.snapshot(ctx)` | 返回额外的纯数据元信息；状态快照和死亡事件共用 |
| `behavior.constraints(ctx)` | 每个类型每 tick 调用一次，处理该类型连接约束；不针对单个 `mob` 调用 |
| `behavior.countsForPopulation(ctx)` | 返回布尔值，决定该实体是否计入生态刷怪预算 |

基础上下文具有以下字段：

```js
{
  mob,                 // 当前实体（constraints 不提供单个 mob）
  definition,          // 当前类型的基础定义
  time,                // 世界时间，秒
  bounds,              // WORLD 世界范围和配置
  entities,            // Map：全部怪物；constraints 中仅含当前类型
  players,             // Map：玩家
  random,              // random()
  nextId,              // nextId()
  emit,                // emit(event, target)
  spawnMob,            // spawnMob(...args)
  damageMob,           // damageMob(...args)
}
```

`update` 额外提供 `dt` 与 `living`；`steer` 额外提供 `previousAngle`、`desiredAngle`、`target`、`speed` 和 `dt`。`constraints` 的 `entities` 是当前类型的 Map，另有 `allEntities` 可访问全部怪物。不要把 `constraints` 中的类型集合误当作全世界，也不要依赖不存在的单个 `mob`。

多节怪物初始化时，每节必须独立分配生命、毒伤、贡献记录与命中记录。死亡 hook 只处理邻接关系，不重复结算奖励或发送死亡事件。连接约束与共享圆形碰撞求解器协作，不能自己引入另一套非圆形碰撞。类型模块通过上下文使用基础服务，不能依赖 `GameWorld` 的所有私有成员或复制整个通用循环。

花瓣效果也使用单参数对象：

- `effects.bonuses({ definition, stats, rarity })` 返回部分 `stats` 对象，表示该花瓣的属性补充。
- `effects.onHit({ petal, stats, mob, owner, time, ...services })` 在默认伤害与毒伤施加后调用；`services` 提供上述基础服务。不要为普通命中再次扣除同一份默认伤害。

这些 hook 是扩展点，不意味着任何效果都已经由引擎实现。已有服务可直接生成和伤害怪物、发送事件；新增弹体等实体类别或网络协议时，再单独设计共享引擎能力。

花瓣作者可以导入 [petal-stats.js](<../shared/content/petal-stats.js>) 的 `resolvePetalStats(module, rarity, scale)`，独立测试属性效果，无需加载整个目录。普通至Super的稀有度成长中，伤害/耐久/毒伤/治疗按 `scale`，生命加成默认按 `sqrt(scale)`；移速与转速读取 `PETAL_SPEED_TABLE` / `PETAL_SPIN_TABLE`，单张花瓣可用 `definition.speedTable` / `definition.spinTable` 私有九项倍率表覆盖，最终值为该卡基础 `speed` / `spin` 乘对应表项。叶片与翅翼各自维护私有移速表，翅翼与轻盈各自维护私有公转表；第九项直接生效，唯一与永恒共用它。注册器拒绝缺少第九项的私有移速/公转表。顶阶只对未被私有功能覆盖的默认成长使用Super基准3倍；之后以归一化属性阶8调用一次 `effects.bonuses`，其返回值是最终特殊属性，不再缩放。

仙人掌花瓣的最大生命加成由 [cactus.js](<../shared/content/petals/cactus.js>) 内私有 `BONUS_HP_TABLE` 维护，9项依次对应普通0至Super7，以及唯一/永恒共用的属性阶8；每项是单张花瓣直接增加的最大生命值。该模块通过现有 `effects.bonuses({ rarity })` 返回 `{ bonusHp }` 覆盖默认公式，不在公共配置或解析器追加仙人掌判断。第九项可独立调整，修改Super项不会连带改变唯一/永恒加血；当前旧八项用户手调值全部保留。其他花瓣仍使用各自定义与既有成长方式；`hp` 始终表示花瓣本体耐久，与该表分开。

`snapshot` 只返回额外元数据，不得覆盖 `id`、`type`、位置、生命、半径等核心同步字段；非法结果会带类型路径报错。客户端会在异步内容和界面事件全部就绪后开放开始按钮，避免首次操作被初始化竞态吞掉。

## 插值后的呈现

需要保持结构关系的怪物可以导出 `presentation.afterSample(ctx)`。引擎先插值各实体，再按类型调用一次：

```js
presentation.afterSample({
  entities,  // 当前类型的插值结果数组，可修正本帧呈现
  previous,  // 左侧原始快照的实体 Map
  next,      // 右侧原始快照的实体 Map
  t,         // 当前插值比例
  seconds,   // 两个快照之间的秒数
  bounds,    // WORLD
});
```

这个 hook 只修正本帧显示，不修改服务器权威状态或原始缓冲快照，也不在其中发网络消息。蜈蚣用它维护节间距，避免逐节位置插值后出现明显缝隙或重叠。`showLabel(entity)` 仍是独立的顶层可选函数。

蜈蚣的 `partIndex` / `partCount` 固定出生外观；`chainIndex` / `chainLength` 表示断链后的行为身份。新串的身体节成为逻辑头后仍保留原图案。只有逻辑头能够 aggro，后续节沿前节维持恒定距离，所有节之间仍进行圆形碰撞。每节独立受伤、死亡和掉落。

## 固定遭遇与首领

怪物模块可以导出 `encounters` 数组，或者接收 `bounds` 并返回数组的函数。每条遭遇使用稳定的遭遇 ID：

```js
export const encounters = [
  {
    id: "eastNest",
    rarity: 3,
    position: { x: 5200, y: 2400 },
    respawn: true,
  },
];
```

`respawn` 可以是 `true`、`false` 或独立的重生位置对象 `{ x, y }`。引擎统一负责初始化和补充这些遭遇，类型作者不需要在世界构造函数和刷新循环中各写一份首领名称。没有明确需求时，不要同时为固定遭遇加入随机生态权重。

## 针对性验证

以下仅说明可用的验证入口，不构成执行授权。任何测试、语法检查、浏览器验证或其他应用检查，以及服务启停，均须遵守根规范和用户本轮明确授权；历史通过记录不能代替当前验证。

[content-modules.test.js](<../tests/content-modules.test.js>) 覆盖：

- 新类型文件自动发现与无需修改中央列表的加载。
- 稳定顺序、重复 ID、非法定义、错误权重和未知掉落引用。
- 所有类型的 Canvas 绘制具有有限坐标、没有缺失局部变量并平衡保存／恢复。
- 蜈蚣头／身／尾有区别，断链后仍按照出生外观绘制。

该文件可以单独运行：

```sh
node --test tests/content-modules.test.js
```

测试中临时类型位于专用临时目录，结束后清理；不修改运行中的游戏类型，也不启动服务器。它验证模块契约，不能代替实际画面、多人并发、生态数量或复杂链碰撞的验证。本文列出的这项测试和任何其他检查，都仅在用户本轮明确授权时执行。
