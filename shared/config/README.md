# 共享配置

这里放客户端和服务端都会读取的玩法/时序调参值。浏览器 UI 的调参入口是
[`public/ui-config.js`](../../public/ui-config.js)；单个生物和花瓣的绘制常量放在各自类型文件顶部，
不进入本目录，避免把类型专属外观变成全局配置。

| 文件 | 内容 |
| --- | --- |
| [`balance.js`](balance.js) | 花盘半径、玩家基础移速、击退、固定索敌距离 `MOB_AGGRO_RADIUS`（当前207.36世界单位，敌对与友方相同，与种类/稀有度/体型无关）、全局mob移速、mob闲逛距离/停顿/速度倍率、友方召回/跟随/召回状态冷却/每tick战斗次数、怪物基础尺寸/成长表、每阶基准经验表（乘物种xp，当前默认1）、固定护甲表 |
| [`simulation.js`](simulation.js) | tick 率、快照率、快照可见边距、花瓣碰撞子步数、训练假人DPS重置、掉落飞行时长 |
| [`progression.js`](progression.js) | 经验曲线和升级门槛 |
| [`talents.js`](talents.js) | 天赋树、点数预算和校验 |
| [`rarities.js`](rarities.js) | 稀有度颜色与尺寸倍率 |
| [`petals.js`](petals.js) | 花瓣弹簧、吸附和接触参数 |
| [`craft.js`](craft.js) | 合成概率和槽位解锁曲线 |

根目录同名的 `shared/balance.js` 等文件只是兼容 re-export；实际数值只在本目录维护一份。
修改这些值需要用户应用服务端变更后再刷新页面。
