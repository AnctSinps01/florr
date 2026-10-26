# 研究记录与来源

研究日期：2026-10-25。目标是在本目录部署可玩的 Florr 类页游，并保留可修改的服务器源码。

## 结论

找到真正能自托管的开源替代，最有价值的是 **[Flowrix](https://github.com/flowrix-io/florr_clone)**。已在本目录下载完整仓库的 `web` 分支，并使用仓库自带的 C++→WASM 双端产物启动，避免安装 Emscripten 和原生编译器。根目录还提供独立编写的 Node.js + Canvas 版本“花间”，它不引用上游源代码或图像，便于直接修改规则。

这两者均为独立游戏/社区替代，不兼容官方账号、存档和网络协议。官方现行服务端源码和协议未取得；未把社区协议冒充官方协议。

## 实际检查的候选

| 项目 | 许可 | 本次实际检查 | 选择 |
| --- | --- | --- | --- |
| [Flowrix](https://github.com/flowrix-io/florr_clone) | AGPL-3.0-or-later | 已克隆；读取 README、package、C++客户端/网络代码；执行预编译服务器并做浏览器检查 | 提供本地启动入口，默认3001 |
| [rrolf](https://github.com/PaulJohnson1/rrolf) | AGPL-3.0 | 已克隆；README要求 Debian、Emscripten、libwebsockets、CMake，原生游戏服+Node主服+WASM客户端 | 留作研究，未声称已编译运行 |
| [LibreFlorr](https://github.com/libreflorr/libreflorr.io) | GPL-3.0（根LICENSE） | 已克隆；读取README、package、服务器；Express/ws/MessagePack，30Hz波次场地 | 留作研究，不用于主服务 |
| [gardn](https://github.com/trigonal-bacon/gardn) | AGPL-3.0 | GitHub公开资料核查，C++/WASM旧版PvP | 未下载，Flowrix已有其衍生实现 |
| [flooooio](https://github.com/youdie323323/flooooio) | MIT | 公开资料称 abandoned、bitrot 导致无法游玩 | 不采用 |
| [florr3d](https://github.com/meh-a/florr3d-public) | CC BY-NC 4.0 | 公开资料显示 Three.js/Node/WebSocket/SQLite | 三维且非商业限制，不作为本次二维主实现 |

Flowrix 的 README 明确指出，2026年10月由 GPL 改为 AGPL，因为包含 gardn 改编代码。保留上游 LICENSE 和源码；根目录 MIT 仅覆盖独立编写部分，不改变任何 upstream 文件的许可。上游代码许可不自动构成官方商标或所有图像素材的单独授权证明。

## Flowrix 部署发现

- `dist/` 包含 `server.js`、`server.wasm`、`bundle.js`、`bundle.wasm`、对应 `.bin` 和页面，客户端/服务端版本配套。
- `node dist/server.js --help` 可直接执行，运行不需要安装可选 WebTransport 包。
- package 的 `start_nobuild` 含 POSIX `${PORT:-3000}`，Windows应直接执行Node。根目录启动器已经处理。
- 预编译服务器默认监听所有网卡。我们以 Node preload 适配到 `127.0.0.1`，没有修改上游生成文件。
- 实测发现 Windows `path.resolve` 产生反斜杠，Emscripten虚拟FS按POSIX分隔符解析，使原账户写入MEMFS而不落盘。启动适配只对 `--db` 所指文件转换为正斜杠（不能全局转换，否则会破坏上游静态资源路径校验）。修复后真实磁盘出现账户数据库、管理密钥，并验证重启后的同账户登录。
- 上游会生成管理数据库密钥文件；账户数据库和密钥放在项目 `data/`，不放进 HTTP 静态目录。
- C++ `protocol.h` 显示该社区版本协议62、30Hz模拟、20Hz快照；这是 Flowrix 自己的协议，不能推断官方游戏相同。
- 重新编译需要上游文档所述 Emscripten 工具链；本次运行已有匹配的预编译产物，没有声称已从 C++ 重建。

## 官方与社区资料的证据边界

[官方入口](https://florr.io/) 的直接请求遇到 Cloudflare JavaScript 验证，没有继续绕过。网页工具对部分站点报地址解析限制；使用公开 GitHub HTTP/API获取仓库信息可以成功，故转向开源实现。没有连接官方游戏 WebSocket，没有获取账号凭据，没有压力测试官方服务器。

玩法资料入口：[Controls](https://florrio.fandom.com/wiki/Controls)、[花瓣](https://florrio.fandom.com/zh/wiki/花瓣)、[生物](https://florrio.fandom.com/zh/wiki/生物)、[稀有度](https://florrio.fandom.com/wiki/Rarity)、[合成](https://florrio.fandom.com/zh/wiki/合成)。上述 Wiki 正文没有成功核验，而且部分搜索结果属于旧版或玩家自创页面。因此花间采用自己的数值、概率、地图与怪物池，明确以 `shared/catalog.js` 为准。

## Canvas钩子实验

`tools/inspect-flowrix.js` 只对本机3001页面注入浏览器标准 Canvas2D/OffscreenCanvas2D 绘制调用计数，记录绘制活动、WebSocket消息类型计数，并截图。未向官方页面注入脚本。

实验说明了局限：游戏文字不一定调用 `fillText`，可能经矢量路径或字形缓存绘制；界面完全在Canvas内时DOM没有按钮。绘图钩子不能自动还原服务端规则、账户数据或完整实体列表。Flowrix 入场定位采用其已公开 C++ 布局和网络消息验证。自己的客户端则直接提供 `window.__florrDebug` 用于读取本地接收到的状态。

标准参考：[Canvas getContext](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext)、[CanvasRenderingContext2D](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D)、[Chrome网络面板](https://developer.chrome.com/docs/devtools/network/reference)。
