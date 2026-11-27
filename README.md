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

将项目源码完整复制到 NAS 的项目目录。在该目录执行：

```sh
docker compose up -d --build
```

局域网打开 `http://<NAS IP>:5179/`。如需变更端口或数据路径，在 Compose 项目目录的 `.env` 中设置 `LEDGER_PORT` 或 `LEDGER_DATA_DIR`。目录中保存数据库和商品图片。迁移本机数据时先停止 Windows 上的应用，再把整个 `data` 目录复制到 NAS 挂载目录，随后启动 Compose。

备份时先执行 `docker compose stop`，复制整个数据目录到备份位置，再执行 `docker compose start`。恢复时先停止服务，将现有数据目录移到一旁留存，把备份目录复制到原挂载位置，然后启动并核对商品、订单和图片。更新应用时在备份后执行 `docker compose up -d --build`。

本地运行默认只监听回环地址。Compose 映射的端口供可信局域网使用。