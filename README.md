# 辩论赛现场答题抽奖大屏

基于 Supabase 的现场互动网站，包含桌面大屏和手机答题端。手机扫码后自动获得 1000—9999 的四位随机编号，大屏以编号抽奖；手机端只能进入答题页和查询本人中奖结果。

## 功能

- 手机扫码参与，服务端分配不重复的四位随机编号。
- 每场 1—3 道题，答题时间 1—180 秒（默认 180 秒），由服务端统一计时。
- 手机端逐题作答、提交前可返回修改，提交后不能重复提交。
- 大屏左右两侧编号列表循环滚动播放，显示答题进度、剩余时间和中奖编号，并带有青蓝/金色粒子氛围效果。
- **仅全部答对题目**、已提交且尚未中奖的参与者可进入抽奖池，不重复中奖。
- 答题时间耗尽后自动关闭二维码，抽奖编号放大居中并滚动；抽奖动画最后一帧定格为最终中奖结果，不再跳回二维码页。
- 手机端按结果区分文案：中奖显示「恭喜您，已中奖」，未全部答对显示「很遗憾未全部答对，谢谢您的参与」。
- 大屏每 3 秒同步数据，手机中奖页每 4 秒自动刷新。
- 手机刷新后通过本机参与凭证恢复答题或中奖结果。
- 大屏支持全屏、二维码展示、中奖名单 Excel 导出。
- 大屏提供“管理员登录 / 退出登录”常驻入口；关闭登录弹窗后仍可重新打开。
- 大屏提供独立“视频”界面，可导入本机视频并播放、暂停、循环、调节音量和视频全屏；视频保存在当前浏览器，刷新后可恢复。
- 管理员必须登录 Supabase Auth 且列入管理员表，才能修改活动或抽奖。
- 参与者只能读取不含答案的题目，不能读取其他参与者信息。

## 页面

| 文件 | 用途 |
| --- | --- |
| `index.html` | 桌面大屏、管理员登录、活动设置、抽奖 |
| `mobile.html` | 手机答题和中奖结果查询 |
| `admin.js` | 大屏业务逻辑 |
| `panel-particles.js` | 大屏左右名单栏的 Canvas 粒子动画 |
| `mobile.js` | 手机端业务逻辑 |
| `supabase-client.js` | Supabase 初始化和公共错误处理 |
| `config.js` | Supabase 项目 URL 与 anon public key |
| `supabase-schema.sql` | 数据表、安全策略和业务 RPC（完整初始化） |
| `supabase-hotfix.sql` | 已初始化项目的热修复脚本，整段执行即可更新业务函数 |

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
6. **已经初始化过的项目**：在 SQL Editor 整段执行 `supabase-hotfix.sql`（v3），更新 `debate_save_settings`、`debate_submit_answers`、`debate_my_status`、`debate_draw_winner` 四个函数。看到返回 `hotfix_status = 'OK - debate hotfix v3 applied'` 即成功。不执行这一步，抽奖仍会按旧规则（未限制全部答对）运行。

数据库函数创建后，PostgREST 通常会自动刷新；如页面提示函数不存在，可在 Supabase 的 API 设置中刷新 schema cache 后重试。

## 使用流程

1. 打开桌面大屏，点击右上角“管理员登录”并使用管理员账号登录。
2. 点击“活动设置”，设置 1—3 道题、每道题的选项与答案，以及 1—180 秒的答题时间。活动开始后设置窗口仅用于查看，重置活动后可再次编辑。
3. 点击“开始答题”。此时会清空上一轮参与和中奖记录，并开放手机扫码。
4. 参与者使用手机相机扫描大屏二维码，获得四位编号并作答。
5. 答题时间耗尽后，大屏自动关闭二维码、把抽奖编号放大居中并循环滚动。点击“抽取幸运编号”，滚动动画结束后**画面定格在最终中奖编号**。
6. 可点击“继续抽取下一轮”，或结束答题；结束后仍可继续抽奖，手机端也仍可查询中奖结果。
7. 下一场活动前点击“重置活动”，重新配置题目。

### 视频播放

1. 点击大屏中间上方的“视频”页签。
2. 点击“导入视频”，选择浏览器可播放的本机视频文件。
3. 使用播放器或底部按钮控制播放、暂停、循环、音量和视频全屏。
4. 点击“返回抽奖”可回到抽奖界面，已导入视频会保留；点击“移除”可删除本机视频。

单个视频最大 500 MB。视频只存储在导入时使用的浏览器，不上传 Supabase，也不会同步到其他设备。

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
- 抽奖资格在服务端校验 `score >= 题目总数`，前端无法把未全部答对的参与者塞进抽奖池。

## 活动设置无法保存时

设置窗口内会直接显示红色原因提示，按提示处理：

- **报 `column reference "opt" is ambiguous` 或 `42601: syntax error at end of input`**：数据库函数仍是旧版。旧版 `debate_save_settings` 有两个问题：PL/pgSQL 变量与 SQL 别名 `opt` 重名；`IF` 条件里嵌套了 `CASE ... THEN`，解析器把 `CASE` 内的 `THEN` 误判为 `IF` 的结束，表达式被截断并报 `syntax error at end of input`。在 Supabase SQL Editor **整段全选**执行 `supabase-hotfix.sql`（v3，只替换四个函数，不删除任何数据），看到最后返回 `hotfix_status = 'OK - debate hotfix v3 applied'` 即成功，然后回大屏重新保存。
- **执行 `supabase-hotfix.sql` 时仍报 `syntax error at end of input`**：说明只复制了文件的一部分。请用 Ctrl+A 全选整个文件再复制，确认粘贴后最后一行是 `select 'OK - debate hotfix v3 applied' as hotfix_status;`。
- **未全部答对的人仍能中奖 / 手机端没有出现「很遗憾未全部答对」**：数据库里的 `debate_draw_winner` 和 `debate_my_status` 还是旧版。整段执行 `supabase-hotfix.sql`（v3）后刷新页面。
- **“当前登录账号不在管理员白名单”**：`debate_admin_users` 表中没有该账号的 User UID。复制提示里的 UID，在 Supabase SQL Editor 执行：
  ```sql
  insert into public.debate_admin_users(user_id) values ('提示中的UID')
  on conflict (user_id) do nothing;
  ```
  UID 必须与 **Authentication → Users** 中该账号的 `id` 完全一致；执行后刷新页面即可，无需重新登录。
- **“设置已锁定 / 请重置活动”**：活动处于进行中或已结束状态，题目与时长不可修改。在大屏点击“重置活动”后重新配置（重置会清空本场参与者与中奖记录）。
- **“第 N 题的题目内容不能为空”等**：按提示补全题目、2—6 个选项及正确答案后再次保存。
