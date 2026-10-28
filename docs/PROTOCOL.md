# 花间服务器协议与运行规则 v2

本项目使用独立JSON/WebSocket协议，与官方Florr及Flowrix均不兼容。网页与WebSocket同源，入口`/ws`；权威模拟固定 **25 tick/s**，每tick **0.04秒**，快照平均10次/秒（2/3 tick交替，即80/120ms）。模拟、碰撞、接触伤害统一按tick推进，花瓣碰撞每tick按 `PETAL_COLLISION_STEPS` 个整数子步推进（默认1），每个子步按独立 tick 结算怪物扣血、花瓣耐久损耗和毒伤，同一子步同一怪物最多一次；不再有120Hz物理子步。连续扫掠和接触约束迭代只求解当前tick，防止高速穿透和夹缝重叠，不额外结算伤害。

最多64连接，每条消息4KiB，不压缩。输入0.7秒过期后自动停止，坐标/速度/生命/库存均由服务器计算。

## 身份与加入

客户端：`{"type":"join","name":"小花","token":"可选旧令牌"}`。

服务器返回`welcome`，包含`id,token,world,catalogVersion,profile,tickRate:25,snapshotRate:10`。token为48位随机hex，只发送给自己。一个token只允许一个活动玩家，接管时旧连接4001关闭，旧客户端停止自动重连，可手动接管；普通断线指数退避重连。

`profile`字段：`name,level,xp,kills,inventory,loadout,reserve,talents`。`xp` 是当前等级已有经验，升级扣去本级门槛后保留余量，不是累计总经验；门槛使用 [progression.js](<../shared/progression.js>) 的 `XP_CURVE`：Lv1→2为15，早期每级×1.274、取整到Lv30→31约16745，之后每级×1.1275取整；等级无上限。`talents` 是已解锁节点ID数组，旧档缺省空数组；存档加载时验证父依赖与等级预算。

- `inventory`键为`basic:0`等类型/稀有度组合，数量包括**主槽和副槽**已经占用的卡。
- `loadout`为主槽，`reserve`为副槽，均为`{type,rarity}`或null数组，槽数随等级解锁，最多10。
- 未装备可用数 = 库存总量 − 主槽占用 − 副槽占用。合成只消耗未装备数量。
- 主槽提供战斗花瓣和原有属性，副槽仅备用；改变主槽继续走原装备再生冷却规则，不会瞬间刷新满血花瓣。
- 旧存档自动补空副槽，不改变已有卡；主动清空主槽可保存，不会凭空补赠卡。
- 花园巡游/任务奖励已移除，不维护quest进度，也不提供领取命令；旧档的quest字段不继续载入，已有库存不回收。

## 客户端操作

| type       | 字段                                            | 含义                                            |
| ---------- | ----------------------------------------------- | ----------------------------------------------- |
| input      | x,y∈[-1,1]，stance=neutral/attack/defend        | 移动/攻防输入，建议20Hz，对角线归一化           |
| equip      | slot，petal或null，rarity，bank可选main/reserve | 兼容旧装备命令，默认main；null卸下              |
| movePetal  | from,to，requestId可选                            | 原子拖动，格式见下                              |
| swap       | slot=0..9整数                                   | 交换对应主副槽，数字键1–9对应0–8，第10槽按数字0 |
| craft      | petal,rarity，all可选布尔值                     | 五枚未装备卡尝试升级；all=true执行至可用数不足5 |
| unlockTalent | node：天赋节点ID                              | 解锁一个节点，服务器校验父节点、剩余点数与未重复解锁 |
| refundTalent | node：天赋节点ID                              | 取消该节点及其所有子节点，返还对应点数 |
| respawn    | 无                                              | 死亡后回出生点恢复花瓣，保留成长和装备          |
| chat       | text                                            | 最多120字，每秒一条                             |
| ping       | at                                              | pong原样返回at以计算延迟                        |

拖动示例：

```json
{"type":"movePetal","from":{"bank":"inventory","petal":"rose","rarity":0},"to":{"bank":"reserve","slot":0}}
{"type":"movePetal","from":{"bank":"reserve","slot":0},"to":{"bank":"main","slot":3}}
{"type":"movePetal","from":{"bank":"main","slot":3},"to":{"bank":"inventory"}}
```

库存→槽：装备目标卡，原目标卡回到未装备库存。槽→槽：两张卡原子交换。槽→库存：卸下。所有这些操作都不改变拥有总数。空来源、伪造卡、锁定槽、非法bank/slot以及死亡时装备操作均拒绝且不修改状态。合成页面的拖拽由客户端禁用，点击选择和合成仍可用；保留原版死亡时可合成的行为。

新版拖拽附带最多64字符的`requestId`；服务器返回`moveResult={requestId,ok,profile?}`，成功携带完整权威profile。客户端先替换profile，再结束本地预览；失败、断线或超时回滚。旧客户端不带requestId时继续按原profile流更新。批量合成仍逐次按原概率判定，成功耗5、失败耗2，只处理所选花瓣与当前稀有度；返回一次craft事件，附加`all,attempts,successes,failures,consumed`统计。

每连接每2秒140条消息、10次非移动操作。畸形JSON返回error；超大包/超限关闭。客户端不能上报坐标、伤害、经验、库存或战利品结果。

## 天赋与玩家状态显示

`unlockTalent` 使用 `{ "type": "unlockTalent", "node": "root" }` 格式；点击已解锁节点发送 `{ "type": "refundTalent", "node": "vitality2" }`，会取消该节点及全部子节点并返还点数。总天赋点为等级×2，剩余=总量−已解锁节点成本。当前 root 花费1点，生命/转速/冷却/花瓣延伸/花瓣生命五条链后续节点各2点，必须先解锁父节点；死亡、未知节点、重复解锁、缺前置或点数不足返回 error，不扣点。成功发送更新后的本人profile，无单独的天赋结果消息。

最大生命=`PLAYER_STAT_CURVE.health(level)×(1+最高已解锁生命加成)+花瓣额外生命`。基础生命从Lv1的216等比到Lv60的11634，Lv60后封顶；等级本身无上限。体伤每 `PLAYER_BODY_HIT_INTERVAL` 秒对接触 mob 结算一次，并受固定护甲减免。节点 +20%/+40% 等相对基础，是替换而非累加或连乘。购买保留当前hp，不额外治疗，不重建花瓣；既有升级回血规则保留。天赋随存档保存。

左上只绘制血量/经验胶囊，不绘制背景板；经验默认显示lv，悬停显示本级已有/升级所需，数字支持k/m/b。所有花主体下有小血条；本人不显示名字，他人血条下左名字右lv，lv颜色按highestRarity使用共享等级色表。

## 碰撞、阻尼和吸附

[shared/petal-physics.js](../shared/petal-physics.js)集中配置`PETAL_MOTION`（刚度、阻尼、限速），保留用户调参。解析弹簧积分支持25Hz；主花瓣保存独立实际位置和速度，预期轨道点作牵引及感知中心。非空主槽均匀分配轨道角度，空槽不占位置，冷却中的普通花瓣仍计入；蛋类按未孵化充能占位，已孵化生物不占位。装备槽编号不变。

`PETAL_ATTRACTION.radiusMultiplier`控制围绕预期轨道点的感知圈倍数，`weight`控制力度（0关闭）；显式`range`可覆盖碰撞边界外扩距离。按轨道点到怪物碰撞圆的距离选择最近目标并计算线性衰减，力的方向从实际花瓣指向怪物中心。实际花瓣被拉走不带走感知圈，怪物不受反作用。参数修改需重启。

主体与怪物成长集中在 [shared/balance.js](../shared/balance.js)：`FLOWER_RADIUS`统一花朵绘制及碰撞；怪物血量、伤害按 `MOB_RARITY_TABLE` 的 `hp / damage` 取值；所有 mob 的基础 hp/damage 统一为1，因此表值就是最终值。半径 = 最低阶 `baseSize × (该阶size / 普通阶size)`；`baseSize` 默认取 `MOB_BASE_SIZE`，mob 私有 `definition.baseSize` 可覆盖最低阶大小，但不改变各阶比例；mob 不再保存 `radius`。表索引与 `RARITIES` 对齐（普通到超级）。`MOB_GROWTH` 仅用于超出表范围的兼容场景。怪物默认按 `MOB_ARMOR_TABLE` 获得固定点数护甲；怪物 `definition.armor` 可提供私有表覆盖全局表。实际伤害为 `max(0, 来伤 - armor)`，完全挡下时不扣血、不写受伤状态、不发伤害事件；毒伤不受护甲影响。花瓣稀有度成长不受此改动影响。训练假人使用同一碰撞、花瓣损耗和伤害事件，自身无限生命、不移动、无奖励，但接触会正常伤害玩家。

实体接触只取消相对法线向内速度，保留切向速度，没有接触摩擦或碰撞反弹；感知吸附也不能穿入实体。每对就绪花瓣/怪物每tick最多一次伤害，每对花朵身体/怪物每tick最多一次伤害，不再有0.28/0.65秒接触间隔。毒伤按原每秒数值乘当前dt结算。毒伤不叠加：同一目标只保留最高 `poison` 值；任意毒命中刷新3秒持续时间，只有更高毒伤才更新数值和 `poisonOwner`，较低毒伤不会覆盖强毒。冷却花瓣不碰撞。生成/重生清空旧动量。

## 快照和事件

`state`：`tick,time,online,players,mobs,drops,leaderboard`。time为秒，精确到毫秒。客户端在约140ms缓冲后的连续服务器时间轴上寻找前后快照，不按每包到达时刻重启动画；花朵、花瓣、怪物共用同一绘制时间。位置使用速度切线的Hermite插值，角度走最短转角；断线缺包不无限外推，重连清空旧缓冲，瞬移直接复位。伤害/死亡/装备等状态仍取最新服务器值，不把碰撞或伤害搬到客户端。本人及1600单位内实体可见，排行榜前五。玩家快照不含库存/token。

玩家快照额外含 `highestRarity`，为主副槽最高装备稀有度索引，默认0，供他人等级文字取色，不公开其库存或天赋配置。

玩家、花瓣、怪物快照新增`vx,vy`绘制切线元数据，表示实际运动速度；普通花瓣快照为`type,rarity,x,y,vx,vy,hp,maxHp,ready,cooldown,slot,hurtAt`，并统一带`cardDurability,reloadDuration,reloadCooldown,cardDurabilityDiscrete`供槽卡复用同一套耐久/reload 渲染；蛋类不公开内部 charges，环上可见的蛋通过玩家快照的`ring`数组提供普通可绘制条目。怪物为`id,type,rarity,x,y,vx,vy,hp,maxHp,radius,angle,hurtAt`，另有可选的`aggro`（口器动画）和`egg`（蛋孵出的黄色友方）。角度精度提高至0.0001弧度，避免原0.1弧度量化造成朝向跳动。hurtAt为最近受伤的世界时间，无受伤时-1。花瓣闪白身份由玩家id+slot确定，不能只按花瓣类型。

掉落：`id,type,rarity,x,y,fromX,fromY,born,availableAt`。x/y是最终落点，fromX/fromY是死亡中心，born是出生世界时间。飞行达到`shared/simulation.js`的`DROP_FLIGHT_SECONDS`后方可拾取；归属保护18秒、90秒消失不变。

`profile`消息只发本人。`events`数组包含：

- hit：`id,x,y,damage,kind,cause?`；kind=mob/player/petal，petal另有`owner,slot`；cause=poison为毒伤，其他为物理。毒伤事件携带未逐tick取整的实际伤害，供客户端累计。
- kill：`id,x,y,mob,rarity,radius,angle`，支持按实体身份保留死亡模型，围绕碰撞圆心放大淡出。
- dropSpawn：`id,petal,rarity,x,y,fromX,fromY,born,duration:实际飞行时长`；petal保存类型，避免与事件type冲突。受归属保护，只发所属玩家。
- pickup：`dropId,x,y,petal,rarity`，本人。
- level：`id,level`；death：`id`；craft：`success,petal,rarity`，目标阶且仅本人。
- chat：`name,text`；notice：`text`。

怪物/花瓣主体使用透明离屏层沿模型轮廓叠加40%白色，不覆盖地形或整个矩形。掉落在共享飞行时长内旋转并减速归正，从死亡中心散向小偏移落点；迟到快照、后来进入视野不会重播旧动画，拾取后清掉动画缓存。减少动态设置关闭旋转/弹跳并保留位置反馈。客户端只对渲染副本做防穿透投影，不参与权威碰撞或伤害。

## Canvas界面与存档

游戏内可见HUD、主副槽、背包合成、地图、任务、聊天、设置、帮助、断线和死亡面板均由Canvas绘制。卡片使用稀有度原色背景、圆角正方形。主副槽无统一白色底板。HTML仅保留首屏及无可见绘制的IME/输入和语义桥梁。数字键在聊天焦点/输入法组合态不触发，长按不连续切换。Z/C/X/Esc打开背包、合成、天赋、设置，入口小方图标竖排在左下聊天上方，面板自下弹出。背包默认每种花瓣占一格并堆叠稀有度，可切回展开；数量仅显示右上倾斜xN（N为未装备数量，1不显示）。副槽整体按比例缩小，主副槽互换有飞行动画。

背包装备tab、主槽、副槽可互拖；槽附近释放吸附，远离槽释放时主副卡卸回库存，卡旋转缩小飞向背包图标。鼠标直接拖；手机短竖滑滚列表，长按约180ms后拖卡。合成tab保留固定底栏并禁止装备拖动。

`GET /health`返回版本、tickRate、snapshotRate、人数、怪物数、tick和运行时间，不含令牌。仅公开public/shared静态资源，不公开data/server/upstream/隐藏文件；浏览器Origin须与Host相同。

存档仍为本地JSON、随机令牌和临时文件rename，每2秒保存脏状态。SIGINT/SIGTERM保存后退出；损坏JSON报错并保留原文件。`npm start`加载本机控制preload，`.runtime/`保存私密控制令牌，`npm stop`鉴权触发保存退出；Flowrix对应`npm run stop:flowrix`。没有注册开机服务或改动系统配置。
