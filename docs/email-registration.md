# 注册与密码登录（2026-10-21）

客户端读取 `/auth/v1/settings`，按照服务端实际注册方式展示表单；不会修改服务端验证策略。

- 当前项目 Email Provider 已开启，`mailer_autoconfirm=true`。填写邮箱、密码并同意协议即可创建账号。此次修复不再将成功 session 误报为“邮箱验证服务尚未启用”，也不再退出成功会话。此模式没有验证邮箱所有权。
- 若以后开启 Confirm Email，客户端展示验证码输入，注册后等待验证。需要先配置自有 SMTP 和 6 位验证码邮件模板 `supabase/templates/confirm-signup.html`。重发使用 resend，不重复修改注册密码。
- 已有账号继续邮箱密码登录。此前看到旧错误的用户，账号可能已经创建，可尝试当时设置的密码。
- 当前 Phone Provider 未开启，没有可验证的短信发送服务，因此此次不展示不可用的手机号注册入口。
- 新账号资料使用 ignoreDuplicates，登录不会覆盖用户自行修改的昵称。

测试必须使用临时测试邮箱；不得向真实用户发送测试验证码。密码、令牌不写入日志。

官方说明：[Email SMTP](https://supabase.com/docs/guides/auth/auth-smtp)、[General configuration](https://supabase.com/docs/guides/auth/general-configuration)。
