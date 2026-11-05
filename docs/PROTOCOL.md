# 花间服务器协议与运行规则

本项目使用独立 JSON/WebSocket 协议，网页与 WebSocket 同源，入口 `/ws`。权威模拟和快照频率由 [simulation.js](<../shared/config/simulation.js>) 提供；当前为 25 tick/s、平均 10 次快照/s。位置、生命、库存、碰撞和伤害由服务器计算，客户端只处理输入和呈现。

## 身份与加入

客户端发送 `{"type":"join","name":"小花","token":"可选旧令牌"}`。服务端 `welcome` 包含 `id,token,world,catalogVersion,profile,tickRate,snapshotRate,uniqueState`。令牌只发本人，同一令牌只允许一个活动玩家；接管关闭码为 4001，旧客户端停止自动重连。普通断线按现有退避重新连接。

`profile` 包含 `name,level,xp,kills,inventory,loadout,reserve,talents`。库存数量包含主副槽占用；可用量与移动投影共用 [equipment.js](<../shared/equipment.js>)，服务端仍独立校验类型、所有权、解锁槽、存活状态和操作资格。合成只消耗未装备数量。经验、天赋和数值以当前配置为准，不按旧文档数值覆盖用户调参。任务与最近拾取面板已移除，不恢复旧字段或命令。

同步保存失败时，加入流程保留已分配令牌，并可在 `welcome` 附 `savePending:true`，同时显式报告 `SAVE_FAILED`。存储仍保持 dirty 供后续重试，不宣称已经持久化成功。

## 操作与可靠结果

[protocol.js](<../shared/protocol.js>) 是浏览器和服务端共用的命令契约。以下八个命令携带非空、最多 64 字符的 `requestId` 时，统一返回 `commandResult`：

| type | 字段 | 含义 |
| --- | --- | --- |
| equip | bank、slot、petal 或 null、rarity | 装备或卸下，bank 缺省 main |
| movePetal | from、to | 库存与主副槽间的原子移动 |
| swap | slot | 交换对应主副槽 |
| craft | petal、rarity、targetRarity 可选、all 可选 | 五枚可用材料尝试配方；Super可选唯一8或永恒9 |
| unlockTalent | node | 解锁天赋节点 |
| refundTalent | node | 取消节点及其子节点 |
| respawn | 无 | 死亡后回出生点 |
| syncProfile | 无 | 获取当前权威资料，不重做之前的操作 |

响应格式：

```json
{"type":"commandResult","requestId":"r1","command":"craft","ok":true,"profile":{},"result":{"type":"craft","petal":"basic","rarity":1,"success":true,"all":false,"attempts":1,"successes":1,"failures":0,"consumed":5}}
{"type":"commandResult","requestId":"r2","command":"swap","ok":false,"profile":{},"error":{"code":"COMMAND_REJECTED","message":"操作被拒绝"}}
```

- `command` 必须等于原命令 type。客户端同时按命令和 requestId 认领结果；无关或无编号 error 不取消其他请求。
- 数字键可连续发送多条 `swap`，每次独立按下都有独立requestId，不等待前一个swap回执，也不合并同列切换；服务端按WebSocket到达顺序执行。切卡不占用每2秒10次的通用操作额度，继续受每连接每2秒140条消息的总限流与同ID去重保护。其它装备移动、装卡及合成等额度维持原规则。
- 成功和失败均可带当前权威 profile；客户端先应用资料，再结算对应本地预览。
- 现代 craft 的业务结果仅放在 `commandResult.result`，不再另发一个 craft 事件，避免双结算。
- 未知结果或超时先发 `syncProfile`，不自动重发消耗命令。重同步也失败时，关闭当前连接并走重连，不永久保留操作锁。
- 服务端按 token 缓存最近 128 个响应，每窗口最多 2 MiB，最多 64 个 token 窗口。窗口内同 ID 同内容重播结果，并附此刻权威资料；同 ID 不同内容返回 `REQUEST_ID_CONFLICT`。这是有界内存去重，不承诺缓存淘汰或进程重启后的 exactly-once。
- 老式无合法 requestId 操作仍兼容原 profile/events/error 流；老式 craft 结果单独可靠发送。客户端不凭结果内容猜测两个操作是否相同。

其他操作保持为 `input{x,y,stance}`、`chat{text}` 和 `ping{at}`。输入对角线归一化且超时停止；聊天仍限制长度和频率。消息大小、连接数和操作速率限制沿用当前服务端实现。

移动端点：库存为 `{bank:"inventory",petal:"rose",rarity:0}`，槽位为 `{bank:"main"|"reserve",slot:0}`。库存→槽替换目标，槽→槽交换，槽→库存卸下；三者不修改总拥有量。新装备仍进入既有 reload 生命周期，不凭换位瞬间回血。

## 唯一与永恒合成

稀有度显示ID：Super=7、Unique（唯一）=8、Eternal（永恒）=9。唯一与永恒共用同一属性阶：无私有覆盖的基础成长默认取Super基准3倍，私有特殊属性直接取第九项；8/9都不能继续合成。源0–6仍只允许目标 `rarity+1`。Super的 `targetRarity:8` 为5换1必成，`targetRarity:9` 使用Ultra合Super的同一概率（当前10%），成功耗5、每次失败独立等概率耗1/2/3/4枚（各25%，与成功判定分开抽取）。所有概率合成路线共用此损耗规则；批量每次按实际消耗递减可用材料，不足5枚时停止，结果 `consumed` 是逐次消耗总和，客户端必须据此返余料，不能从失败次数推定固定消耗。Super省略目标时默认唯一；客户端使用明确目标，`all:true` 在唯一路径最多进行一次，在永恒路径沿用批量规则。`result.rarity` 是实际产物，另带 `sourceRarity,targetRarity`，不能通过源等级加一推断永恒。

每种花瓣全服只有一张唯一卡；首次取得或夺取后保护24小时，配置为 [craft.js](<../shared/config/craft.js>) 的 `UNIQUE_PROTECTION_MS`。截止时间是持久的Unix毫秒时间，不使用世界运行秒数。到期仍由原主保留，其他玩家按服务器收到的有效请求顺序争夺；首个成功请求取得新的24小时保护，之后的请求被拒绝且不扣材料。当前持有者不能用同种唯一再次合成来刷新保护。不同花瓣类型独立判定，永恒不受唯一归属与保护限制。

唯一事务由 [store.js](<../server/store.js>) 同步完成新主扣5Super并获得1唯一、旧主移除唯一及其主副槽并返4Super、更新归属。双方库存与 `__unique` 元数据一起写入同一玩家存档，完成临时文件fsync/rename后才宣布成功；失败在原对象上还原库存、槽位与归属。在线旧主同时重建受影响的运行装备并推送资料，离线旧主下次登录直接读到返卡后的存档。旧主无法在安全整数范围精确接收4张时拒绝转移，不先扣新主材料。永恒没有每人、每种或全服张数配额，存档保留安全整数数量，不受原普通物品百万计数上限裁剪。

`welcome`、craft及syncProfile回执携带 `uniqueState:{serverTime,claims}`，回执失败也可携带；归属变化还按每个接收者广播 `{"type":"uniqueState","serverTime":0,"claims":{}}`。`claims[type]` 只包含 `ownerName,owned,claimedAt,protectedUntil`，`owned` 对当前接收者个性化，绝不发送其他玩家token。客户端按服务器时间加本地经过时间显示等待，到期自动更新按钮；最终资格仍由服务端判定。重放命令保留原业务结果，但附当前资料与唯一状态，不能借重播再次授卡或返卡。

## 发送队列与失败处理

[delivery.js](<../server/delivery.js>) 将业务消息与可丢弃视觉消息分开。业务 FIFO 在背压期间保留，资料 dirty 仅在成功入队后清除。仅命中与升级特效受末尾200条裁剪；mob死亡 `kill`、掉卡出生 `dropSpawn` 和拾卡 `pickup` 均向相关接收者可靠投递，不参与该裁剪，也不因未发送业务积压被丢弃。`kill` 保留完整模型字段，客户端继续用原死亡模型动画；不能因为事件同时触发资料和掉卡业务排队就将其当粒子丢弃。业务结果、死亡状态通知、聊天和 notice 同样不进入该裁剪通道。

可靠队列头交给 WebSocket 后，直到发送回调成功才释放；只有这一条在飞、没有未发送业务积压且未达背压门槛时，后续视觉消息可以按 WebSocket 顺序继续发送。不能把等待正常异步回调误当作拥堵并丢弃同轮视觉事件。

默认 WebSocket 背压门槛 1 MiB，业务队列最多 128 帧/2 MiB、头帧最多等待 10 秒。超过门槛、序列化失败、同步发送异常或异步发送失败时明确以 4002 关闭，要求重新连接同步资料，不静默丢失业务结果。上述上限集中维护在 delivery/protocol 导出中。

保存继续采用临时文件与 rename。异常时 dirty 保留；后台保存报告失败并可重试。关闭流程即使保存失败仍清理定时器、WebSocket 和 HTTP，最后返回聚合错误，不假称保存成功。

## 花瓣、蛋与战斗

普通花瓣与蛋的每枚 `pop` 充能共用 [petal-physics.js](<../shared/petal-physics.js>) 的运动和圆形接触流程。弹簧、吸附、扫掠及循环结算次数引用当前共享配置，不在类型中复制参数。运动前馈帧仅在本次 update 内传递，不加入持久实体或快照；ring发布实际世界速度。蛋槽卡额外发布 `bodyCount=charges.length`，客户端用于卡面布局和提示数量，库存堆叠数量仍是另一个维度。

蚂蚁蛋物品ID从 `egg` 改为 `antEgg`。ProfileStore加载/校验资料时，将各阶旧库存键与已有同阶 `antEgg` 合并，并原位迁移主副槽物品ID后执行原拥有量校验；重复校验不重复增加数量。目录只保留新模块，不注册第二个旧ID类型。迁移过程不直接改写磁盘存档，后续保存沿用原持久化流程。

- 蛋本体基础hp为1、damage为0，最大耐久沿用现有稀有度与生命天赋成长。reload结束时从花盘位置进入pop并初始化HP；没有固定pop计时，无伤就一直留环。
- pop阶段一旦受到正伤害，命中的单枚立即破壳，孵出低一阶友方；致命伤也孵化，未耗尽HP也孵化，零伤害不触发。友方死亡才让对应充能重新reload。
- 槽位卡仍按 `(count − reload数量) / count` 离散显示充能，不把单枚世界实体 HP 与卡面充能计数混为一谈。提示窗显示每枚蛋的真实耐久、伤害及孵化信息。
- 训练假人不死、不移动，但正常伤害花盘和花瓣，也作为敌人被友方索敌、攻击和承受反击；没有训练伤害豁免。
- 蚁穴 antHole 与 queen 不声明 boss、无固定 encounter，不原位定点重生；只进入普通自然池，小地图不显示其首领红点。蚁穴仍可保持静止类型特征。
- 空间索引用于候选筛选，最终判定仍为圆与圆；按移动/约束阶段刷新，不让陈旧索引替代真实碰撞。蜈蚣每节仍独立生命、命中、死亡和掉落。
- 掉落在 `expires <= time` 时统一不可拾取且被移除。

当前毒伤归属语义保留：贡献者过滤存活资格，但仍存在于玩家表的最后施毒者可作为 killer 获得奖励与归属，即使其花盘已死亡。没有因本轮体检擅改奖励规则；断线移除后不会凭空恢复该玩家对象。

## 快照、运动与视觉事件

`state` 包含 `tick,time,online,players,mobs,drops,leaderboard`，玩家快照不公开库存或 token。位置在客户端的延迟时间轴采样；伤害、装备、成员资格以最新权威值为准。小地图与主体画面使用同一份 `renderedScene`，仍保持方形与等比例映射。

玩家的两组数据明确分工：

- `petals` 是槽位元数据：`type,rarity,slot,hp,maxHp,ready,cooldown,hurtAt` 和 `bodyCount,cardDurability,reloadDuration,reloadCooldown,cardDurabilityDiscrete` 等卡面信息；不再承载运动坐标。bodyCount为包含Duplicate的实际总数；普通多主体hp/maxHp为身体合计、耐久为合计比例，蛋仍按未进入reload的充能数量离散显示。
- `ring` 是唯一可绘制花瓣运动数据：稳定 `key/unitKey`，单主体普通卡为槽号字符串，蛋充能为 `slot:index`，普通多主体为 `slot:body:index`；包含 `type,rarity,slot,x,y,vx,vy,hp,maxHp,hurtAt,ready`，每条显式 `bodyCount:1`，不能在每个环上主体再次套用天赋复制。蛋可带 chargeIndex/ring 标志。

所有 ring 条目共用采样和出生过渡，直接显示服务端接触力产生的位置，允许短暂接触压缩，不再做圆形硬挤出；蜈蚣客户端也只重建相邻关节，不将非邻接圆硬投影分离。花盘、mob的 `pushVx/pushVy` 仅在服务端运行态保存，发布的 `vx/vy` 是本步总位移所得真实世界速度。已消失成员不从旧快照复活；槽位不再重复采样。白闪身份为 `['petal', ownerId, String(unitKey)]`，不把同槽不同充能混在一起；怪物为 `['mob', id]`。

`hit` 的 kind 为 mob/player/petal，cause 可为 poison。花瓣命中事件保留 owner/id/slot/x/y/damage，另有 `unitKey,petal,rarity,destroyed`；`destroyed:true` 时附 `contact:{id,x,y,radius}`，标识造成该次击碎的怪物圆（蜈蚣为独立节段）。蛋受伤孵化时同样以 `destroyed:true` 标记破壳消失，即使伤害尚未耗尽耐久；卸装等无伤消失不伪造命中。花瓣与花盘不显示伤害数字。其它视觉事件仍为 kill、dropSpawn、pickup、level，聊天为 chat，通知为 notice。

击碎残影从当前可见 ring 位置继续运动，在既有淡出结束前到达权威受伤点，并保留相对接触圆的真实偏移随圆移动；没有 contact 的旧事件退回其 x/y。残影接替事件之前的旧活单元，后续权威快照中的新充能仍可正常出生。这个补间只影响绘制，不继续参与碰撞伤害或延迟实际击碎结算。

调试 `__florrDebug.ring` 返回真实采样条目及 owner、flashIdentity、flashStrength。白闪探针在实际 overlay 绘制期间读取显式实体身份，不能再从缓存宽高猜怪物/花瓣类别；探针是观测通道，不改变产品交互。

## 生效与验证

服务端、类型定义、共享规则和协议变更需要用户应用到现有服务后刷新客户端；只改客户端画法可刷新生效。本轮只保存实现和回归代码，没有执行测试、语法检查、浏览器或应用验证，也没有启停服务。历史通过记录不代表这些变更已验证。
