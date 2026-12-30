# 安装到 Windows 或 Linux

下载 [v0.2.0 通用包](https://github.com/jwv2582302071-gif/personal-memory/releases/download/v0.2.0/personal-memory-0.2.0.zip) 并解压，或克隆本仓库。安装 [Node.js 24 LTS](https://nodejs.org/)。推荐 24.11 或更高的 24.x 版本，使用内置 SQLite 和完整 ICU。打开终端运行 `node -v` 核对版本。

## Windows

在解压得到的 `personal-memory` 目录双击 `start.cmd`，保留命令窗口。也可以在该目录的 PowerShell 中运行 `.\start.cmd`。若刚安装 Node.js，请重新打开终端让 PATH 生效。

## Linux

在项目目录执行 `sh start.sh`。保持终端开启，或使用 `sh pm.sh start` 后台启动。用 `sh pm.sh status` 查看状态，运行 `sh pm.sh stop` 停止后台服务。Android Ubuntu 另有[手机包与部署说明](ANDROID.md)。

前台运行时按 Ctrl+C 停止。已在后台启动的实例请先停止再启动同端口服务。

## 第一次使用

1. 在运行服务的设备上打开 [本机首页](http://127.0.0.1:3786/)，设置至少 8 个字符的管理密码。首次设密仅限回环地址。默认工作区叫“个人空间”。
2. 在“模型设置”中填写服务商给出的 Base URL、API Key 和模型名称。地址一般以 `/v1` 结尾，程序自动拼接 `/chat/completions`。本地免密模型可留空密钥。先点“测试连接”，成功后点“保存配置”。测试调用仅验证模型能返回文本，提取还要求模型按提示输出 JSON。
3. 在“对话提取”粘贴以下虚构对话，点击“提取并保存”。建议每位说话人单独一行，纯文本默认按用户发言处理。

```text
用户：我每周六都会去西湖骑行，已经坚持了三年。
助手：建议你试试攀岩。
```

4. 在“记忆库”按标签、内容、分类或性质查找骑行记忆，点击“查看与编辑”。保存后该条目由手动修改锁定。自动更新测试可在手动编辑之前提交“更正一下，我现在每周日去西湖骑行，周六不去了”。
5. 在“回忆”输入“我平时去哪里骑行？”，调整数量和字符上限，查看排序和可复制的上下文。回忆只使用本地检索。
6. 手机连入同一局域网，浏览器打开启动输出中电脑对应网卡的地址，使用相同密码登录并选择相同工作区。地址随 DHCP 变化。手机访问电脑上的服务时需使用电脑的局域网 IP。若超时，请检查两台设备间的网络隔离和 Windows 防火墙专用网络入站设置。

## 运行参数

| 环境变量 | 默认值 | 含义 |
| --- | --- | --- |
| `PM_HOST` | `0.0.0.0` | 所有 IPv4 网卡。仅本机访问可设为 `127.0.0.1`。首次初始化需能通过回环地址访问 |
| `PM_PORT` | `3786` | 服务端口，值为 0 时由操作系统分配 |
| `PM_DATA_DIR` | 项目下的 `data` | SQLite 和模型加密密钥目录。自定义相对路径按进程工作目录解析 |

PowerShell 自定义示例

```powershell
$env:PM_HOST = '127.0.0.1'
$env:PM_PORT = '4100'
$env:PM_DATA_DIR = Join-Path $env:LOCALAPPDATA 'personal-memory'
node server.js
```

Linux 和 Ubuntu ARM64 自定义示例

```sh
PM_PORT=4100 PM_DATA_DIR="$HOME/.local/share/personal-memory" sh start.sh
```

## 更新

升级前在原目录运行 `node snapshot.js`，私下保存快照，停止原服务。将新版本解压至独立目录，启动前把快照里的 `memory.sqlite` 和 `model.key` 一起复制到新版本空的 `data/`，或让新服务的 `PM_DATA_DIR` 指向原数据目录。验证登录、记忆和模型设置后再处理旧目录。
