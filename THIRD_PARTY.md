# 第三方来源与许可证

本目录独立实现和下载的上游项目分别授权，根目录MIT不重新授权上游代码。

| 组件 | 来源 | 固定提交 | 许可与本地位置 |
| --- | --- | --- | --- |
| Flowrix（已运行） | https://github.com/flowrix-io/florr_clone | `a369d2dbd02c82588afc2ecb9963597ce8b40679`，web分支 | AGPL-3.0-or-later；[完整源码](upstream/flowrix/)、[许可证](upstream/flowrix/LICENSE) |
| rrolf（仅研究） | https://github.com/PaulJohnson1/rrolf | `38762227250a8b879beca99ce5d4b515eb55a546` | AGPL-3.0；[源码](upstream/rrolf/)、[许可证](upstream/rrolf/LICENSE) |
| LibreFlorr（仅研究） | https://github.com/libreflorr/libreflorr.io | `b2b49d5b58f858202520426635a70e835e36e388` | GPL-3.0；[源码](upstream/libreflorr/)、[许可证](upstream/libreflorr/LICENSE) |
| ws | https://github.com/websockets/ws | 以[锁文件](package-lock.json)为准 | MIT；花间WebSocket运行依赖 |
| Playwright | https://github.com/microsoft/playwright | 以[锁文件](package-lock.json)为准 | Apache-2.0；仅浏览器验证开发依赖，下载浏览器另有其自身许可 |
| Prettier | https://github.com/prettier/prettier | 以[锁文件](package-lock.json)为准 | MIT；仅源码格式化开发依赖 |

Flowrix 内部包含 gardn 衍生代码及其自己的第三方实现；上游版权、源码和许可证保持完整。预编译双端未改动，启动适配放在根目录的[启动器](tools/start-flowrix.js)和[回环绑定与Windows存档适配](tools/loopback.cjs)。本次没有把AGPL/GPL代码复制进MIT版花间。

上游的代码许可证不自动证明官方名称、商标及每项素材的独立使用权。花间客户端的花朵、生物与花瓣是Canvas路径原创绘制，没有下载或抽取官方素材。没有取得官方Florr服务端、账号或协议。

如再分发或公开部署修改后的Flowrix，应遵守AGPL对对应源码和版权声明的要求；具体以原许可证为准。
