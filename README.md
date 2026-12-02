# eratw-market

eratw 安卓客户端的 Mod / 口上市场注册表。**没有后端服务，也没有账号系统**——上架 = 往这个仓开一个 PR，维护者在 GitHub 网页上 review 后 merge 即上线。

```
packs/<kind>/<id>/<version>/{pack.json, files/**}
        │
        ├─ PR 审核 = 看 diff（包内容是明文，逐文件可在 GitHub 上直接读）
        └─ merge 后 CI ──▶ Release 资产 <id>-<version>.zip（不可变）
                       └─▶ index.json（GitHub Pages，客户端唯一读面）
```

客户端索引：`https://poboking.github.io/eratw-market/index.json`

## 两种上架方式

| 方式 | 谁来做 | 玩家门槛 |
| --- | --- | --- |
| **客户端一键发布** | 安卓客户端「市场 → 发布」填表 → 自动开 PR | 零账号、零登录 |
| 人工 PR | 自己 clone 本仓，放文件、`stamp`、开 PR | 需要 GitHub 账号 |

一键发布走 eratw 自己的 Worker（`eratw-android.asia/market/publish`）：Worker 只做**结构级**校验（zip 中央目录预扫 + `pack.json` 局部解出），把待审 zip 放进 **`eratw-updates` 桶的 `market/pending/` 前缀**（与更新产物共用同一个桶，**不新建桶**），再替发布者开一个 `publish/<id>-<version>` 分支的 PR。PR 里先只有 `pack.json`，CI 从同一个桶的同一前缀拉回 zip 解包补全 `files/**` 明文，并逐文件重算 sha256 对账——**审核时看到的一定是完整明文树，不是一堆二进制**。

## pack.json

| 字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `schema` | int | ✔ | 恒为 `1` |
| `kind` | string | ✔ | `kojo-pack` \| `dict-pack` \| `template-pack` \| `mod-pack`，须等于所在目录 |
| `id` | string | ✔ | `^[a-z0-9][a-z0-9._-]{0,63}$`，须等于所在目录；一个 id 只能属于一个 kind |
| `version` | string | ✔ | `^\d+\.\d+\.\d+$`，须等于所在目录；已发布版本内容不可变，改内容请 bump |
| `name` | string | ✔ | 显示名 |
| `author` | string | ✔ | 署名 |
| `license` | string | ✔ | 许可标注（原文照录） |
| `redistribute` | bool | ✔ | **唯一内容类硬闸**：必须 `true`。二次配布许可由作者自行声明，原作者不许可时不得代理分发 |
| `sourceUrl` | string | ✕ | 给了必须是 `https://` 绝对 URL |
| `summary` | string | ✕ | 简介 |
| `minAppVersion` | string | ✔ | `^\d+\.\d+\.\d+$` |
| `gameId` | string | ✕ | 由客户端解释，注册表不看内容 |
| `requires` | array | ✕ | 客户端扩展：硬依赖声明，元素形如 `pkg` 或 `pkg@[1.0,2.0]`。注册表只做形状闸 |
| `overrideFunctions` | array | ✕ | 客户端扩展：显式声明可覆盖的函数名；不写 = 客户端按「补丁函数名 ∩ 游戏函数名」推导 |
| `files` | array | ✔ | 元素 `{ path, bytes, sha256 }`；`path` posix 相对、以 `files/` 开头、无 `.`/`..`/绝对路径/盘符、深度 ≤ 12 |

体积闸：单包 zip ≤ 64 MiB、解压后 ≤ 128 MiB、条目 ≤ 5000、符号链接一律拒绝。**客户端一键上传另限 32 MiB**（Worker 免费档单次请求的内存线，比注册表松闸更紧）：超过就走人工 PR，那条路上限 95 MB。

## 人工上架

```bash
mkdir -p packs/kojo-pack/my.pack/1.0.0/files && cp 我的口上.ERB packs/kojo-pack/my.pack/1.0.0/files/
cat > packs/kojo-pack/my.pack/1.0.0/pack.json <<'JSON'
{ "schema": 1, "kind": "kojo-pack", "id": "my.pack", "version": "1.0.0",
  "name": "我的口上包", "author": "我", "license": "禁止无名转载",
  "redistribute": true, "minAppVersion": "0.2.480", "files": [] }
JSON
node scripts/market.mjs stamp packs kojo-pack/my.pack/1.0.0   # 重算 sha256 写回 pack.json
node scripts/market.mjs validate packs                          # 与 CI 同一套判据
```

## 维护者的一次性配置

0. **先建空的 `gh-pages` 分支**（CI 的发布步是「幂等推 gh-pages」，分支不在位会直接判红）：

   ```bash
   git checkout --orphan gh-pages && git rm -rf . >/dev/null
   printf '{"schema":1,"packs":[],"generatedAt":"1970-01-01T00:00:00.000Z"}\n' > index.json
   printf '{"schema":1,"engine":"github-pages-legacy:gh-pages","anchor":"1970-01-01T00:00:00.000Z","indexBytes":0,"indexSha256":"0000000000000000000000000000000000000000000000000000000000000000"}\n' > deploy.json
   git add index.json deploy.json && git commit -m "init: gh-pages 占位" && git push -u origin gh-pages
   git checkout master
   ```

1. 本仓 Settings → Pages：源必须是 **legacy 分支 `gh-pages`**（`build_type=workflow` 会让 CI 的 `POST /pages/builds` 永久被拒且不可回退）。
2. Secrets：`R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`（token 权限 **Object Read Only**，限定桶 `eratw-updates`）。
3. **不新建桶**：Worker 把待审 zip 写进已有的 `eratw-updates`（更新分发用的那个）的 `market/` 前缀下；更新面的下载路由已同步拒收该前缀。待审原件是**暂存**不是长期家——包 merge 后明文进本仓、不可变 zip 进 GitHub Releases，CI 的发布步会在读回验证通过后**自动删掉 `market/pending/` 里该包的全部原件**（只认 `<时间戳>.zip/.json` 后缀，删完复验为空；R2 secrets 未配置时只 WARN 不判红，配好后任意一次 master push 自动补清）。另有桶生命周期规则 `purge-market-pending-30d` 兜底：`market/pending/` 对象 30 天后 Cloudflare 侧自动删，CI 清理即使失效也不会永久累积。R2 免费额度 10 GB 是账户级，多建桶不加配额；市场这块因此恒为零增长，占额度的是更新分发。
4. Worker secrets：`GITHUB_MARKET_TOKEN`（fine-grained PAT，仅授本仓 Contents / Pull requests 读写）。

## 许可

`scripts/market.mjs` 与 `.github/workflows/publish.yml` fork 自 [kojo-market](https://github.com/Poboking/kojo-market)（其上游 [kojo-editor](https://github.com/Poboking/kojo-editor) 以 GPL-3.0 授权），本仓整体沿用 **GPL-3.0**，见 `LICENSE`。逐包内容的许可由各包 `pack.json` 的 `license` 字段声明，与仓库许可相互独立。


## 与 kojo-market 的差异

只有两处，其余判据逐条相同（便于两边对拍）：

1. `KINDS` 多一个 `mod-pack`（eratw modgen 的编译产物态包）。
2. `pack.json` 已知字段多一个 `requires`（客户端 C2 硬依赖声明），`stamp` 会原样保留。

空仓合法：`packs/**` 下没有任何包时 `validate` 也通过，新开的仓不必塞占位包。
