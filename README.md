# 忆屿 · Personal Memory

忆屿是一套可以跑在电脑或 Android 手机上的个人 AI 长期记忆服务。把不同客户端接到同一个工作区，换个对话也能用上之前说过的习惯、偏好和项目进展。

[下载 v0.2.0](https://github.com/jwv2582302071-gif/personal-memory/releases/tag/v0.2.0) · [安装指南](docs/INSTALL.md) · [接入 DSH Go](docs/DSH-GO.md) · [HTTP API](API.md) · [更新记录](CHANGELOG.md)

![记忆库按分类展示虚构的摄影、骑行和绘画记忆](docs/images/library.png)

## 换个对话，试试回忆

第一次聊天时，你提到「我周六通常七点前出发去西湖骑行」。另一次聊天中，你说「拍街景我喜欢用 35mm 定焦」。等到周末，你只要问「周六想去西湖骑行，几点出发合适？拍街景带哪支镜头？」

忆屿按问题在本地选出两条记忆，交给接入的聊天客户端。你可以在「回忆」页查看命中内容，调整条数和字符上限。下面的截图使用虚构数据。

![回忆页从九条示例记忆中选出骑行时间和常用镜头](docs/images/recall.png)

## 快速开始

| 使用场景 | 下载与启动 |
| --- | --- |
| Windows | 安装 [Node.js 24 LTS](https://nodejs.org/)，解压 [通用包](https://github.com/jwv2582302071-gif/personal-memory/releases/download/v0.2.0/personal-memory-0.2.0.zip)，双击 `start.cmd` |
| Linux | 安装 Node.js 24 LTS，解压通用包，进入项目目录运行 `sh start.sh` |
| Android 上的 Ubuntu ARM64 | [手机包](https://github.com/jwv2582302071-gif/personal-memory/releases/download/v0.2.0/personal-memory-arm64.tar.gz) 自带 Node.js，在 Ubuntu 家目录解压后进入 `personal-memory`，运行 `sh pm.sh start`。详见[手机部署](docs/ANDROID.md) |
| DSH Go | 启动上面的服务，再从本地导入 [插件](https://github.com/jwv2582302071-gif/personal-memory/releases/download/v0.2.0/dsh-personal-memory-0.2.0.tgz)，到管理页配对。详见[接入指南](docs/DSH-GO.md) |

在运行服务的设备上打开 [http://127.0.0.1:3786/](http://127.0.0.1:3786/)，创建管理密码。也可以直接从源码运行 `node server.js`，服务使用 Node.js 内置 SQLite，无需安装 npm 依赖。

1. 想先体验回忆，可以在「记忆库」手动新增几条记忆，再到「回忆」页提问。这个过程可离线完成。
2. 要自动提取，在「模型设置」填写兼容 OpenAI Chat Completions 的接口地址、密钥和模型名，测试后保存。
3. 打开「对话提取」，粘贴一段对话并点击「提取并保存」。到「记忆库」检查事实、推测及其依据。手动修改的内容会锁定，自动更新优先保留你的修正。
4. 通过 DSH Go 插件或 [API 调用示例](API.md) 接入其他会话。不同设备应访问同一个服务地址并选择同一工作区。[电脑访问手机及 VPN 共存](docs/TAILSCALE.md)

## 数据和隐私

- 记忆和设置默认保存在本机 `data/`。忆屿保存提取结果、去重指纹和必要的会话信息，完整对话仅参与处理。提取时，配置的模型会收到筛选后的用户文本和相关记忆。插件回忆到的内容会进入当轮聊天请求。
- 工作区按用途隔离，可暂停提取或开启无痕。DSH Go 还支持为单个会话设置只读、只写和无痕。模型可能误判假设和引用，请在提交前移除凭据。
- 默认在所有 IPv4 网卡监听，局域网使用 HTTP。只在本机使用时将 `PM_HOST` 设为 `127.0.0.1`。跨网访问可使用私有网络。
- 备份工作区时，在「工作区」导出加密文件。完整迁移还需要数据库和模型解密密钥。请将私有备份与源码分开保管。[提取规则、备份与恢复](docs/DATA.md)

## 开发与反馈

在 Node.js 24 下运行 `node --test` 即可执行离线测试。欢迎在 [Issues](https://github.com/jwv2582302071-gif/personal-memory/issues) 提交可复现的例子，请使用虚构对话并移除个人配置。实现细节见[开发进度](PROGRESS.md)。

项目代码采用 [MIT 许可证](LICENSE)。手机包中的 Node.js 及所含第三方组件适用随包提供的 `runtime/LICENSE`。
