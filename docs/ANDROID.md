# Android 手机 Ubuntu ARM64

下载 [personal-memory-arm64.tar.gz](https://github.com/jwv2582302071-gif/personal-memory/releases/download/v0.2.0/personal-memory-arm64.tar.gz)。使用 DSH Go 时另下载 [插件](https://github.com/jwv2582302071-gif/personal-memory/releases/download/v0.2.0/dsh-personal-memory-0.2.0.tgz)。前者为独立服务，含官方 Linux ARM64 Node.js 24.24.0 可执行文件和许可证，后者由 DSH Go 导入。程序包只含公开文件。Ubuntu 使用 glibc，在 Ubuntu 私有家目录中解压运行。可以通过 DSH Go 的文件管理功能把服务包导入 Ubuntu 的 `$HOME`，以下命令假设家目录下尚无同名项目。

```sh
cd "$HOME"
tar -xzf personal-memory-arm64.tar.gz
cd personal-memory
./runtime/node --version
```

**沿用电脑上的全部数据**。先在 Windows 项目目录执行 `node snapshot.js`。把输出目录里的 `memory.sqlite` 和 `model.key` 一起通过 USB 或 SSH 复制到手机 Ubuntu 的 `~/personal-memory/data/`，目录不存在时先执行 `mkdir -m 700 data`。仅在首次启动前放入空的数据目录。如手机上已有数据，请将快照复制到独立目录并用 `PM_DATA_DIR` 指定。完整快照含个人记忆、登录配置、模型配置及解密材料，需私下保管。迁移后使用原管理密码。两台主机各自运行是两份数据库，选手机作为主库后，电脑浏览器也应打开手机的地址。若首次创建空库，在手机网页设密并配置模型即可。

```sh
sh pm.sh start
sh pm.sh status
```

手机浏览器打开 [本机管理页](http://127.0.0.1:3786/)，电脑使用手机 Wi-Fi 地址和同一端口。用 `sh pm.sh restart` 重启，`sh pm.sh stop` 停止，`sh pm.sh backup` 创建完整快照。使用自定义数据目录时，所有命令都需采用同一 `PM_DATA_DIR`。后台日志在数据目录的 `service.log`，用 `sh start.sh` 可直接前台查看。Android 可能限制后台进程，需让 Ubuntu 宿主保持运行。手机重启后再次执行 `sh pm.sh start`。

首次使用请参照[设密和模型配置](INSTALL.md#第一次使用)。需要自动处理对话时，继续[安装 DSH Go 插件](DSH-GO.md)。需要从其他网络访问时，参照 [Tailscale 配置](TAILSCALE.md)。
