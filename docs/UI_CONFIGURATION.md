# UI 配置说明

浏览器端 Canvas UI 的源码配置入口是 [`../public/ui-config.js`](../public/ui-config.js)。修改该文件后刷新浏览器页面，新的配置才会在页面中生效；它不是运行时设置面板，也不是服务端配置。服务端玩法规则、战斗数值和其他游戏数值不属于本文档。

## 调参入口和单位

UI 调参时只编辑 `ui-config.js` 中的导出配置。`CARD_RELOAD_SPIN_N` 和 `CARD_DARKEN_AMOUNT` 是卡片效果的唯一独立调参入口：

- `CARD_RELOAD_SPIN_N = 3`：reload 扇区两条边界射线的共享旋转参数 `n`。
- `CARD_DARKEN_AMOUNT = 42`：暗色底对每个 RGB 通道固定减去的数值；数值越大越暗，透明度通道保持不变。

`CanvasUI` 保留这两个旧常量的兼容 re-export，旧代码可以继续导入它们；调参应编辑 [`../public/ui-config.js`](../public/ui-config.js)，不要编辑兼容导出位置。

配置中的常用单位如下：

| 写法 | 单位或含义 |
| --- | --- |
| `duration`、`reducedDuration`、`profile.duration` | 毫秒（ms） |
| 字段名带 `Ms` | 毫秒（ms） |
| `length`、尺寸、间距、边框宽度、偏移量 | CSS 像素（px） |
| `pixelRatio`、缩放/倍率字段 | 按字段定义取值；例如 `pixelRatio` 是像素密度倍率，`reserveScale` 是副槽尺寸比例 |
| 透明度、归一化位置和归一化阈值 | 通常为 `0–1` |
| `angle` | 弧度（rad） |
| `fallbackFps` | 帧/秒（fps） |
| 颜色字段 | CSS 颜色字符串 |

配置注释中的 `prefs.motion = true` 表示使用减少动态效果的参数，例如 `reducedDuration`、`reducedLift`，或直接跳过部分平滑过渡。它不表示开启更多动画。

## 卡片效果

### Reload 旋转和暗色底

槽位卡片 reload 时使用暗色底，并在当前 reload 进度上绘制本色扇区。设当前花瓣的 reload 时长为 `T`，则：

- `ω = 2π / T`；这里的 `T` 来自当前花瓣，配置不替换服务端或花瓣的 reload 数值。
- 两条射线的角速度分别为 `nω` 和 `(n+1)ω`，其中 `n` 就是 `CARD_RELOAD_SPIN_N`，默认值为 `3`。
- `CARD_DARKEN_AMOUNT` 默认值为 `42`。暗色底将每个 RGB 通道减去 42，并限制在 `0–255`；存在 alpha 通道时沿用原 alpha。
- reload 从活动状态结束时，清除该槽旧的耐久平滑缓存，直接接回当前权威耐久：刚回充时为满耐久，不再播放0到满的矩形补满动画。此后扣耐久继续使用原本的本地平滑，不能因 `ready=true` 一直强制满色；如果首次回充后快照已包含伤害，则直接接上实际耐久。
- 花瓣耐久在槽卡上做本地平滑，`UI_MOTION.durabilityTimeMs=120`（减少动态效果50ms）；蛋类耐久=（`count`−reload中数量）/`count`，按离散档位不连续平滑。reload 使用普通深色底 + 浅色扇区，但耐久浅色层最后叠加绘制，因此 reload 期间也能看到当前 charge。蛋卡转圈只显示最近开始的一枚充能，新充能进入 reload 时覆盖重置。

这两个字段是这套卡片效果的唯一调参入口。不要通过改动花瓣 reload 时长来替代旋转参数调节。

### `CARD_STYLE`

`CARD_STYLE` 控制卡片几何、边框、图标和卡片状态颜色。默认值为：

- `borderWidth: 2.6`、`emptyBorderWidth: 1.6`：有稀有度卡片与空卡片的边框线宽，单位 px。
- `borderInset: 1`：边框路径相对卡片外框的基础内缩，单位 px。
- `borderBrightness: 0.62`：稀有度边框颜色相对原色的亮度比例。
- `backgroundRadius: { min: 7, ratio: 0.16 }`：卡片背景圆角的最小值和相对卡片宽度的比例，单位分别为 px 与比例。
- `clipRadius: { min: 5, ratio: 0.14 }`：耐久/reload 填充裁剪圆角的最小值和比例。
- `borderRadius: { min: 6, ratio: 0.15 }`：边框圆角的最小值和比例。
- `fadedOpacity: 0.32`：淡出卡片的不透明度比例。
- `largeCardWidth: 62`：大卡片判定宽度，单位 px。
- `iconReferenceSize: 37`、`smallIconReferenceSize: 35`：图标绘制参考尺寸，单位 px。
- `iconCenterY: { noLabel: 0.5, large: 0.4, small: 0.48 }`：无标签、大卡片、小卡片的图标垂直中心比例。
- `colors.emptyFill`、`invalidShade`、`invalidRarityBorder`、`emptyBorder`：空卡片、无效状态和空卡片边框颜色。

边框线以路径为中心向两侧展开，因此耐久填色和内部内容的真实边界使用派生值 `CARD_INNER_INSET`，而不是另设一个需要同步的常量：

```text
CARD_INNER_INSET = CARD_STYLE.borderInset + CARD_STYLE.borderWidth / 2
                 = 1 + 2.6 / 2
                 = 2.3 px
```

调边框内侧位置时修改 `CARD_STYLE.borderInset` 或 `CARD_STYLE.borderWidth`；`CARD_INNER_INSET` 会随之推导。空卡片使用 `emptyBorderWidth` 绘制边框，但不应把派生内缩值单独当作调参入口。

### `CARD_MOTION`

`CARD_MOTION` 按卡片动作分组。所有 `duration` 和 `reducedDuration` 均为毫秒，`lift`、`reducedLift`、`startSize`、`fallbackTargetSize` 为 CSS px，`opacity` 为比例，`scale` 按回弹缩放增量解释。

| 动作 | 默认字段 |
| --- | --- |
| `equip`：背包卡飞入槽位 | `duration: 280`、`reducedDuration: 120`、`lift: 18`、`reducedLift: 0` |
| `return`：卡片返回背包或原位 | `duration: 310`、`reducedDuration: 130`、`lift: 14`、`reducedLift: 0`、`startSize: 48`、`fallbackTargetSize: 40` |
| `bounce`：没有可用槽位时的回弹 | `duration: 180`、`reducedDuration: 100`、`lift: 14`、`reducedLift: 0`、`scale: 0.08` |
| `craft`：合成材料/结果的飞行动画 | `duration: 300`、`reducedDuration: 100`、`lift: 20` |
| `drag`：拖拽中的卡片 | `opacity: 0.95` |

`lift` 表示飞行轨迹抬升量；在减少动态效果模式下优先使用对应的 `reducedLift`。`startSize` 和 `fallbackTargetSize` 是回程动画的起始/无目标回退尺寸。`bounce.scale` 是回弹缩放增量，默认 `0.08` 表示在基础尺寸上增加 8%，对应最终倍率 `1.08`；`opacity` 是拖拽卡片的不透明度。

## 布局和输入

### `SLOT_LAYOUT`

`SLOT_LAYOUT` 控制主槽、副槽和拖拽目标的底部布局：

- `desktopSize: 56`、`mobileSize: 52`、`shortSize: 43`：桌面、窄屏、矮窗口的主槽尺寸，单位 px。
- `desktopGap: 7`、`mobileGap: 5`：槽间距，单位 px。
- `widthInset: 34`：计算可用槽位宽度时从视口宽度扣除的水平内缩，单位 px。
- `reserveScale: 0.76`：副槽相对主槽的尺寸比例。
- `bankGap: 12`、`stackedBottomGap: 12`、`bottomInset: 14`、`topPadding: 10`：槽组、堆叠布局及边缘的间距/内缩，单位 px。
- `target`：拖拽目标高亮，默认 `padding: 3 px`、`borderWidth: 3 px`、`radius: 12 px`、`color: "#fffbe6"`。

相关断点在 `UI_BREAKPOINTS` 中：`mobileWidth: 700 px` 和 `shortHeight: 560 px`。窗口宽度低于前者使用移动布局，窗口高度低于后者使用矮窗口布局。

### `UI_INPUT`

`UI_INPUT` 控制指针、拖拽吸附和触摸滚动判定：

- `dragThreshold: 6 px`：指针移动超过该距离才从点击转为拖拽。
- `slotSnapMinDistance: 18 px`：拖拽卡片吸附到槽位的最小距离阈值。
- `slotSnapWidthRatio: 0.4`：相对槽宽的吸附距离比例。
- `touchScroll.distance: 6 px`：触摸滚动开始所需的移动距离。
- `touchScroll.verticalRatio: 1.2`：垂直移动相对水平移动的最小比例。
- `touchScroll.windowMs: 180 ms`：触摸被识别为短时滚动手势的时间窗口。

槽位吸附会使用固定最小距离与槽宽比例中的较大者，避免不同尺寸槽位的判定不一致。

## 合成材料的显示与加入

同种同稀有度的未装备总数（包含已暂存在展示区的材料）达到5张时，展示卡和下方仍有余量的陈列卡都显示稀有度本色，并允许从下方继续加入；资格不按下方剩余是否满5判断。下方数量扣除暂存和归还动画占位，普通点击加入 `min(5, 下方余量)`，余量为0时不再加入；Shift 点击仍移入全部同类同等级可用材料。例如总共7张，第一次加入5张后下方2张仍是彩色，第二次加入剩余2张，展示区变为7张。实际合成按钮仍按展示区数量和可升级品质判断。

只有Super（超级）材料进入预览时，原合成按钮替换为并列“唯一”“永恒”按钮；普通0–6仍用原单按钮。唯一为5换1，其他持有者保护中显示等待HH:MM:SS；本人保护中显示剩余保护时间，到期仍显示已拥有并禁用。永恒独立显示同Ultra合Super的概率，当前10%，不受唯一保护影响。服务器状态尚未同步时唯一禁用；等待状态依据 `serverTime` 校准，客户端随HUD刷新持续计算剩余时间，以HH:MM:SS逐秒递减；等待和本人保护倒计时均使用 `CRAFT_UI.countdownColor`（当前红色 `#ff3b3b`），Canvas与DOM同步。倒计时到期自动更新按钮及文字色，失败回执携带的最新状态也必须应用。

工坊下半材料网格保持普通0至Super7共8列，按 `SUPER_RARITY + 1` 计算列数和卡片尺寸；唯一8与永恒9只在背包列表展示，不在合成材料网格占列，也不能加入材料区。发送请求时固定源材料快照和 `targetRarity`，结算只认领对应请求及实际产物；永恒产物9不能按源7加一判断。唯一的Shift批量请求仍只合一次，服务端扣5后其余暂存全部返还；永恒与普通等级保留原批量及精确 `consumed` 返余规则。

[ui-config.js](<../public/ui-config.js>) 的 `CRAFT_UI.background` 维护原预览区底色（当前 `#a9b88b`），工坊上半、下半材料well、可见滚动底与轨道及DOM背景统一引用它，避免永恒浅灰卡与背景混同。`CRAFT_UI.splitButtons={xInset:10,y:121,height:30,gap:8,fontSize:11}` 控制Super双按钮相对预览布局（px）；`superMinControlsHeight=168 px` 是Super控制区最低高度；`superInfo={chanceY:80,rulesY:100,resultY:165}` 控制Super概率/规则/结果文字相对位置（px）。既有普通等级尺寸、字体及动画手调保留。

## UI 动画和帧平滑

### 花瓣击碎衔接

花瓣收到 `destroyed:true` 后，从当前可见位置继续移到权威死亡点，同时播放既有的放大、透明消失效果。与怪物绑定时保存死亡点相对接触圆的真实偏移，随同一帧采样圆平移，不重新用半径求表面目标，也不对残影做硬投影；仅表现继续运动，不延后权威耐久归零或增加伤害。普通花瓣与蛋的各枚充能共用此路径。

`PETAL_DEATH.contactTravelRatio=0.5` 表示在现有 `MOB_DEATH.duration` 的前一半完成接触行程（当前为120ms），到达时仍有一半不透明度；取值应大于0、小于1。`MOB_DEATH.duration=240`、`scale=1.45` 保留原值。减少动态效果仍保留必要的接触位移，沿用不放大的淡出方式。残影接替死亡事件之前的旧活单元；后续权威快照中的回充出生不被屏蔽。

### `UI_MOTION`

`UI_MOTION` 只控制 UI 的滚动、面板、拖拽跟随和 reload 显示平滑，不改变世界模拟步长。带 `Ms` 的字段及以下时间字段均为毫秒：

- `scrollTimeMs: 75`：普通滚动平滑时间。
- `panelTimeMs: 65`、`reducedPanelTimeMs: 25`：面板开合平滑时间。
- `dragFollowTimeMs: 55`、`reducedDragFollowTimeMs: 25`：拖拽卡片跟随目标的平滑时间。
- `scrollSnapDistance: 0.1`：滚动吸附剩余距离阈值，按滚动距离使用。
- `panelSnapEpsilon: 0.002`：面板动画完成时的归一化误差阈值。
- `maxFrameDtMs: 50`：UI 平滑计算采用的最大单帧间隔，单位 ms；不会改变世界模拟步长。
- `fallbackFps: 60`：首次绘制等无可靠帧间隔时采用的参考帧率，单位 fps。
- `reloadSyncThresholdMs: 75`：reload 网络采样与本地平滑重新校准的同步阈值，单位 ms。
- `reloadIncreaseThresholdMs: 10`：检测 reload 剩余时间增加并触发重新校准的阈值，单位 ms。

动画配置中通用的 `profile.duration` 也按毫秒解释。角度字段若由其他 UI 动画 profile 提供，则按弧度解释；不要把毫秒时间或弧度值当作 CSS px 使用。

另外，`SLOT_SWAP_MOTION` 控制主/副槽交换：默认 `duration: 230 ms`、`reducedDuration: 100 ms`、`bend: 12 px`、`repeatGuardMs: 650 ms`、`acknowledgementGuardMs: 1500 ms`。`DEATH_BUTTON_MOTION` 控制死亡界面按钮过渡：默认 `duration: 360 ms`、`reducedDuration: 0 ms`。

普通装备模式下，点击任一主槽或副槽交换该列的两张卡；主槽为空、副槽有卡时也必须能切回。数字1–9对应前九列，0对应第十列，数字小键盘同样支持；长按重复键不反复交换，聊天/输入法组合输入不触发切换。保留工坊原有的槽位卸装入口，工坊材料卡不能拖成装备。

数字键的每次独立按下都发送一条有独立回执的切卡请求，可以连续切换多列，也可以在前一回执到达前再次切换同列；同列连续两次按发送顺序换回，不合并或丢弃按键。仍过滤长按产生的repeat；装备移动或装卡等待回执期间不混入切卡，鼠标槽位点击仍沿用单次等待策略。

槽位拖动沿用既有交互，不因修复改成点击取卡或松手前卸装：

- 越过拖动阈值才抬起，按配置软跟随鼠标/触摸；从主槽或副槽抬起后，松手前仍占用来源槽，花瓣继续工作，浮动卡实时显示该来源槽的耐久与 reload。
- 松到原槽时归位；松到另一已解锁槽时移动或交换，支持主→主、主→副、副→主、副→副，并按现有吸附距离判定邻近槽。
- 装备卡松到槽外时卸回背包；背包卡松到槽外时返回背包。背包抬起最后一张可用卡时网格立即补位，但不提前修改总库存。
- 指针取消、失去捕获、窗口失焦或断线时取消拖动并归位；服务端拒绝时回退到权威状态，归位/取消不重置原槽耐久或 reload。

背包与装备栏横向相交时，背包移到主槽上方，并按可用高度缩短滚动区，露出主副两行槽位供点击与拖入；宽屏不相交时沿用原位置。保留现有卡片尺寸、槽位缩放和拖拽吸附参数。

## 图标缓存

`CARD_ICON_CACHE` 控制卡片图案的离屏位图缓存：

- `logicalSize: 40`：图案缓存的逻辑尺寸，单位 px。
- `pixelRatio: 2`：缓存像素密度比例。
- `maxEntries: 192`：最多保留的缓存项数，必须为整数。

缓存物理尺寸由 `logicalSize × pixelRatio` 推导，默认是 `40 × 2 = 80 × 80` 像素。它只影响图案缓存的清晰度和内存占用，不改变卡片在 UI 中的 CSS 尺寸、槽位尺寸或布局。`logicalSize`、`pixelRatio` 和 `maxEntries` 都应为正数（`maxEntries` 还应为整数）。

## 其他配置组

这些组也位于同一个源码入口，字段值按 `ui-config.js` 的默认值使用：

- `UI_COLORS`：普通文字 `ink` 与次级提示 `muted` 均为 `#ffffff`，覆盖欢迎、升级、错误、断线重连、合成反馈、空态和操作说明，黑边仍统一使用 `GAME_TEXT`。语义DOM提示经 `--ui-text-fill` 同步。`cream: "#fffdf2"`、`line: "#d6dfc8"` 保持现值；稀有度和伤害数字等有含义的颜色保留。
- `PANEL_LAYOUT`：面板卡片尺寸、间距和面板尺寸。默认 `cardSize: 44 px`、`gap: 5 px`、`padding: 6 px`、`margin: 12 px`、`inventoryWidth: 260 px`、`inventoryHeight: 360 px`、`inventoryColumns: 5`、`craftWidth: 386 px`、`craftHeight: 520 px`、`craftControlsHeight: 176 px`、`craftPreviewSize: 64 px`。
- `PANEL_THEMES`：`inventory`、`craft`、`settings` 各自的 `fill`、`edge`、`well` 颜色。

## 统一血条与字体

- `STATUS_BAR_STYLE`：全部血条统一黑色空槽/边框、鲜绿当前生命、鲜红延迟受伤残影；经验条为鲜黄。血条不再按稀有度染色，也不在低血时把绿色切成红色。默认绿 `#30ed48`、红 `#ff3b3b`、经验黄 `#ffd52a`。`damageHeightRatio=0.7` 表示红色残影厚度为绿色的70%，在内部垂直居中，长度仍按残影生命量计算。
- [status-bars.js](<../public/status-bars.js>)：左上HUD、本人/他人主体和mob共用绘制与受伤残影状态。绿色也做平滑跟随，`HEALTH_TRAIL.greenChaseMs=75` 控制绿条追赶速度；红色记录刚失去的部分，`holdMs=250` 控制停留，`chaseMs=260` 控制追赶（约为绿色的1/3）；减少动态效果使用单独时长。红条露出的宽度是“延迟血量 − 当前血量”的差值，不是血量导数；它会在停留后自己向绿条收缩。红条按伤害种类处理：物理/接触伤害会创建并刷新红层，**毒伤不会新建或延长红层**；治疗时红层不会压在上升的绿条上方。最大生命变化/新实体初始化不伪造受伤，状态按实体ID区分，重连清理。
- 红绿填充各自两端半圆，不使用矩形裁切制造直角右端；宽度低于内部高度时逐渐缩成小圆，并按 `STATUS_BAR_STYLE.lowFillOpacityPower` 淡出，0时不画填充。
- `PLAYER_HUD.healthBorderWidth` / `PLAYER_HUD.xpBorderWidth`：左上血条、经验条的黑边线宽可分别调整；`PLAYER_HUD.healthBorderColor` / `xpBorderColor` 可分别改黑边颜色。`PLAYER_STATUS.borderWidth`、`MOB_STATUS.borderWidth`：主体下小条黑边。内部尺寸从外尺寸减去两侧边框推导；玩家小条固定宽度。mob血条宽度为 `clamp(radius × 2 × radiusWidthScale, minWidth, maxWidth)`，当前 60–140；垂直距离为 `offsetY + radius × offsetYScale`，大型 mob 会自动留出更多空间。名字写在上方 `labelGap`，等级写在下方 `levelGap`；训练假人的个人 DPS 再下一行 `dpsGap`，使用 `dpsFontSize`/`dpsColor`。
- mob统一显示同款血条，名字在**血条上方**左对齐，稀有度名称在**血条下方**右对齐，仅等级文字使用等级色。既有 `showLabel` 仍控制是否绘制标签，例如蜈蚣身体不重复标名字；每节血条仍独立。
- `GAME_TEXT` 是整个游戏的唯一字体/描边入口：`family` 默认 Segoe UI + 中文回退，`weight=700`；`outlineRatio`（当前用户手调0.10）表示Canvas描边线宽=实际字号×比例，纯黑描边。调整比例可一起改变界面、伤害数字、玩家/mob标签、卡片角标、提示窗和DOM文字，不再为HUD/提示窗/角标单独调黑边。
- [typography.js](<../public/typography.js>) 的 `gameFont` / `paintText` 共用字形和描边。`paintText(ctx, text, x, y, size, maxWidth, color)` 默认取 `UI_COLORS.ink`；不从之前绘图的 `ctx.fillStyle` 继承颜色。等级、伤害、带颜色的聊天和用户指定的文字颜色必须显式传 `color`，保持其语义色。限宽时均匀缩小实际字号，再按缩后字号计算描边；不单独压扁字体。DOM用同一配置设置CSS变量，并用半个Canvas线宽对应可见外缘。各处字号层级保留。
- 首屏通过 [index.html](<../public/index.html>) 引用同源外部 [typography-init.js](<../public/typography-init.js>) 初始化字体，不等待整个游戏内容模块加载，也不依赖 CSP 禁止的内联脚本。普通DOM文字和占位提示共用 `--ui-text-fill` / `--ui-muted-text-fill`；占位提示显式设置颜色与不透明度。花朵装饰、已有语义色、禁用反馈与透明聊天IME桥分别保留原规则。普通关闭符号、空槽加号、主副槽标签和面板标题引用普通文字色，不能另设深色覆盖。

设置、右侧UI（含地图说明、在线/坐标/延迟、右侧触控按钮）和槽内卡名使用白色文字填充；`UI_TEXT_FILL.settings/right/slotName`控制这三组颜色，黑描边仍走`GAME_TEXT`。Canvas与语义DOM通过同一组参数保持一致。

右侧奖励/花园巡游与最近拾取面板均已彻底移除；旧存档已有库存物品不回收。

## 玩家状态、等级色与天赋

- `PLAYER_HUD`：左上两条无背景板胶囊的宽高、间距、名字/经验字号和边框厚度，配色引用 `STATUS_BAR_STYLE`、文字引用 `GAME_TEXT`。`avatarRadius`/`avatarGap` 控制血条左侧花花主体的半径及其与血条的距离；血条不是从圆头像右侧另起一个胶囊，而是用 `healthBorderColor` 从 HUD 左端画成一整块长板，左端压在花花主体下方，绿色血量填充长板右侧，因此视觉上是从花朵向右伸出的同一块板。头像复用 `drawFlowerBody`，眼睛和嘴会像世界主体一样随鼠标方向转动；世界主体与头像传入同一份玩家快照，今后新增的中毒等主体状态层也应写在该函数内，两处会同时生效。玩家 ID 居中显示在血条内，不再显示 HP 数值。血条与经验条尺寸、移动端宽度和当前用户手调值以 `ui-config.js` 为准；`healthBorderWidth`/`xpBorderWidth` 与对应 `*BorderColor` 分别控制两条胶囊的黑边。名字使用玩家显示名称（ID），没有冒号。经验平时为 `lvN`，鼠标悬停为本级 `current/need`，数字共用 [format.js](<../shared/format.js>) 的 `compactNumber`，按 k/m/b 缩写，不显示累计总经验。
- `PLAYER_STATUS`：花主体下的小血条宽高、距离、配色和文字字号。`width` 是固定宽度，不是按玩家体型缩放的最大值；玩家花盘尺寸统一，所以不做比例变化。自己只显示小血条；别人血条下方左对齐显示名字、右对齐显示 `lvN`，等级文字按该玩家主副槽最高装备稀有度染色。
- 等级/稀有度色唯一来源是 [rarities.js](<../shared/rarities.js>) 的 `RARITY_COLORS`，`RARITIES` 和 `rarityColor(index)` 都引用它；[catalog.js](<../shared/catalog.js>) 保留兼容导出。卡片、等级文字等不另写一张颜色表。
- `COUNT_BADGE`：库存卡和天赋图标共用右上倾斜 `xN` 的字号、偏移和倾角；`talentRightInset` 单独把天赋角标向右压到图标角上，字体与描边仍使用 `GAME_TEXT`；天赋显示剩余可花点数（含0），总预算是当前等级×2。
- `TALENT_LAYOUT`：天赋面板尺寸、root 固定位置、节点大小和连线宽度；配色采用 `PANEL_THEMES.talents`。X 打开/关闭天赋。

经验和天赋的玩法数据属于共享服务端配置，不能只改 UI 假装生效：

- [progression.js](<../shared/progression.js>) 的 `XP_CURVE` 定义升级成本：Lv1→2为15，早期每级×1.274取整到Lv30→31约16745，Lv30之后每级×1.1275取整；等级无上限。`xpForLevel(L)` 返回 L→L+1 成本。存档保留当前等级，本级经验超过新成本时按新曲线结转，不按总累计经验重算或降级。`PLAYER_STAT_CURVE` 提供Lv1 216生命/27体伤，等比到Lv60的11634/1454，之后封顶；等级无上限。
- [talents.js](<../shared/talents.js>) 的 `TALENT_NODES` 维护节点ID、父节点、成本、分支加成与树内位置。root 消耗1点；生命/转速/冷却/花瓣延伸/花瓣生命/Duplicate六条链各节点2点，必须先解锁父节点，服务器拒绝重复购买/余额不足/越过前置。
- 同分支只取最高已解锁档位：生命为绝对比例，转速直接给总公转速度加固定弧度/秒，冷却按 `基础reload × (1 - reloadBonus)`（最高 -75%），延伸只作用于进攻/延展位，基础轨道在 `PETAL_ORBIT` 中配置（进攻/普通/防御），花瓣生命最高+300%。基础生命由 `PLAYER_STAT_CURVE.health` 按等级取整，花瓣额外生命在天赋计算后相加，不被放大。购买只提升上限/即时属性，不回复当前生命。已解锁ID写入本人profile的 `talents` 并持久保存。

- Duplicate有两级（root→duplicate1→duplicate2），基础主体数>=2的卡分别总计+1/+2主体；light基础5，依次为5/6/7，蛋按自身egg.count基数增长。单主体不增，卡的被动仍按卡计一次。购买/撤回只增删末尾身体，已有身体状态保留，新增进入reload；节点树高度继续由TALENT_NODES最大y自适应。卡面与提示使用 `resolvePetalBodyCount`，权威bodyCount/eggCount优先，否则按当前玩家天赋解析；库存count不参与，环上单元bodyCount=1。图案缓存包括最终主体数，普通多主体用定义bodyOrbitRadius绕中心均分，蛋沿用模块已有排布，不重复套层。

UI/纯绘图变更刷新页面生效；经验、天赋定义、服务端结算与同步变更，需要用户应用服务端变更后再刷新。本轮未授权时 agent 不自行执行检查或启停服务。

修改 UI 配置后只需刷新浏览器以加载源码配置。不要把 `ui-config.js` 当作服务端玩法配置入口。

## 设置面板

右上角旧的声音/全屏/设置三个图标已移除；全屏使用浏览器 F11，设置通过左侧栏或 Esc 打开。设置面板不再绘制全屏遮罩，只显示面板本身，分“常规 / 声音 / 操作”三页：

- 常规：鼠标跟随、伤害数字、减少动态效果。
- 声音：音乐/音效开关，原顶部音乐图标的功能移到这里。
- 操作：操作提示独立成页，不再和开关混排。
- 面板宽度、各页高度、标签高度、行距和提示行距在 `PANEL_ART.settings` 中调整；默认 260 px 宽，三页分别为 218/172/290 px 高，保持小巧。设置内字号仍沿用原有层级，不因收窄面板而缩小。

## 场景、实体特效与客户端调参

`ui-config.js` 末尾新增了以下分组，仍然只有这一个浏览器 UI 调参入口：

- `UI_PALETTE`：Canvas 面板、按钮、图标、地图标记的统一语义色板。
- `PANEL_ART`：面板外框、地图面板、左侧栏、聊天、滚动条、卡名、死亡/重连、触屏和 Toast 的通用布局值。
- `SCENE_ART`：地形底色、网格、边界和装饰分布；地块本身颜色仍来自 `WORLD.biomes`。
- `PLAYER_ART` / `MOB_ART`：玩家花朵面部与配色、怪物通用阴影和白闪边界；具体怪物图案不在这里。
- `MINIMAP_ART`：DOM 小地图和 Canvas 地图面板的标记尺寸。
- `DAMAGE_TEXT` / `MOB_DEATH` / `PARTICLES` / `EFFECTS`：伤害数字、死亡动画、粒子和掉落卡。
- `PETAL_TOOLTIP`：花瓣提示窗的配色、尺寸、行高和最大宽度。提示窗与背包原生 title 的属性值共用 [format.js](<../shared/format.js>) 的 `compactStat`：低于 1k 保留小数，达到 1k 后用 k/m/b 缩写。
- `CLIENT_TIMING` / `AUDIO`：客户端刷新、插值、网络重试、输入和纯代码音效。`selfPositionTimeMs: 35` 仅对自身显示世界坐标增加轻微指数惯性，设0关闭；镜头每帧直接对齐该位置，因此主体始终在视口正中心。`selfPositionSnapDistance: 500`（世界单位）以内使用惯性，超过该距离或生死状态切换时直接对齐；花瓣 `ring` 仅叠加与主体一致的显示平移，保留相对主体的原采样位移、公转和跟随滞后，不另做一层平滑；破壳/死亡残影从修正后的可见位置接续至原权威接触点。其他实体与服务端权威坐标沿用原逻辑。
- 绘制路径点、形状坐标和循环索引仍留在场景代码中；只有可调颜色、尺寸、时长、阈值和动画参数进入配置。

掉卡与拾卡仍共用缓存卡面及原预存曲线。掉卡年龄由每张卡首次观察的权威服务器时刻加本地经过时间映射，不直接减去可能超前的全局白闪时钟；新出生事件没有明确服务器观察时间时从自身 `born` 起飞，不根据本地停顿推测已飞时间。后续快照可向前校正、不倒退或重播，晚可见的已落地卡不重新起飞；拾卡从同一修正后的当前位置接续并沿用原淡出。

多主体卡面通过 [multi-body.js](<../shared/presentation/multi-body.js>) 从正上方开始按主体数绕中心等分。类型只配置主体自身半径（或形状尺寸）和中心距离；主体按配置原样绘制，允许重叠，没有外边界、最小间隙或自动缩放参数。`bodyCount / eggCount` 是主体数，库存 `count` 是堆叠数，两者不能混用；图案缓存键包含实际主体数，装备槽、拖动卡、提示窗与掉/拾卡都传递该维度。

旧导出 `CARD_RELOAD_SPIN_N`、`CARD_DARKEN_AMOUNT` 等保持兼容。修改 UI 值只需刷新页面，不影响服务端 tick 或存档。

共享玩法配置统一放在 [`../shared/config/`](../shared/config/)：`balance.js`、`simulation.js`、`progression.js`、`talents.js`、`rarities.js`、`petals.js`、[contact.js](<../shared/config/contact.js>)、`craft.js`。实际值只维护一份；balance 配置是无目录依赖的常量与按 definition 解析层，[兼容适配](<../shared/balance.js>) 才按 type 查询目录。生物和花瓣的绘制常量放在各自类型文件顶部，属于类型私有配置，不放进 UI 配置或共享目录。

## UI 状态、运动和请求归属

- [ui-state.js](<../public/ui-state.js>) 维护面板、连接/死亡、合成反馈、聊天记录、设置页与 Toast；Canvas 消费同一状态，DOM 镜像状态并承接真实输入框的焦点/IME，不反向作为第二份业务状态。`craftMode` 从面板派生，等待状态从当前请求派生。
- [commands.js](<../public/commands.js>) 按命令与 requestId 管理完成、超时、取消；超时仅同步资料，不自动重试消耗命令，同步失败转重连。客户端与 Canvas 共用 [equipment.js](<../shared/equipment.js>) 的基础可用量和移动投影，拖拽/临时合成预留在 UI 层单独处理。
- 实际运动、白闪、死亡位置只读 `ring`；`petals` 是槽位卡面数据。普通与多充能条目共用采样和出生过渡，保留权威软接触位置、不再硬投影，多枚蛋以稳定 key 独立受伤。蛋提示显示真实本体伤害和每枚耐久，卡面仍按充能数量离散显示，孵化或卸装消失不伪造击碎动画。
- Canvas 地图与隐藏小地图均读 `renderedScene`；方形映射、尺寸和颜色仍由既有 UI 配置控制。蚁穴与 queen 已成为普通怪物，不依靠客户端 ID 特判隐藏红点。
- 白闪探针在真实 overlay `fillRect` 期间读取 canvas 的 `__florrFlashIdentity` / `__florrFlashModel`；`drawImage` 源层提供 `__florrEffect`，调试 ring 提供 owner、key、flashIdentity、flashStrength。不要用缓存宽高猜实体类别。

本轮保留现有字体、血条、卡片、布局和动画手调值；实现及回归代码已保存，未执行测试或浏览器验证。
