# Netlify 部署

1. 将本目录源码放到私有 GitHub 仓库根目录，再在 Netlify 导入该仓库。发布目录和 Functions 由 netlify.toml 配置。
2. 在 Netlify 站点环境变量添加 SUPERLIKE_PASSWORD（至少 16 字符的独立密码）和 WEIBO_REQUEST（函数运行时可用）。
3. 在 Mac 运行 `python3 make_netlify_config.py "/你的路径/超like抓取.har" | pbcopy`，把剪贴板内容直接粘贴到 WEIBO_REQUEST。该值包含会话凭据，将其视为秘密。HAR 和环境变量值不要上传到 GitHub。设置后重新部署。
4. 打开站点，用户名 admin，密码为 SUPERLIKE_PASSWORD。导入两个已知 UID，选择查全部，提交后回原页面刷新进度，确认与微博 App 一致再导入完整名单。单批最多 100 个账号。
5. 结果和人工复核保存在站点的 Netlify Blobs。遇到 401、403 或 429 会停止本批。会话失效时更新 WEIBO_REQUEST 并重新部署。
