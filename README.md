# ResellLedger · 鱼仓有数

## 在 Windows 本地运行

需要 Node.js 24 或以上。在项目目录运行：

```powershell
npm.cmd start
```

访问 [本地工作台](http://127.0.0.1:5179/)，打开即进入工作台。如需更换端口，在启动前设置 `PORT` 环境变量。本地数据库和商品图片默认位于 `data`。

按「商品库存 → 进货管理 → 订单管理」录入业务。每一进货明细生成一个批次，订单选择具体批次。经营报表按成交日期确认销售，已完成的退款和退货入库按各自业务日期调整。刷单订单在「经营报表 → 订单类型 → 刷单」中查询和导出。

运行 `node smoke.mjs` 可用独立临时数据库走一遍验收流程。

## 部署到飞牛 NAS

### 首次部署

在飞牛安装并启动 Docker，然后通过 SSH 登录 NAS，将项目克隆到 `/vol1/1000/ResellLedger`。GitHub SSH 连接使用 NAS 已配置的密钥。 [GitHub SSH 配置说明](https://docs.github.com/en/authentication/connecting-to-github-with-ssh)

```sh
cd /vol1/1000
git clone git@github.com:MG-Freedom/ResellLedger.git
```

如果已经克隆成功，直接进入项目目录。迁移 Windows 上的账本时，先停止 Windows 上的应用，再把 `D:\code\ResellLedger\data` 整个复制到 `/vol1/1000/ResellLedger/data`，然后启动容器。

```sh
cd /vol1/1000/ResellLedger
docker compose up -d --build
docker compose ps
```

服务显示 `Up` 后，在同一局域网打开 `http://<NAS IP>:5179/`。应用免登录，请在可信局域网内访问。如需变更端口或数据路径，在项目目录的 `.env` 中设置 `LEDGER_PORT` 或 `LEDGER_DATA_DIR`。

### 更新

先将新版代码提交并推送到 GitHub 的 `main`，然后在 NAS 上执行：

```sh
cd /vol1/1000/ResellLedger
git pull --ff-only && docker compose up -d --build
docker compose ps
```

Git 忽略本地 `data` 和 `.env`。更新时保留数据目录。备份时先执行 `docker compose stop`，复制整个数据目录，然后执行 `docker compose start`。恢复时先停止服务，将现有目录移到一旁留存，再把备份复制回原挂载位置。启动后核对订单、库存和图片。

### 构建时报镜像源 401

如果日志显示从 `docker.fnnas.com` 获取 `node:24-bookworm-slim` 返回 `401 Unauthorized`，先在 NAS 上单独测试基础镜像能否拉取：

```sh
docker info
docker pull node:24-bookworm-slim
```

如果拉取仍被该镜像源拒绝，在飞牛 Docker 设置中检查镜像加速器。NAS 可以直连 Docker Hub 时可移除返回 401 的加速器。也可以换成自己有权限使用的加速器。保存后重新拉取，成功后再运行 `docker compose up -d --build`。 [Docker 镜像加速器说明](https://docs.docker.com/docker-hub/image-library/mirror/)
