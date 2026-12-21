# 前端部署与本地测试

## 1. 一键启动完整项目

准备运行中的 Docker Desktop 或 Docker Engine 和 Compose v2.24+，将配套的两个 `dev` 仓库放在同一父目录。Windows 可以在 WSL 2 的 Ubuntu 中操作并开启 Docker Desktop 的 WSL Integration。首次构建需联网下载镜像和依赖，主机无需额外安装 Node.js。

```text
~/projects/
├── FinanceTech/
└── fintech-frontend/
```

在 **FinanceTech** 目录执行一条启动命令，Compose 会构建前端源码并启动 Nginx、Java API、流处理、模型推理、当日状态等服务。

```bash
cd ~/projects/FinanceTech
docker compose up -d --build
```

打开 [市场总览](http://localhost:3000/)。如需检查启动进度和可用模型，在同一目录执行以下命令。

```bash
docker compose ps -a
curl -fsS http://localhost:3000/healthz
curl -fsS http://localhost:3000/api/v1/health
curl -fsS http://localhost:3000/api/v1/stream/status
curl -fsS http://localhost:3000/api/v1/models
```

`/healthz` 只检查 Nginx 存活。确认 Java API 返回 `UP`、回放服务返回 `ready: true` 后，打开 [市场回放](http://localhost:3000/#/regimes)，选择在线模型及可回放日期区间，点击“启动回放”。应用会创建真实会话。已有会话处于排队、进行、暂停或收尾状态时，需等待该会话结束才能再启动。

### 首次启动能看到什么

- 正式查询使用 `dataset=main`。没有授权数据时部分卡片和表格隐藏，导航和输入控件仍可使用。后端初始化的 `demo` 数据单独存放，前端不会自动改用该数据集。授权导入步骤见后端仓库 `docs/team-setup.md`。
- `stream-init` 先导入 `FinanceTech/.runtime/streaming/import/` 中的可信模型包（`*.zip`）。若此时仍无模型包，它会从前端 `public/model-output/` 的只读快照提取标普 500 历史收盘价，重新训练可回放的 GMM。回放使用冻结的历史数据。手动选择“静态存档”只能查看已发布记录，不能启动新会话。
- 总览默认选中“比赛回放”，按资产展示已完成回放的最后一个实际交易日。选择“最新行情推断”才请求 A 股与国债行情，并标注指标和语料的截止日期。推断不可用时保留已有回放和原日期。商品和全球权益继续展示比赛回放。
- 商品和全球权益按相对动量由低到高依次展示“熊市、震荡、牛市”。只统一界面名称，API、导出文件及归档保留原值。状态归属概率与实际预测准确率分别衡量。
- 本机完整 Compose 使用共享的只读令牌文件或显式设置的 `MARKET_ACCESS_TOKEN`，由本机网关为实时行情、监控和财报 OCR 请求附加凭据。浏览器无需保存长期令牌。外部服务所需的授权、来源校验或配额仍需单独满足。

默认仅绑定本机回环地址。若仓库不在默认位置，可在 `FinanceTech/.env` 设置 `FRONTEND_ROOT` 为前端根目录。`FRONTEND_PORT` 和 `API_PORT` 分别覆盖宿主机的 `3000` 与 `8080`。变更前端端口时，将实际来源一并加入后端 `FRONTEND_ORIGINS`。本地 Compose 管理命令在第 5 节。

## 2. 单独开发前端与后端联调

需要热更新时，保持后端服务运行，另用 Node.js ≥22.12 和 npm 在 **前端仓库** 执行以下命令。

```bash
cd ~/projects/fintech-frontend
npm ci
npm run dev
```

打开 [Vite 开发服务](http://localhost:5173/)。端口被占用时以终端输出为准。Vite 开发与预览服务、完整 Compose 的 Nginx 使用以下同源入口。

| 浏览器路径 | Vite 默认目标 | Docker 网络内目标 | 用途 |
| --- | --- | --- | --- |
| `/market-api/` | `http://127.0.0.1:8080/api/` | `http://api:8080/api/` | 市场数据、新闻、指标、日历、监控 |
| `/market-ws/` | `ws://127.0.0.1:8080/ws/` | `ws://api:8080/ws/` | 实时行情 |
| `/api/` | `http://127.0.0.1:8080/api/` | `http://api:8080/api/` | 模型、特征与回放 |
| `/ws/` | `ws://127.0.0.1:8080/ws/` | `ws://api:8080/ws/` | 回放通知 |
| `/today-api/today` | `http://127.0.0.1:8085/today` | `http://regime-today:8085/today` | A 股当日状态 |
| `/today-api/today/bond` | `http://127.0.0.1:8085/today/bond` | `http://regime-today:8085/today/bond` | 债券当日状态 |

如果修改了后端 `API_PORT`，在前端本机 `.env.local` 配置 `FINTECH_BACKEND_URL` 为对应的 HTTP(S) 源地址，不带路径或凭据。该变量仅覆盖表中前四条 Java 路由。当日服务独立使用本机 `8085`。本机完整 Compose 还会转发 `/docs`、`/swagger-ui/`、`/v3/api-docs` 和 `/graphql` 到 Java 服务，可从 [API 文档](http://localhost:3000/docs) 核对接口。

Vite 无法直接读取 Compose 内部令牌卷。单独联调受保护的接口时，为 Vite 和 Java 配置同一个服务端 `MARKET_ACCESS_TOKEN`，或在前端 `.env.local` 配置 `MARKET_ACCESS_TOKEN_FILE`，指向含 `MARKET_ACCESS_TOKEN=...` 的本机私有环境文件。修改后重启 Vite。请勿提交令牌或把它写入浏览器可见的 `VITE_` 变量。

### 通过 SSH 连接阿里云 dev 后端

远端 Java API 默认监听服务器的 `127.0.0.1:8080`。用本机 `18082` 建 SSH 隧道，可保留 `8080` 上的本地后端。第一条命令在独立的 PowerShell 窗口执行，并在联调期间保持窗口开启。将 `SSH_USER@SERVER_IP` 替换成服务器的登录账号和公网地址，按需要添加 `-i` 指定本机密钥。

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18082:127.0.0.1:8080 SSH_USER@SERVER_IP
```

在前端仓库的另一个 PowerShell 窗口中检查隧道并启动 Vite。

```powershell
curl.exe -fsS http://127.0.0.1:18082/api/v1/health
$env:FINTECH_BACKEND_URL = 'http://127.0.0.1:18082'
npm run dev -- --host 127.0.0.1 --strictPort
```

打开 `http://127.0.0.1:5173`，并通过 `http://127.0.0.1:5173/api/v1/health` 检查 Vite 代理。这条隧道仅连接远端 Java API。当日状态请求仍会访问本机 `8085`。如需联调同一远端的当日服务，先确认该服务在远端回环地址可用，并在本机 `8085` 空闲时为 SSH 命令再添加 `-L 127.0.0.1:8085:127.0.0.1:8085`。

如果 5173 已被占用，可以关闭旧的 Vite 进程，或添加 --port 指定其他端口。使用其他端口测试 WebSocket 时，把前端的实际 Origin 加入后端 FRONTEND_ORIGINS。

.env.example 提供可选 VITE_API_BASE_URL、VITE_WS_URL；仅对读取这些变量的代码有效，不能覆盖所有页面中固定的 /market-api 路径。VITE_ 配置会进入浏览器产物，禁止存放密钥；修改后需重启开发服务或重新构建。

## 3. 本地测试

安装依赖后执行：

```bash
npm test
npm run typecheck
npm run build
npm run preview
```

前三条分别检查纯函数/模拟 API 等单元测试、TypeScript 类型和生产构建。预览访问 http://localhost:5173；先停止占用该端口的开发服务，或以终端输出为准。preview 带有同样的本地代理，适合检查生产构建与后端联调，但不是正式托管服务。

浏览器手工验收：

- 打开总览、历史行情、研究资料、经济日历、数据质量及真实回放入口；检查页面、筛选和分页，无横向溢出或控制台异常。
- 在开发者工具 Network 中确认 /market-api 请求返回 JSON，数据源为 main；查看新闻、指标和经济日历是否与后端一致。
- 验证回放启动、日期切换与 WebSocket；关闭对应后端后确认页面显示错误，恢复后可重新加载。
- 缩小到手机宽度，验证导航、弹窗、键盘操作；确认空响应不出现占位数据，错误请求保留重试。

可选的便携版浏览器冒烟测试：

```bash
npm run build:portable
python3 -m venv .venv-browser
.venv-browser/bin/pip install playwright
.venv-browser/bin/python -m playwright install chromium
CHROMIUM_PATH=$(.venv-browser/bin/python -c 'from playwright.sync_api import sync_playwright; p=sync_playwright().start(); print(p.chromium.executable_path); p.stop()') .venv-browser/bin/python tests/browser_smoke.py
```

Linux 若缺少浏览器系统依赖，可按 Playwright 的提示安装依赖。脚本通过本机 HTTP 提供 RegimeLab-preview.html，使用空接口响应与明确失败检查便携版交互、跨刷新显示偏好和响应式布局，不验证真实金融数据或真实后端。它会更新测试结果文件；运行后检查 git diff，避免误提交本机结果。便携构建不替代对 npm run build 产物的验证。

## 4. 静态部署

### 阿里云 dev 同机发布

前端的 [dev workflow](../.github/workflows/deploy-dev.yml) 在推送 `dev` 后测试、构建并通过 SSH 上传 `dist/`。每次上传到独立目录，检查首页文件后切换 `/var/www/financetech-dev/current`。Caddy 在 `financetech-dev_internal` 网络中向 `api:8080` 转发 Java API、WebSocket、OpenAPI 和 Actuator，向 `regime-today:8085` 转发去掉 `/today-api` 前缀后的请求。Java 的宿主机端口继续绑定回环地址。公开 Caddy 配置不会自动注入本机网关令牌，受保护的实时行情与监控仍需鉴权。部署后端时，将前端的 HTTPS 地址加入后端 .env 的 FRONTEND_ORIGINS，保留原有地址并用逗号分隔。

1. 前端与后端使用同名 Variables `ALIYUN_SSH_HOST`、`ALIYUN_SSH_USER` 和 Secrets `ALIYUN_SSH_KEY`、`ALIYUN_SSH_KNOWN_HOSTS`。现有仓库分属两个个人账号，在前端仓库的 **Settings → Secrets and variables → Actions** 填入同一组值。如果将来两个仓库归同一 GitHub 组织管理，可用组织级配置授权给这两个仓库。
2. 服务器沿用后端使用的 x86_64 Linux 和 Docker。部署账号需要能运行 Docker，首次创建站点目录需要 root 或允许通过 `sudo -n install` 创建该目录。保留云防火墙 TCP 80 和 443，用于 IP 证书验证和 HTTPS。
3. 首次发布时，服务器从 Docker Hub 按固定 digest 拉取 Caddy。工作流使用 `ALIYUN_SSH_HOST` 生成 [Caddy 配置](../deploy/Caddyfile.dev)。已有镜像直接复用，证书保存在独立 Docker 卷。
4. 发布成功后，通过 HTTPS 访问 `ALIYUN_SSH_HOST` 配置的地址。工作流验证首页与本次构建一致，并检查市场资产、健康状态及监控计划预览接口。计划预览返回 `401 UNAUTHORIZED` 或 `503 DISABLED` 时工作流也接受该转发结果，仍需在有权限的环境中单独验证规则创建和触发。检查 Java 服务时，在服务器上运行 `curl -fsS http://127.0.0.1:8080/api/v1/health`。另需确认后端已启动 `regime-today` 且提供对应模型，分别检查 `/today-api/today` 与 `/today-api/today/bond` 的响应。若公网证书尚未签发，可用 `docker logs --tail 50 financetech-dev-caddy` 查看进度。

旧发布保存在 `releases/`，可按需删除已确认无需回滚的版本。

### 单独托管静态文件

```bash
npm ci
npm run build
```

将 dist/ 的内容部署到静态托管平台，站点根目录应直接包含 index.html。Cloudflare Pages 可使用构建命令 npm run build、输出目录 dist、Node ≥22.12。页面使用 Hash 路由。

静态平台不会执行 Vite 代理。请在网关按第 2 节配置全部 HTTP 和 WebSocket 路由，包括 `/market-ws/` 和 `/today-api/`。HTTPS 页面对应使用 HTTPS/WSS。仅上传 `dist/` 或填写 `VITE_API_BASE_URL` 无法接通所有接口。

已有 dist 时可本地查看静态文件：

```bash
node scripts/serve.mjs
```

访问 http://localhost:4173；该服务只监听本机，不提供 API 代理。dist 缺失时先构建。单文件 RegimeLab-preview.html 也可直接打开，但浏览器可能限制 file:// 存储。

## 5. Docker 管理与独立前端

完整项目在 `FinanceTech` 目录管理。排查问题时先查看相关服务日志。

```bash
cd ~/projects/FinanceTech
docker compose logs --tail 100 frontend api stream-init stream-controller model-inference regime-today
```

需要停止完整环境时，在该目录执行 `docker compose down`。保留持久卷以免丢失本地数据和凭据。

如果已有独立运行的后端网络，且本机 `3000` 未被占用，可以单独启动前端容器。此方式只启动 Nginx 与网页，要求现有网络能解析 `api:8080` 和 `regime-today:8085`。默认网络名为 `financetech_internal`，可用 `REPLAY_NETWORK` 覆盖。独立前端没有挂载后端的令牌卷，使用受保护接口时需另行提供与后端一致的 `MARKET_ACCESS_TOKEN`。

```bash
cd ~/projects/fintech-frontend
docker compose up -d --build
docker compose ps
curl -fsS http://localhost:3000/healthz
curl -fsS http://localhost:3000/api/v1/health
```

前端仓库默认 `Dockerfile` 使用 `npm ci` 和 `npm run build` 从源码构建。`compose.source.yml` 可省略，旧入口 `deploy/replay.compose.yml` 复用同一配置。仅在明确选用 `Dockerfile.preview` 时才会直接复制仓库内的 `dist/`。停止独立前端时在前端目录执行 `docker compose down`。

## 6. 常见问题

| 现象 | 检查方式 |
| --- | --- |
| `npm ci` 失败 | 核对 Node.js 版本、npm 网络与锁文件，保留仓库锁文件 |
| 找不到构建目录或初始化模型失败 | 核对两个仓库的相对位置、`FRONTEND_ROOT`、`public/model-output/` 和 `stream-init` 日志 |
| `/healthz` 返回正常，接口却失败 | 分别检查 `/api/v1/health`、`/api/v1/stream/status` 和对应代理路径。独立部署时检查 Docker 网络 |
| 正式数据为空 | 确认授权数据已导入 `main`，检查实际查询条件和日期 |
| 无法启动回放 | 确认选择在线模型、区间有效、服务已就绪且没有进行中或暂停的回放 |
| 当日状态不可用 | 检查对应模型、上游行情或收益率曲线、`regime-today` 日志及两条当日代理路径 |
| 行情或监控返回 401、403 或 503 | 按当前部署方式检查服务端令牌、允许的前端来源和响应中的错误码 |
| 静态部署接口返回 HTML 或 404 | 确保网关优先匹配 API 路由，避免请求落到静态首页 |
| WebSocket 断开 | 检查 `/ws/`、`/market-ws/`、Upgrade 请求头、允许来源及 HTTPS/WSS 是否匹配 |

比赛源数据保持只读，不能复制进前端仓库或测试夹具。
