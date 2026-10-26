# 验证记录

日期：2026-10-26。Windows、Node.js v24.18.0、项目内Playwright Chromium。测试存档、浏览器缓存和临时目录均在本项目内；隔离服务器使用随机端口，不修改真实玩家数据。

## 本轮结果

| 命令 | 通过 | 失败/错误 |
| --- | ---: | --- |
| `npm test` | 76 | 0失败、0跳过、0TODO |
| `npm run test:browser` | 17 | 0页面错误 |
| `npm run test:ux` | 41 | 0页面/控制台错误 |

服务器规则覆盖真实25Hz推进、连续两秒各25tick/10次WebSocket快照、花瓣和身体每对每tick最多一次接触伤害、主副槽共享库存计数、原子交换与拖动、合成保护、非法输入/死亡装备限制、旧存档迁移与两次重启恢复、主动空主槽不赠卡、可调外圈吸附、持续/高速不穿透、掉落来源/归属/飞行完成前禁止拾取。原有移动、耐久、再生、经验、任务、复活、畸形消息和私密HTTP路径回归保留。

物理测试保留切向速度验证、相邻怪物夹缝约束、高速扫掠和姿态渐变，并改为核对25Hz解析弹簧与未限速100Hz参照轨迹的一致性。参数为刚度300、阻尼16；吸附默认range16/weight0.12，零值关闭。

特效纯测试14项覆盖闪白身份、时钟与迟到快照、旧掉落不重播、散落减速终点、30/60fps可见旋转、减少动态和拾取缓存清理。

## 真实Canvas交互

浏览器回归通过Canvas真实命中区域计算鼠标坐标，所有游戏内按钮均以实际鼠标/CDP触摸操作。首屏和透明聊天输入保留原生HTML输入，不用隐藏按钮点击伪造Canvas验收。

17项浏览器回归包括：首屏真实绘图、入场与权威移动、攻防、合成/装备、双客户端同场与聊天、自动重连、刷新存档、死亡复活、手机进攻/防御与摇杆、同token接管停止旧窗口自动重试、Canvas手动接管。

41项UX覆盖1440×960、390×844、390×520，以及运行时resize到760×480：

- 三个视口各63张卡，共189张实际Canvas像素采样，底色与稀有度RGB一致；主副各10槽均为圆角正方形，无整块白色装备底板。
- 真实滚轮/触屏遍历长列表，合成底栏位置固定，合成后核对真实服务器库存。
- 背包、主槽、副槽之间所有方向的真实拖拽，原子交换、数量守恒、槽外8px吸附第10槽。
- 库存源远放取消、装备远放卸回，实际旋转缩小动画结束并清理；合成页禁拖，不误装备。
- 主副均占用同类卡时，两端freeCount均扣除；主槽变更当刻观测真实冷却，转发原profile回调。
- 主键盘0、小键盘0切换第10槽，长按不重复；聊天焦点和真实CDP输入法组合态不切装备，组合中的Enter不误发送。
- UI点击与拖动期间真实input不触发世界攻击/防御；resize后第10槽仍可点。
- 实际接触6次；服务器最小间隙约0.0225、渲染间隙0.015，无穿透且怪物实际掉血。
- 真实伤害后目标怪物白像素峰值1451，同类型未受伤对照为0；花瓣白像素峰值285，并按owner+slot隔离，随后恢复。
- 真实kill散落记录10帧，0.26秒后位置/角度/缩放静止，落地卡底色RGB为[237,98,98]；拾取范围内也等动画结束才入库，并清除effects缓存。

短屏精确颜色采样等待入场toast自然消失，避免把toast阴影误当成卡片底色。真实系统中文输入法候选窗未做人工验收；组合态保护和原生输入桥梁已自动化覆盖。截图为浏览器实际输出，没有声称人工逐像素美术审核；多上下文无头浏览器FPS不是设备性能基准。

报告：[browser-report.json](../artifacts/browser-report.json)、[ux-report.json](../artifacts/ux-report.json)。

截图：[桌面背包](../artifacts/canvas-inventory-desktop.png)、[手机背包](../artifacts/canvas-inventory-mobile.png)、[短屏背包](../artifacts/canvas-inventory-short.png)、[透明装备栏](../artifacts/canvas-equipment-desktop.png)、[花瓣接触](../artifacts/canvas-petal-contact.png)、[怪物闪白](../artifacts/canvas-mob-hit-flash.png)、[花瓣闪白](../artifacts/canvas-petal-hit-flash.png)、[散落中](../artifacts/canvas-drop-scatter.png)、[散落落定](../artifacts/canvas-drop-settled.png)。截图来自隔离测试存档，不表示给真实存档添加了等级或花瓣。

## 服务切换与保存

旧花间通过`npm stop`保存后正常退出，后台进程退出码0。保存后的旧数据在同一私有data目录备份为`players.before-canvas-2026-10-25T16-33-40-115Z.json`，再通过`npm start`启动新版。

原地址http://127.0.0.1:3000健康接口返回version1.1.0、tickRate25、snapshotRate10；1.2秒窗口测得约24.61tick/s，短窗口受整数tick量化影响。新CanvasUI、game-effects和simulation模块均HTTP200。已有浏览器标签需刷新加载新绘制代码。当前保持花间运行。

启停控制沿用上一轮已验证的本机鉴权、运行记录归属、保存后退出和陈旧记录提示。本轮实际旧实例保存退出及新实例启动均成功。没有注册开机服务或修改系统防火墙。

## Flowrix参考保留

本轮未修改或运行Flowrix，3001保持停止。上一轮已验证上游预编译双端握手、认证、Profile、JoinAccepted和104次快照；Canvas实际绘图、未捕获JS错误0；本地账户在真实磁盘存档中，结束进程并重启后可恢复。

Windows适配仅规范化数据库绝对路径的反斜杠，避免Emscripten把存档留在虚拟内存；其余静态资源路径保持原格式。上游仍有SVG/几何素材警告，未完整回归其全部花瓣、任务、PvP或交易，也未在本机重编译C++。

参考：[Flowrix报告](../artifacts/flowrix-report.json)、[Flowrix截图](../artifacts/flowrix-game.png)、[启动与保存退出说明](../README.md)。
