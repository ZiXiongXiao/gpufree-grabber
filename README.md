# GPUFree Grabber · 算力自由抢卡助手

针对 [算力自由（gpufree.cn）](https://www.gpufree.cn) 平台在 GPU 资源不足时
**自动轮询开机、抢卡成功立即提醒** 的开源工具集。提供两种使用方式，均基于平台
真实接口，非简单模拟点击。

> 本项目为非官方、个人学习用途工具，与算力自由官方无关。请遵守平台用户协议，
> 合理设置轮询频率，勿用于任何破坏性用途。

## 目录结构

```text
gpufree-grabber/
├── README.md
├── userscript/
│   └── gpufree-抢卡助手.user.js      # 方案一：Tampermonkey 油猴脚本（推荐，5 秒级，可视化）
└── cli/                              # 方案二：Python 命令行（功能全，含 token 自动刷新）
    ├── gpufree/                      #   核心源码（已加入 Windows 跨平台文件锁兼容）
    ├── tests/                        #   单元测试
    ├── pyproject.toml
    └── README.md                     #   CLI 详细说明
```

## 方案对比

| 维度 | userscript 油猴脚本 | cli 命令行 |
| --- | --- | --- |
| 运行环境 | 浏览器 + Tampermonkey | Python 3.10+ |
| 界面 | 可视化面板，可拖动/折叠 | 命令行，支持 JSON 输出 |
| 默认轮询间隔 | 5 秒（可配，最小 2 秒） | 约 30 秒（状态机重试） |
| 成功提醒 | 响铃 + 弹窗 + 浏览器通知 | 命令返回 + 退出码 |
| 额外能力 | 多实例、自动续跑 | 库存/克隆/SSH/执行命令/token 自动刷新 |
| 适合人群 | 想省事、抢得快 | 想脚本化、长期挂机 |

## 快速开始

### 方案一：油猴脚本（推荐新手）

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/)
2. 打开 Tampermonkey 管理面板 → 新建脚本，将
   `userscript/gpufree-抢卡助手.user.js` 的内容粘贴覆盖，保存
3. 登录 `https://www.gpufree.cn/console/instances`，页面右上角出现助手面板
4. 勾选目标实例 → 设置间隔 → 点击「开始抢卡」，成功后会响铃弹窗

### 方案二：Python CLI

```bash
cd cli
python -m pip install --editable .

# 1) 导入浏览器登录态（在 gpufree.cn 控制台运行 auth snippet 复制 cookie）
python -m gpufree auth snippet
python -m gpufree auth import --stdin

# 2) 自动抢卡并确保运行，资源不足会持续重试
python -m gpufree instance ensure running --mode gpu --deadline 2h
```

## 接口原理（基于平台前端逆向）

- 认证：`Authorization: Bearer <access_token>`，token 存于登录 Cookie，
  `Content-Type: application/json`
- 实例列表：`GET /api/v1/jupyter/list_instance_pages`
- 资源检查：`GET /api/v1/jupyter/ide_res?start_mode=gpu&web_ide_instance_id=<id>`
  - 成功 `code=200`，资源不足 `code=2000`
- 开机启动：`PUT /api/v1/inferring-api/webide/`，
  请求体 `{instance_id, instance_uuid, start_mode, action:"start"}`
- 完整流程：先 `ide_res` 确认有资源，再调用启动接口，避免“只检测不启动”。

### Windows 兼容说明

上游 CLI 仅使用 POSIX 的 `fcntl` 文件锁，Windows 无法导入。本项目新增
`gpufree/_platform_lock.py`：POSIX 走 `fcntl`，Windows 走 `msvcrt`，
对上层暴露统一的 `lock_ex / try_lock_ex / unlock`，业务逻辑未改动。

## 免责声明

- 本工具仅用于技术学习与提升个人使用效率，不保证抢卡成功率
- 请保持合理请求频率，因滥用导致的账号风险由使用者自行承担
- 平台接口若变更，本项目可能需要相应更新

## License

MIT
