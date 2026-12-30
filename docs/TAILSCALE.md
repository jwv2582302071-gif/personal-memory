# 让电脑通过 Tailscale 访问手机，同时使用其他 Android VPN

手机充当主库时，手机浏览器和插件继续使用 `http://127.0.0.1:3786/`。电脑登录同一 Tailscale 网络后，使用 [手机管理页](http://memory:3786/) 或手机 Ubuntu 节点的 Tailscale IPv4 地址。手机上的 Android 原生 Tailscale 可以保持关闭，其他 VPN 可以使用系统 VPN 槽位。若电脑也运行着一份忆屿，电脑上的 `127.0.0.1` 指向电脑自己的数据库。

首次配置时，先给忆屿设置管理密码，在 Ubuntu 终端执行 `mkdir -p -m 700 "$HOME/.pm-tailnet"`。将 [Tailscale 官方 Linux ARM64 静态包](https://pkgs.tailscale.com/stable/) 中的 `tailscale` 和 `tailscaled` 放到 Ubuntu 的 `~/.pm-tailnet/`，在该终端执行以下命令。按提示确认设备加入电脑所在的网络，核对设备名和 IP 后再执行端口转发。示例使用忆屿默认端口，修改端口时需同步调整转发规则。

```sh
umask 077
cd "$HOME/.pm-tailnet" || exit 1
chmod 700 . tailscale tailscaled
nohup ./tailscaled --tun=userspace-networking --no-logs-no-support \
  --state="$PWD/tailscaled.state" --socket="$PWD/run.sock" \
  </dev/null >service.log 2>&1 &
./tailscale --socket="$PWD/run.sock" up --hostname=memory --accept-dns=false --accept-routes=false
./tailscale --socket="$PWD/run.sock" ip -4
```

```sh
./tailscale --socket="$PWD/run.sock" serve --bg --tcp=3786 tcp://127.0.0.1:3786 && touch enabled
./tailscale --socket="$PWD/run.sock" serve status
```

`sh pm.sh start` 发现 `~/.pm-tailnet/enabled` 时会启动用户态节点，Serve 从私有状态文件恢复配置。此目录含设备身份，请仅保存在该设备。按[接入指南](DSH-GO.md)启用插件自启动后，手机重启时打开 DSH Go 并保持本机引擎运行即可。电脑端需保持 Tailscale 在线。若其他 VPN 限制连接，先检查其对 DSH Go 的联网规则。

若要关闭这条访问路径，在手机 Ubuntu 中执行以下命令，依次关闭转发、断开专用节点并取消随忆屿启动。

```sh
cd "$HOME/.pm-tailnet" || exit 1
./tailscale --socket="$PWD/run.sock" serve --tcp=3786 off
./tailscale --socket="$PWD/run.sock" down
rm -f enabled
```
