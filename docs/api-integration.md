# 前后端对接与联调

## 同源入口

完整项目在后端仓库启动，前端默认地址为 [http://localhost:3000/](http://localhost:3000/)。开发服务默认使用 [http://localhost:5173/](http://localhost:5173/)。[Vite 配置](../vite.config.ts) 将 Java 请求发往本机 `8080`，可用 `FINTECH_BACKEND_URL` 覆盖。当天状态服务默认使用本机 `8085`。容器和云端分别使用 [Nginx](../deploy/nginx.conf) 与 [Caddy](../deploy/Caddyfile.dev)。

| 浏览器路径 | 服务端路径 | 用途 |
| --- | --- | --- |
| `/market-api/v1/…` | `/api/v1/…` | 资产、行情、宏观、日历、资讯、财报、质量、溯源。本机网关还可为部分受保护接口提供服务端凭证 |
| `/api/v1/…` | 原路径 | 模型、会话、状态、特征、登录，以及个人授权的实时行情与监控 |
| `/graphql` | 原路径 | 按回放会话和日期查询工作台 |
| `/ws/v1/…` | 原路径 | 状态、行情、告警推送 |
| `/market-ws/v1/market` | `/ws/v1/market` | 本机网关模式的实时行情连接 |
| `/today-api/today`、`/today-api/today/bond` | `/today`、`/today/bond` | 总览中选择“最新行情推断”后请求 A 股、国债状态 |

完整服务的 [Swagger UI](http://localhost:3000/docs) 和 [运行中 OpenAPI](http://localhost:3000/v3/api-docs) 提供 HTTP 契约。仓库保留 [OpenAPI 快照](../public/openapi.json) 与 [GraphQL schema](workspace.graphql)。直接打开单文件预览时没有同源 API 代理。

## 登录与访问范围

从页面右上角选择“登录”。浏览器在本机安全上下文或 HTTPS 下向 `POST /api/v1/auth/login` 发送 `username` 和 `password`。成功响应包含 `access_token`、`expires_at` 和 `user`，用户字段为 `username`、`role`、`permissions`。可通过带认证头的 `GET /api/v1/auth/me` 核对当前账号。

| 身份 | 公开比赛数据和回放 | 实时行情与本人监控 | 管理本人规则、标记已读 |
| --- | --- | --- | --- |
| 未登录的公网访问者 | 可访问 | 需要授权 | 需要授权 |
| `VIEWER` | 可访问 | 无权限 | 无权限 |
| `ANALYST` | 可访问 | 可读取、订阅 | 无权限 |
| `OPERATOR` | 可访问 | 可读取、订阅 | 可操作 |

- `main` 为看板使用的公开比赛数据集。后端可通过 `AUTH_RESTRICTED_DATASETS` 限制其他支持的数据集，要求 `datasets:restricted` 权限。实际授权以服务端校验为准。
- 个人 JWT 仅保存在内存。对受保护的行情和监控请求及工作台查询，前端使用 `Authorization: Bearer <JWT>`。刷新或退出后清除本页登录状态，切换用户时销毁旧订阅和私有页面数据。API 访问工具不会自动附带个人 JWT。
- 本机 Compose 的 `/market-api/` 代理可以为未登录的本机联调请求提供独立网关身份。该身份下的规则、事件与个人身份分开。本机代理仅用于本机访问，公网 Caddy 不注入共享凭证。个人授权验收应使用 `/api/v1/` 直连路径。
- 完整 Compose 默认从后端私有目录 `.runtime/auth` 挂载用户目录与签名密钥。未配置时登录返回 `503 DISABLED`。用户配置、密码、JWT、票据与长期令牌均不应写进前端构建产物、Git 或排错截图。

| 响应 | 处理 |
| --- | --- |
| `401` | 检查登录状态和有效期。个人令牌失效时重新登录 |
| `403` | 核对当前角色和数据范围。涉及写操作或票据时还需核对后端 `FRONTEND_ORIGINS` 中的协议、主机和端口 |
| `429` | 等待限流窗口或票据额度恢复。查看响应中的 `Retry-After`（若有） |
| `503` | 区分未启用的私有服务和依赖不可用。查看配置与健康状态后重试 |

## 回放与状态热力图

1. `GET /api/v1/models`、`GET /api/v1/stream/status` 和 `GET /api/v1/stream/sessions` 提供模型、服务就绪状态与会话列表。
2. 在“历史回放”选择在线模型。启动时向 `POST /api/v1/stream/sessions` 提交 `model_id`、`rate` 和可选日期范围 `from`、`to`。默认速率为 5 条/秒，可选 1、5、20、100、500、1000、5000、20000、200000。发送上限不代表实际吞吐能力。
3. `GET /api/v1/regimes` 和 `GET /api/v1/features` 以 `session_id`、`cursor` 分页。活跃会话连接 `/ws/v1/regimes?session_id=…`。已结束的会话只读取历史。
4. `snapshot` 给出当前快照，`session_update` 更新进度，`heartbeat` 用于保活。前端按 `event_id` 去重 `regime_update`，校验 `item` 所属会话、模型和日期，并合并同一事件的 `features.features`。断线、特征缺失或结果计数存在缺口时，按已核对的游标向 REST 补查。
5. 在 [状态热力图](http://localhost:3000/#/regimes?tab=states) 选择已完成回放的一格。点击“查看回放”可跳转到对应模型、会话和交易日。自然日模式中只将无观测的周末标为周末休市。工作日没有记录时不推断节假日，超出会话区间显示未覆盖。

热力图向 `POST /graphql` 发送 JSON，请求体的 `query` 使用以下查询，`variables.sessionId` 为选中会话，`variables.date` 为 `YYYY-MM-DD` 格式的交易日。

```graphql
query Workspace($sessionId: ID!, $date: String!) {
  workspace(sessionId: $sessionId, date: $date) {
    sessionId date
    regime { eventId assetId modelId stateId stateName close probabilities featureVersion processedAt }
    features { name value }
    market { assetId metric value recordId sourceId sourceLocator }
    unreadAlertCount
  }
}
```

`market` 仅在同一资产、日期和观测值匹配后返回来源记录。工作台未读数是当前账号的未读总量，缺少监控读取权限时为 `null`。独立字段失败时检查 GraphQL 的 `errors[].path`，页面保留可核对的字段并提供重试。经济事件另从 `/market-api/v1/economic-calendar?dataset=main&date=…` 获取，仅体现日期相同。

## 行情与告警 WebSocket

两种连接分别使用与当前来源、用户及通道绑定的一次性票据。票据有效期最多 30 秒，浏览器在同源连接中传递 `ticket`，断开后申请新票据。公网使用 HTTPS 与 WSS。

### 实时行情

调用 `POST /api/v1/market/realtime/ws-ticket` 后连接 `/ws/v1/market?ticket=…`。收到 `hello` 后发送 `set_subscriptions`，携带 `request_id` 和完整的 `instrument_ids`。读取 `subscription_ack`、`snapshot` 和 `quote_update`。如果连接编号改变或消息序号中断，前端重新连接并提交当前自选集合。分时曲线另用 `GET /api/v1/market/realtime/intraday`。

### 监控告警

1. `GET /api/v1/monitoring/events` 返回 `items`、`unread`、`latest_id` 和 `next_cursor`。首次打开页面仅展示既有消息，避免再次发出历史浏览器通知。
2. `POST /api/v1/monitoring/ws-ticket?after=…` 申请票据。使用上次已处理的事件 ID，无记录时使用 `0`。连接 `/ws/v1/monitoring?ticket=…` 后，接收 `hello`、`events` 和 `heartbeat`。新增事件在 `events.items` 中按 ID 升序送达。
3. 断线后客户端退避重连，通过 `GET /api/v1/monitoring/events/new?after=…` 分批追赶缺口。重取票据后服务端继续补推后续记录。事件 ID 按十进制字符串接收，以 `BigInt` 比较并去重。不同用户共享编号空间，编号可以不连续。
4. 触发记录来自服务端。开启浏览器通知还需规则允许、浏览器授权并支持相应能力。浏览器通知失败时仍可从监控中心查看站内消息。

## 数据处理约定

- 成功空响应不补入金融记录。缺失观测值、概率和特征保留缺失，切换资产或会话会中止过期请求。
- 比赛回放与最新行情推断按实际日期分别展示。商品和全球权益的 GMM 将各簇按训练期 20 日动量的相对高低排序，界面用熊市、震荡、牛市表示短期动量相对较低、中等和较高的簇。状态旁的百分比为当期簇归属概率，不能用来推算未来涨跌。API、快照导出和静态归档保留模型原始名称。
- 工具 → API 访问由使用者明确发起请求，发送非 GET 方法前显示确认。旧测试夹具位于 `tests/fixtures/`，不参与生产页面取数。

### 涨幅异常观察

新版沪深 300 和国债的回放记录与当日接口可附带 `warning`。按训练期分位数校准，`score` 为阈值倍数，`active` 表示当日达到阈值，`event` 表示本次首次触发。冷却期以交易观测为单位，连续超阈不重复提醒。价格的 `change` 是涨幅小数，收益率的 `change` 为下降基点。历史回放只展示这些观察，不发送个人实盘通知。旧记录没有该字段时页面不作推断。

### 回撤临界观察

沪深 300 的回放状态、WebSocket 增量与当日推断可独立附带 `risk_watch`。前端识别 `version=pre-breach-v1`、`metric=close`、`window=20` 和 `cooldown=30`。旧会话未返回该字段时不补算。回撤与涨幅观察可以同时存在，均不产生个人实盘通知。

- `drawdown` 为当前价格较近 20 个交易日最高收盘价的回撤，`threshold` 为依据前期波动率确定的当日警戒线，`limit` 为 5% 风险线。三者均使用比例小数，页面按百分比显示，快照保留原始数值。
- `active` 表示回撤扩大并达到警戒线、尚未达到风险线。仅 `event=true` 进入首次触发记录，连续恶化或冷却期内的信号不重复计入。`breached=true` 表示已达风险线，当天不会提前提示。
- 总览只展示对应交易日的观察情况。历史回放可点击首次触发日，核对当日回撤、两条阈值及行情。观察信号无法保证回撤将继续扩大。

## 市场回放研究证据与系统监控

「市场回放 → 研究证据」可由热力图、回放日期或风险观察进入。页面按会话及模型显示输入列、版本和可核验来源。选择单项特征会按交易窗口展开记录。回放与证据使用同一网关。

| GET 路径 | 用途 |
| --- | --- |
| /api/v1/features/catalog?session_id=… | 输入依赖、列位置、非空数量与覆盖区间 |
| /api/v1/features/trace?session_id=…&date=… | 可用 event_id 替代 date，另可加 feature 展开一个输入的计算窗口 |
| /api/v1/models/{id}/evidence | 指定模型原测试段的分组敏感度与风险观察回测。版本不一致时拒绝展示 |
| /api/v1/stream/sessions/{id}/cep?window=10 | 返回按事件时间匹配的波动、动量和转熊确认。窗口单位为交易观测日 |
| /api/v1/stream/operations | 当前缓存策略、版本历史、服务发现与最近回放。搭配 stream/status 检查七个组件 |

质量页将后端实际发出的修复建议翻译为中文，保存原文供比对。旧 GMM 辅助输入中缺少冻结记录号的项目只能展示对齐值，历史修订版本无法确认。原始语料未保存逐篇关联的输入保持缺失。
