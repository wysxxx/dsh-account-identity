# 兼容性、数据与开发说明

使用方法与界面示意见 [账号身份首页](../README.md)。本页保留图片处理、第三方主题适配和开发时需要的细节。

## 头像处理与数据

- 图片在本地解码、裁切，不上传原图。保存在 Harness 当前 profile 配置中的是 **128 × 128 PNG**。
- 输入文件最多 **8 MiB**；解码后最多 **40 × 1024 × 1024 像素**。长边超过 4096 像素时先缩小，编辑缩放为 1–4 倍。
- 预览按原生头像的圆形容器显示；保存的图片为正方形，便于宿主或主题自行处理圆角。动画图片按浏览器解码出的单帧处理，不保留动画。
- 名称与头像保存在当前 profile 中。旧版 Claude Style 名称恢复记录只用于迁移。若你同步或公开配置文件，这些内容也可能被同步或公开。
- 账号资料读取、登录状态和原始头像由 Harness 自行处理。原始账号头像仍可能由 Harness 从其原有地址加载；插件不提供独立的遥测或图片上传服务。

## 兼容范围

v0.3.0 要求 DSH 0.3.0-rc.1 或更高版本。已在 macOS 上用 DSH 0.3.0-rc.1 的原生界面及 Claude Style 0.23.0 验证。使用旧版 DSH 时请查看 [v0.2.0 说明](https://github.com/wysxxx/dsh-account-identity/tree/v0.2.0)。

### 怎么保留原来的菜单

设置页和裁切对话框使用公开插槽。侧边栏保留 DSH 自己的按钮和菜单。插件在已登录、启用自定义且至少设置了昵称或头像时，给现有元素添加显示标记和样式。昵称使用 CSS 显示，头像使用裁切后的 PNG。暂停或卸载时移除这些标记和监听器。原账号资料仍可能由宿主加载，也可能保留在页面文字、辅助功能或其他界面中。

显示替换会直接修改插件组件以外的 DOM，超出了 [DSH 插件开发指南](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.1/packages/preset/agent-preset/skills/dsh-doc/references/practices.md)规定的组件边界。账号行结构、弹层锚点及 Claude Style 的标题标记都可能随版本变化。插件不修改 DSH 或主题的源码。

### 鼠标和主题

鼠标悬停时，插件触发原生按钮。通过弹层关联或锚点找到该按钮对应的菜单，允许指针短暂跨过两者之间的空隙。移出后通过菜单自己的 Escape 处理关闭。键盘接管时不按鼠标离开自动关闭。找不到关联菜单时，插件不会向其他弹层发送关闭操作。

主题若另建账号按钮或浮层，可能需要单独适配。费用卡、账号通知、反馈和退出确认均由宿主或相应插件负责。费用卡是否显示完整金额取决于主题、侧栏宽度和费用插件。

### 从旧版升级

旧版曾将昵称临时写入 Claude Style。只有存在有效的旧记录且主题当前名称仍等于旧版写入值时，才会尝试还原原值。主题未就绪或拒绝保存时保留记录，供之后重试。之后的昵称修改不再同步到主题设置。

## 开发

本仓库提供可直接加载的 JavaScript。运行 `npm test` 检查旧配置迁移、鼠标悬停与关闭、原生菜单归属、图片处理和裁切。还须复核实际窗口的鼠标与键盘、展开与收纳、暂停和恢复。裁切对话框保留独立的 `shell.overlay` 和原生 `dialog`，卸载时撤销显示标记和事件监听。

## English

Version 0.3.0 keeps the original account button and menu. It decorates host DOM elements outside the plugin’s own components, so markup changes can affect compatibility. Name and avatar overrides are display-only. Themes replacing the launcher entirely require a separate compatibility test. Cropping and pause settings remain available.

## License

[MIT](../LICENSE). Adapted upstream code and its license are documented in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
