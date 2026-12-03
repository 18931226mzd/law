# 辩论赛现场答题抽奖大屏

基于 Supabase 的现场互动网站，包含桌面大屏和手机答题端。手机扫码后自动获得 1000—9999 的四位随机编号，大屏以编号抽奖；手机端只能进入答题页和查询本人中奖结果。

## 功能

- 手机扫码参与，服务端分配不重复的四位随机编号。
- 每场 1—3 道题，答题时间 1—180 秒，由服务端统一计时。
- 手机端逐题作答、提交前可返回修改，提交后不能重复提交。
- 大屏显示参与编号、答题进度、剩余时间和中奖编号。
- 仅从已提交答案且尚未中奖的参与者中随机抽奖，不重复中奖。
- 大屏每 3 秒同步数据，手机中奖页每 4 秒自动刷新。
- 手机刷新后通过本机参与凭证恢复答题或中奖结果。
- 大屏支持全屏、二维码展示、中奖名单 Excel 导出。
- 管理员必须登录 Supabase Auth 且列入管理员表，才能修改活动或抽奖。
- 参与者只能读取不含答案的题目，不能读取其他参与者信息。

## 页面

| 文件 | 用途 |
| --- | --- |
| `index.html` | 桌面大屏、管理员登录、活动设置、抽奖 |
| `mobile.html` | 手机答题和中奖结果查询 |
| `admin.js` | 大屏业务逻辑 |
| `mobile.js` | 手机端业务逻辑 |
| `supabase-client.js` | Supabase 初始化和公共错误处理 |
| `config.js` | Supabase 项目 URL 与 anon public key |
| `supabase-schema.sql` | 数据表、安全策略和业务 RPC |

## Supabase 初始化

1. 打开 Supabase 项目的 SQL Editor。
2. 将 `supabase-schema.sql` 全文粘贴并执行。
3. 在 Authentication → Users 中创建管理员邮箱和密码。
4. 复制管理员用户 UUID，在 SQL Editor 执行：

```sql
insert into public.debate_admin_users(user_id)
values ('管理员用户UUID');
```

5. 确认 `config.js` 中为当前项目的 URL 和 anon public key。不要使用 service_role 密钥。

数据库函数创建后，PostgREST 通常会自动刷新；如页面提示函数不存在，可在 Supabase 的 API 设置中刷新 schema cache 后重试。

## 使用流程

1. 打开桌面大屏，使用管理员账号登录。
2. 点击“活动设置”，设置 1—3 道题、每道题的选项与答案，以及 1—180 秒的答题时间。
3. 点击“开始答题”。此时会清空上一轮参与和中奖记录，并开放手机扫码。
4. 参与者使用手机相机扫描大屏二维码，获得四位编号并作答。
5. 点击“抽取幸运编号”，大屏滚动展示编号并揭晓结果。
6. 可继续抽取下一轮，或结束答题。结束后手机端仍可查询中奖结果。
7. 下一场活动前点击“重置活动”，重新配置题目。

### 参与说明

- 答题编号由服务端生成，同一场活动内不会重复。
- 计时从管理员点击“开始答题”起统一计算，与参与者何时扫码无关。
- 参与者应使用同一台手机、同一浏览器查询结果；清除网站数据或更换设备后无法恢复参与凭证。
- 中奖结果只通过编号识别，大屏不展示参与者姓名。

## 本地运行

需要 Node.js 18 或更高版本：

```bash
npm run dev
```

打开 `http://127.0.0.1:4173`。手机与大屏需能访问同一个部署地址；本地运行时手机不能直接访问电脑的 `127.0.0.1`。

## 静态部署

将以下文件部署到站点根目录：

```text
index.html
mobile.html
styles.css
dashboard.css
mobile.css
config.js
supabase-client.js
admin.js
mobile.js
assets/
vendor/
```

可部署到 GitHub Pages、Netlify、Vercel、Cloudflare Pages、Nginx 等静态托管平台。保持 `index.html` 和 `mobile.html` 在同一目录，二维码会自动指向当前站点的手机页。

如果使用 Node 服务部署，`serve.mjs` 支持 `PORT` 环境变量并监听 `0.0.0.0`。

## 安全说明

- 数据表均启用 RLS，匿名用户和普通登录用户没有直接读写权限。
- 所有业务操作通过 `security definer` 函数执行，并在函数内校验管理员身份或参与凭证。
- 前端只包含 anon public key，不包含 service_role 密钥。
- 题目查询函数不会返回正确答案；答案由服务端评分。
- 管理员函数会校验活动状态，活动开始后不能修改题目或时长。
