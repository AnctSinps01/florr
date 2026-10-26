# 花间服务器协议与运行规则 v2

本项目使用独立JSON/WebSocket协议，与官方Florr及Flowrix均不兼容。网页与WebSocket同源，入口`/ws`；权威模拟固定 **25 tick/s**，每tick **0.04秒**，快照平均10次/秒（2/3 tick交替，即80/120ms）。模拟、碰撞、接触伤害统一按tick推进，不再有120Hz物理子步。连续扫掠和接触约束迭代只求解当前tick，防止高速穿透和夹缝重叠，不额外结算伤害。

最多64连接，每条消息4KiB，不压缩。输入0.7秒过期后自动停止，坐标/速度/生命/库存均由服务器计算。

## 身份与加入

客户端：`{"type":"join","name":"小花","token":"可选旧令牌"}`。

服务器返回`welcome`，包含`id,token,world,catalogVersion,profile,tickRate:25,snapshotRate:10`。token为48位随机hex，只发送给自己。一个token只允许一个活动玩家，接管时旧连接4001关闭，旧客户端停止自动重连，可手动接管；普通断线指数退避重连。

`profile`字段：`name,level,xp,kills,inventory,loadout,reserve,quest`。

- `inventory`键为`basic:0`等类型/稀有度组合，数量包括**主槽和副槽**已经占用的卡。
- `loadout`为主槽，`reserve`为副槽，均为`{type,rarity}`或null数组，槽数随等级解锁，最多10。
- 未装备可用数 = 库存总量 − 主槽占用 − 副槽占用。合成只消耗未装备数量。
- 主槽提供战斗花瓣和原有属性，副槽仅备用；改变主槽继续走原装备再生冷却规则，不会瞬间刷新满血花瓣。
- 旧存档自动补空副槽，不改变已有卡；主动清空主槽可保存，不会凭空补赠卡。
- quest为`{kills,target,reward,completed}`。

## 客户端操作

| type       | 字段                                            | 含义                                            |
| ---------- | ----------------------------------------------- | ----------------------------------------------- |
| input      | x,y∈[-1,1]，stance=neutral/attack/defend        | 移动/攻防输入，建议20Hz，对角线归一化           |
| equip      | slot，petal或null，rarity，bank可选main/reserve | 兼容旧装备命令，默认main；null卸下              |
| movePetal  | from,to                                         | 原子拖动，格式见下                              |
| swap       | slot=0..9整数                                   | 交换对应主副槽，数字键1–9对应0–8，第10槽按数字0 |
| craft      | petal,rarity                                    | 五枚未装备卡尝试升级；失败消耗2枚               |
| respawn    | 无                                              | 死亡后回出生点恢复花瓣，保留成长和装备          |
| claimQuest | 无                                              | 达标后领取服务器计算的奖励                      |
| chat       | text                                            | 最多120字，每秒一条                             |
| ping       | at                                              | pong原样返回at以计算延迟                        |

拖动示例：

```json
{"type":"movePetal","from":{"bank":"inventory","petal":"rose","rarity":0},"to":{"bank":"reserve","slot":0}}
{"type":"movePetal","from":{"bank":"reserve","slot":0},"to":{"bank":"main","slot":3}}
{"type":"movePetal","from":{"bank":"main","slot":3},"to":{"bank":"inventory"}}
```

库存→槽：装备目标卡，原目标卡回到未装备库存。槽→槽：两张卡原子交换。槽→库存：卸下。所有这些操作都不改变拥有总数。空来源、伪造卡、锁定槽、非法bank/slot以及死亡时装备操作均拒绝且不修改状态。合成页面的拖拽由客户端禁用，点击选择和合成仍可用；保留原版死亡时可合成的行为。

每连接每2秒140条消息、10次非移动操作。畸形JSON返回error；超大包/超限关闭。客户端不能上报坐标、伤害、经验、库存或战利品结果。

## 碰撞、阻尼和吸附

`shared/petal-physics.js`集中配置：`PETAL_MOTION.stiffness=300`，`damping=16`。使用解析弹簧积分保持25Hz下的轻微欠阻尼回弹。主花瓣保存独立实际位置和速度；轨道点只作牵引目标。

`PETAL_ATTRACTION={radiusMultiplier:2,weight:2}`：默认检测总半径为花瓣碰撞半径的2倍，即碰撞边界外再扩一个花瓣半径；怪物进入感知圈后，只有花瓣沿怪物中心方向受到单向拉力，怪物的位置和速度不变。力在感知边界平滑线性衰减，在实体边界达到最大值；默认基础半径8时等效目标偏移上限约16单位。`weight`设0即可关闭；传入显式`range`时它覆盖由`radiusMultiplier`计算的外扩距离。只选最近目标，怪群不会叠成无限吸力。参数为共享物理配置，修改后重启生效。

实体接触只取消相对法线向内速度，保留切向速度，没有接触摩擦或碰撞反弹；感知吸附也不能穿入实体。每对就绪花瓣/怪物每tick最多一次伤害，每对花朵身体/怪物每tick最多一次伤害，不再有0.28/0.65秒接触间隔。毒伤按原每秒数值乘当前dt结算。冷却花瓣不碰撞。生成/重生清空旧动量。

## 快照和事件

`state`：`tick,time,online,players,mobs,drops,leaderboard`。time为秒，精确到毫秒。客户端在约140ms缓冲后的连续服务器时间轴上寻找前后快照，不按每包到达时刻重启动画；花朵、花瓣、怪物共用同一绘制时间。位置使用速度切线的Hermite插值，角度走最短转角；断线缺包不无限外推，重连清空旧缓冲，瞬移直接复位。伤害/死亡/装备等状态仍取最新服务器值，不把碰撞或伤害搬到客户端。本人及1600单位内实体可见，排行榜前五。玩家快照不含库存/token。

玩家、花瓣、怪物快照新增`vx,vy`绘制切线元数据，表示实际运动速度；花瓣快照为`type,rarity,x,y,vx,vy,hp,maxHp,ready,slot,hurtAt`，怪物为`id,type,rarity,x,y,vx,vy,hp,maxHp,radius,angle,hurtAt`。角度精度提高至0.0001弧度，避免原0.1弧度量化造成朝向跳动。hurtAt为最近受伤的世界时间，无受伤时-1。花瓣闪白身份由玩家id+slot确定，不能只按花瓣类型。

掉落：`id,type,rarity,x,y,fromX,fromY,born,availableAt`。x/y是最终落点，fromX/fromY是死亡中心，born是出生世界时间。飞行0.26秒后方可拾取；归属保护18秒、90秒消失不变。

`profile`消息只发本人。`events`数组包含：

- hit：`id,x,y,damage,kind`；kind=mob/player/petal，petal另有`owner,slot`。
- kill：`x,y,mob,rarity`。
- dropSpawn：`id,petal,rarity,x,y,fromX,fromY,born,duration:0.26`；petal保存类型，避免与事件type冲突。受归属保护，只发所属玩家。
- pickup：`dropId,x,y,petal,rarity`，本人。
- level：`id,level`；death：`id`；craft：`success,petal,rarity`，目标阶且仅本人。
- chat：`name,text`；notice：`text`。

怪物/花瓣主体使用透明离屏层沿模型轮廓闪白，不覆盖地形或整个矩形。掉落在0.26秒内旋转两圈并迅速减速归正，从死亡中心散向小偏移落点；迟到快照、后来进入视野不会重播旧动画，拾取后清掉动画缓存。减少动态设置关闭旋转/弹跳并保留位置反馈。客户端只对渲染副本做防穿透投影，不参与权威碰撞或伤害。

## Canvas界面与存档

游戏内可见HUD、主副槽、背包合成、地图、任务、聊天、设置、帮助、断线和死亡面板均由Canvas绘制。卡片使用稀有度原色背景、圆角正方形。主副槽无统一白色底板。HTML仅保留首屏及无可见绘制的IME/输入和语义桥梁。数字键在聊天焦点/输入法组合态不触发，长按不连续切换。

背包装备tab、主槽、副槽可互拖；槽附近释放吸附，远离槽释放时主副卡卸回库存，卡旋转缩小飞向背包图标。鼠标直接拖；手机短竖滑滚列表，长按约180ms后拖卡。合成tab保留固定底栏并禁止装备拖动。

`GET /health`返回版本、tickRate、snapshotRate、人数、怪物数、tick和运行时间，不含令牌。仅公开public/shared静态资源，不公开data/server/upstream/隐藏文件；浏览器Origin须与Host相同。

存档仍为本地JSON、随机令牌和临时文件rename，每2秒保存脏状态。SIGINT/SIGTERM保存后退出；损坏JSON报错并保留原文件。`npm start`加载本机控制preload，`.runtime/`保存私密控制令牌，`npm stop`鉴权触发保存退出；Flowrix对应`npm run stop:flowrix`。没有注册开机服务或改动系统配置。
