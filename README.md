# GPUFree Grabber · 算力自由抢卡助手

针对 [算力自由（gpufree.cn）](https://www.gpufree.cn) 平台在 GPU 资源不足时
**自动轮询开机、抢卡成功立即提醒** 的开源工具集。提供两种使用方式，均基于平台
真实接口，不是简单模拟点击。

> 本项目为非官方、个人学习用途工具，与算力自由官方无关。请遵守平台用户协议，
> 合理设置轮询频率，勿用于任何破坏性用途。

## 目录

- [一、项目结构与方案选择](#一项目结构与方案选择)
- [二、油猴脚本教程（浏览器内抢卡，最常用）](#二油猴脚本教程浏览器内抢卡最常用)
- [三、CLI 命令行教程（功能最全）](#三cli-命令行教程功能最全)
- [四、克隆与迁移教程](#四克隆与迁移教程)
- [五、接口原理](#五接口原理)
- [六、故障排查（常见问题）](#六故障排查常见问题)
- [七、免责声明与许可证](#七免责声明与许可证)

---

## 一、项目结构与方案选择

```text
gpufree-grabber/
├── README.md
├── .gitignore
├── userscript/
│   └── gpufree-抢卡助手.user.js      # 方案一：油猴脚本（5 秒级，可视化面板）
└── cli/                              # 方案二：Python 命令行（功能全，含 token 自动刷新）
    ├── gpufree/                      #   核心源码（已加入 Windows 跨平台文件锁兼容）
    ├── tests/                        #   单元测试
    ├── pyproject.toml
    └── README.md
```

| 维度 | 油猴脚本（推荐先试） | CLI 命令行 |
| --- | --- | --- |
| 运行环境 | 浏览器 + Tampermonkey | Python 3.10+ |
| 界面 | 可视化面板，可拖动/折叠 | 命令行，支持 JSON 输出 |
| 默认轮询间隔 | 5 秒（可配，最小 2 秒） | 约 30 秒（状态机重试） |
| 成功提醒 | 响铃 + 弹窗 + 浏览器通知 + 标题闪烁 | 命令返回 + 退出码 |
| 额外能力 | 多实例、自动续跑 | 库存/克隆/SSH/执行命令/token 自动刷新 |
| 适合人群 | 想省事、抢得快 | 想脚本化、长期挂机 |

> 只想在浏览器里把那台关机的 4090 抢开机？直接看 **第二部分**。

---

## 二、油猴脚本教程（浏览器内抢卡，最常用）

### 步骤 1：安装 Tampermonkey 扩展

在浏览器扩展商店搜索并安装 **Tampermonkey（篡改猴）**：
- Chrome / Edge：访问 <https://www.tampermonkey.net/> 点对应浏览器跳转商店安装
- 安装后浏览器右上角会出现 Tampermonkey 图标，建议把它固定到工具栏

### 步骤 2：安装抢卡脚本

脚本文件位于 `userscript/gpufree-抢卡助手.user.js`，任选一种方式安装：

**方式 A（最简单，推荐）：直接在浏览器打开脚本文件**

把下面的地址复制到浏览器地址栏回车（即本地文件路径），Tampermonkey 会自动
识别并弹出安装确认页，点击 **「安装」** 即可：

```text
file:///D:/Microsoft_Github/gpufree-grabber/userscript/gpufree-抢卡助手.user.js
```

也可以直接把 `gpufree-抢卡助手.user.js` 文件用鼠标拖进浏览器窗口。

**方式 B：从 Tampermonkey 管理面板导入**

1. 点 Tampermonkey 图标 → 「管理面板」
2. 顶部切到 **「实用工具」** 标签
3. 在「从文件导入」处选择 `gpufree-抢卡助手.user.js`，确认导入

**方式 C：手动新建并粘贴**

1. 管理面板 → 点 **「+」** 添加新脚本
2. 用记事本打开 `gpufree-抢卡助手.user.js`，全选复制，覆盖编辑器里的默认内容
3. 按 `Ctrl + S` 保存，看到脚本列表里出现「算力自由(GPUFree)抢卡助手」即成功

### 步骤 3：打开控制台并认识面板

1. 登录算力自由，打开实例控制台：<https://www.gpufree.cn/console/instances>
2. 页面 **右上角** 会出现一个深色面板「算力自由 · 抢卡助手」，包含：
   - **实例列表**：自动列出你名下所有实例，关机的显示黄色「已关机」标签
   - **轮询间隔**：默认 5 秒，可改，最小 2 秒
   - **自动续跑**：勾选后页面意外刷新会自动继续抢卡
   - **开始抢卡 / 停止抢卡** 按钮
   - **统计区**：尝试次数、已运行时长、最后结果
   - **日志区**：每一轮的实时记录

> 首次进入时，脚本会**自动勾选所有处于关机状态的实例**，无需手动选。

### 步骤 4：开始抢卡

1. 确认要抢的实例前面的复选框已勾选（可多选，脚本会依次尝试）
2. 轮询间隔保持默认 5 秒即可；想更快可填 2，但**不建议低于 2 秒**
3. 建议勾上 **「自动续跑」**，防止刷新页面后任务中断
4. 点击 **「开始抢卡」**
5. 日志区会滚动显示：
   - `资源不足（第 N 次尝试）` → 正常，脚本会继续等下一轮
   - 每轮间隔带 ±25% 随机抖动，避免请求过于规律
6. 这期间**保持该页面登录、不要关闭浏览器、让电脑不要休眠**，可以最小化

### 抢卡成功后会发生什么

一旦检测到有资源并成功下发开机指令，会同时触发：

- **持续响铃**（提示音，每 0.6 秒一声）
- **浏览器弹窗**：「抢卡成功！实例已开始开机」
- **系统通知**（Tampermonkey 通知 / 浏览器 Notification）
- **网页标题闪烁**：「🎉 抢卡成功！」，即使你在别的标签页也能看到
- 面板边框变绿，日志出现 `🎉 xxx 抢卡成功`

点击弹窗的 **「确定」** 会停止提示音并自动刷新控制台页面，你就能看到实例
正在启动 / 已运行。

### 面板的其他操作

- **拖动**：按住面板顶部标题栏可拖到任意位置
- **折叠**：点标题栏的「—」只保留标题栏
- **隐藏**：点「×」关闭面板（刷新页面会重新出现）
- **刷新列表**：实例有变化时点「刷新列表」重新拉取
- **多实例**：同时勾选多个关机实例，任一抢成功即停止本轮任务
- **手动停止**：随时点「停止抢卡」结束

---

## 三、CLI 命令行教程（功能最全）

CLI 适合想长期挂机、写进自动化脚本、或需要克隆/SSH 等高级功能的用户。
以下命令以 **Windows PowerShell** 为准。

### 步骤 1：准备环境并安装

需要 Python 3.10 或更高版本（已在 3.12 上验证）。打开 PowerShell，执行：

```powershell
cd D:\Microsoft_Github\gpufree-grabber\cli

# 建议创建虚拟环境
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 以可编辑模式安装
python -m pip install --editable .
```

> 如果提示“无法加载脚本，因为在此系统上禁止运行脚本”（执行策略限制），
> 可以跳过激活，直接用虚拟环境里的解释器：
> `.\.venv\Scripts\python.exe -m pip install --editable .`
> 之后所有命令把 `python` 换成 `.\.venv\Scripts\python.exe` 即可。

验证安装：

```powershell
python -m gpufree version
python -m gpufree capabilities     # 查看支持的全部能力
```

### 步骤 2：把浏览器登录态导入 CLI

CLI 不存账号密码，而是复用你在浏览器里的登录 Cookie。

**① 生成“复制 Cookie”小书签代码：**

```powershell
python -m gpufree auth snippet
```

会输出一行：

```text
javascript:(async()=>{await navigator.clipboard.writeText(document.cookie)})()
```

**② 在浏览器里复制 Cookie：**

1. 先在浏览器登录并打开 <https://www.gpufree.cn/console/instances>
2. 把上面那行 `javascript:...` 代码保存成一个书签（收藏任意网页 → 编辑书签 →
   把网址替换成这行代码），然后在平台页面点这个书签
3. 当前整段 Cookie 就被复制到了剪贴板
   （也可以直接在平台页面按 F12 打开控制台，粘贴这行代码回车）

**③ 导入到 CLI（Windows 推荐用剪贴板管道，一步到位）：**

```powershell
Get-Clipboard | python -m gpufree auth import --stdin
```

> 也可以运行 `python -m gpufree auth import --stdin` 后手动右键粘贴，
> 再按 `Enter`、`Ctrl+Z`、`Enter` 结束输入。用 `Get-Clipboard` 管道最省事。

**④ 检查登录状态：**

```powershell
python -m gpufree auth status
```

看到 `"classification": "valid"` 即导入成功。凭据保存在
`C:\Users\<你的用户名>\.config\gpufree\token-state.json`，权限受限，不会进仓库。

### 步骤 3：查看实例与库存

```powershell
# 查看名下所有实例
python -m gpufree instance list

# 查看各数据中心实时库存（哪些卡还有空位）
python -m gpufree catalog stock

# 查看可购买的产品规格与镜像
python -m gpufree catalog products
python -m gpufree catalog images
```

### 步骤 4：自动抢卡（ensure running）

核心命令，资源不足时会按状态机持续重试，直到开机或超过截止时间：

```powershell
# 持续抢 GPU，最多等 2 小时
python -m gpufree instance ensure running --mode gpu --deadline 2h

# 抢到后还自动验证 SSH 与 GPU 可用
python -m gpufree instance ensure running --mode gpu --deadline 45m --verify ssh,gpu

# 先只看计划、不真正执行
python -m gpufree instance ensure running --mode gpu --plan-only
```

常用参数：

| 参数 | 作用 |
| --- | --- |
| `--mode gpu/nogpu` | 按 GPU 模式还是无 GPU 模式启动 |
| `--deadline` | 最长等待时间，如 `30m`、`2h`，默认 `45m` |
| `--verify ssh,gpu` | 开机后额外验证 SSH/GPU 是否就绪 |
| `--ttl` | 限制本次运行时长，到点自动停 |
| `--max-hourly-cost` | 每小时成本上限，超出不执行 |
| `--allow-restart` | 必要时允许重启实例 |
| `--plan-only` | 只输出执行计划，不实际操作 |

指定具体实例（多实例时）：

```powershell
python -m gpufree instance use <实例名或UUID>     # 先设定默认实例
python -m gpufree instance ensure running --mode gpu
# 或直接带选择器
python -m gpufree instance ensure running <实例名或UUID> --mode gpu
```

### 步骤 5：关机与其他操作

```powershell
# 关机（确保进入 stopped 状态）
python -m gpufree instance ensure stopped

# 在实例里远程执行命令（依赖系统 OpenSSH）
python -m gpufree instance exec <实例> -- nvidia-smi

# SSH 登录 / 建立端口转发隧道
python -m gpufree instance ssh <实例>
python -m gpufree instance tunnel <实例> -L 8888:localhost:8888
```

### 退出码含义（写脚本时可用来判断结果）

`0` 成功 · `2` 用法错误 · `10` 未认证 · `11` 无库存/超时 · `12` 余额不足 ·
`13` 状态冲突 · `14` 网络错误 · `15` 验证失败 · `16` 操作被锁 · `17` 接口契约变更

---

## 四、克隆与迁移教程

算力自由的“克隆”是指：**以一台已关机实例为模板，复制出一台新实例**，
可以选择是否把原实例的数据盘一起复制过去。这常用于备份、扩容、换数据中心或
在原实例抢不到卡时另开副本。

### 重要前提

1. **源实例必须先关机**（克隆接口只接受关机状态的实例）
2. 账号有足够的**克隆配额**（命令会自动检查 `clone_count_left`，为 0 会报错）
3. 写操作在非交互/脚本环境下需要加 `--yes`，建议先用 `--dry-run` 预演

### 场景 A：同规格克隆（最常用）

先确保源实例已关机：

```powershell
python -m gpufree instance ensure stopped <源实例>
```

先预演，确认无误：

```powershell
python -m gpufree instance clone <源实例> --name "我的副本" --dry-run
```

正式克隆（不带数据，仅复制配置）：

```powershell
python -m gpufree instance clone <源实例> --name "我的副本" --yes
```

**连数据盘内容一起克隆（完整迁移数据）：**

```powershell
python -m gpufree instance clone <源实例> --name "带数据的副本" --with-data --yes
```

| 参数 | 作用 |
| --- | --- |
| `--name` | 新实例的名称，不填默认为“原名 副本” |
| `--with-data` | 连同源实例数据盘一起复制（迁移数据用） |
| `--dry-run` | 只预演，不真正创建 |
| `--yes` | 确认执行（非交互环境必需） |
| `--idempotency-key` | 幂等键，防止重复提交 |

### 场景 B：跨数据中心 / 跨规格迁移

命令行的 `clone` 默认在**同一数据中心、同一规格**复制。若要换到别的数据中心
或别的 GPU 规格（例如原数据中心一直没卡，想迁到有库存的区域），需要调用
Python 库，先查库存再指定目标。

**① 先查可用目标：**

```powershell
python -m gpufree catalog stock --json
python -m gpufree catalog products --json
```

从结果里记下目标数据中心 ID（`data_center_id`）和目标规格编码
（`product_sku_code`）。

**② 用 Python 库执行跨目标克隆：**

```powershell
python -m gpufree ensure stopped <源实例>
```

然后运行一段 Python（可存为 `migrate.py`）：

```python
from gpufree import GPUFeeClient

client = GPUFeeClient()

client.clone_instance_by_selector(
    "<源实例名或UUID>",
    nickname="迁移后的新实例",
    clone_data=True,            # True = 连数据一起迁移
    data_center_id=9,           # 目标数据中心 ID（按库存查询结果填写）
    product_sku_code="目标规格编码",
    expand_data_disk_gb=0,      # 需要的话给新实例额外扩盘（GB）
)
```

### 场景 C：确认新实例无误后释放旧实例

迁移并验证新实例正常后，再释放旧实例。**释放不可逆**，需要用 UUID 确认：

```powershell
# 先预演
python -m gpufree instance release <旧实例> --confirm <旧实例UUID> --dry-run

# 确认后正式释放
python -m gpufree instance release <旧实例> --confirm <旧实例UUID> --yes
```

### 完整迁移流程速览

```text
1. 确保源实例关机：instance ensure stopped <源>
2. 查库存选目标：catalog stock / catalog products
3. 克隆（带数据）：instance clone --with-data，或用 Python 库跨数据中心
4. 把新实例开机并验证：instance ensure running <新实例> --verify ssh,gpu
5. 登录新实例核对数据与环境
6. 确认无误后释放旧实例：instance release --confirm <UUID>
```

### 附：如何获取（克隆）本开源仓库

```powershell
cd D:\Microsoft_Github
git clone https://github.com/ZiXiongXiao/gpufree-grabber.git
```

---

## 五、接口原理

基于平台前端逆向，网页开机实际是“先检查、再启动”两步：

- **认证**：请求头 `Authorization: Bearer <access_token>`，写操作带
  `Content-Type: application/json`；token 存于登录 Cookie
- **实例列表**：`GET /api/v1/jupyter/list_instance_pages`
- **资源检查**：`GET /api/v1/jupyter/ide_res?start_mode=gpu&web_ide_instance_id=<id>`
  - 有资源 `code=200`，资源不足 `code=2000`
- **老数据中心开机**：`PUT /api/v1/inferring-api/webide/`，
  请求体 `{instance_id, instance_uuid, start_mode:"gpu", action:"start"}`
- **新数据中心开机**：`PATCH /api/v1/instances/<uuid>/status`，
  请求体 `{status:"POWER-ON", mode:"GPU"}`

注意：HTTP 状态恒为 200，**必须以业务字段 `code === 200` 判定成功**。
脚本先 `ide_res` 确认有资源，再调用启动接口，避免“只检测不启动”。

### Windows 兼容说明

上游 CLI 只用 POSIX 的 `fcntl` 文件锁，Windows 无法导入。本项目新增
`gpufree/_platform_lock.py`：POSIX 走 `fcntl`，Windows 走 `msvcrt`，
对上层暴露统一的 `lock_ex / try_lock_ex / unlock`，业务逻辑未改动。

---

## 六、故障排查（常见问题）

| 现象 | 原因与处理 |
| --- | --- |
| 右上角没有出现面板 | 确认 Tampermonkey 已启用且脚本已安装；刷新页面；检查脚本的“匹配网址”是否包含当前控制台地址 |
| 点开始提示“请先勾选实例” | 没有选中任何实例，在列表里勾选目标；或点「刷新列表」后等待加载 |
| 提示“未检测到登录信息” | 登录已失效，先在浏览器重新登录 gpufree 再开始 |
| 日志一直“资源不足” | 平台确实没空位，属正常，保持运行即可；可适当缩短间隔但不要低于 2 秒 |
| 出现“登录态已失效（401）” | 脚本会自动刷新页面，重新登录后若勾了自动续跑会继续抢卡 |
| 成功但没听到声音/没通知 | 检查浏览器是否允许该网站通知、标签页是否被静音；首次使用会请求通知权限，点允许 |
| CLI 报 `auth_required` / `Token refresh failed` | 本地 token 已失效（常见于浏览器端重新登录），重新执行 `Get-Clipboard | python -m gpufree auth import --stdin` |
| `instance clone` 报源实例需关机 | 先 `instance ensure stopped <源实例>` 再克隆 |
| 克隆报“克隆配额不足” | 账号 `clone_count_left` 为 0，需到平台获取配额后再试 |
| 写操作提示需要 `--yes` | 非交互环境下写操作必须显式加 `--yes`，或先 `--dry-run` 查看计划 |
| PowerShell 禁止运行 Activate.ps1 | 执行策略限制，改用 `.\.venv\Scripts\python.exe -m gpufree ...`，无需激活 |
| 命令返回退出码 11 | 无库存或已超过 deadline，延长 `--deadline` 后重试 |



---

看明白了。这是 **AutoDL 抢卡助手里的"抢开机 + 自动克隆迁移"一体化功能**，我先把它的逻辑拆开，再对比我们给 gpufree 做的现状。

## AutoDL 这个功能到底做了什么

它在「抢开机」里提供了一个开机方式——**优先原实例开机，必要时克隆（含数据盘）**：

- 先正常监控、抢原实例开机，能开就直接开
- 只有当原实例**卡数不足或明确开机失败**时，才自动走"克隆备用路径"
- 克隆时**可以换卡型、卡数**，能筛内存和驱动，但**地区固定**（必须同地区）、系统盘固定，数据盘一起带走
- 两条路径任意一条成功，任务就结束

本质是"抢开机"和"克隆迁移"被**自动串成了一个任务**，不用你手动盯着再点克隆。

## 我们 gpufree 项目目前的情况

| 能力 | 油猴脚本 | CLI |
| --- | --- | --- |
| 自动抢原实例开机 | ✅ 有 | ✅ `ensure running` |
| 克隆 / 换卡型卡数 / 含数据盘 | ❌ 没有 | ✅ `instance clone`（接口支持换规格、卡数、带数据） |
| **开机失败后自动转克隆**（一体化） | ❌ 没有 | ❌ 两个命令要手动分两步串 |

**结论：目前没有完全等价的"一键自动抢+失败自动迁移"开关。** 但不是做不了——gpufree 平台的克隆接口（`PATCH /api/v1/inferring-api/webide/`）本身就支持换卡型（`product_sku_code`）、换卡数（`req_amount`）、带数据盘（`clone_data`）、同地区克隆，**需要的零件全都齐，只差把"抢开机失败 → 自动克隆"这段逻辑串起来**。

## 可以怎么加

最贴合你浏览器用法的做法，是在油猴脚本里对标 AutoDL 加一个「开机方式」：

- **仅抢原实例**（现有模式）
- **优先原实例，连续 N 次资源不足/开机失败时自动克隆**：同地区、按你选的备用卡型和卡数、含数据盘，克隆出新实例后继续自动抢开机，成功即提醒

要不要我直接在油猴脚本里把这个"自动克隆迁移"模式加上？如果要，我建议先确认两点：① 备用卡型是让你手动从同地区可售规格里多选，还是"任意有货的卡都行"；② 连续失败几次后触发克隆（比如 5 次）。你定个方向我就动手，改完照样提交推送到这个公开仓库。


---

## 七、免责声明与许可证

- 本工具仅用于技术学习与提升个人使用效率，**不保证抢卡成功率**
- 请保持合理请求频率，因滥用导致的账号风险由使用者自行承担
- 平台接口若变更，本项目可能需要相应更新
- 本项目不会、也不应收集你的账号密码或 token；请勿把 `token-state.json`、
  Cookie 等敏感文件分享或提交到公开仓库

License：**MIT**
