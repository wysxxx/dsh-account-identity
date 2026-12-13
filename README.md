# 账号身份 · Account Identity

在 DeepSeek Harness（DSH）里单独设置昵称和头像，保留原来的账号菜单。

比如，DeepSeek 账号用的是微信头像，你想在 DSH 里换一张自己喜欢的图片。用这个插件就能单独设置，其他地方的账号资料不变。

## v0.3.0 有什么变化

- **沿用当前主题的账号菜单。** 自定义昵称和头像显示在原来的账号行里。设置、意见反馈、退出确认和费用卡仍由 DSH 或相应插件提供。
- **鼠标移走，菜单自动收起。** 在账号行停留片刻就会展开。移进菜单时保持打开，离开账号行和菜单后自动收起。
- **保留原有设置。** 昵称、头像可以单独修改。头像支持拖动、缩放和圆形预览。暂停自定义后随时可以恢复。

![账号身份设置页](https://raw.githubusercontent.com/wysxxx/dsh-account-identity/main/docs/assets/settings.png)

*设置页示意，使用演示昵称和头像。*

## 安装或升级

需要 **DSH 0.3.0-rc.1 或更高版本**，并使用 DeepSeek 账号登录。仍在使用 DSH 0.2.x 的用户可保留 [v0.2.0](https://github.com/wysxxx/dsh-account-identity/releases/tag/v0.2.0)。

1. 在 DSH 侧边栏打开 **插件 → 添加插件**。
2. 粘贴下方安装地址，确认安装或更新。已有版本可直接升级，无需先清空昵称和头像。
3. 确认“账号身份”已启用。如果提示重启，请重启 DSH。

```text
https://github.com/wysxxx/dsh-account-identity/releases/download/v0.3.0/dsh-account-identity-0.3.0.tgz
```

[下载安装包](https://github.com/wysxxx/dsh-account-identity/releases/download/v0.3.0/dsh-account-identity-0.3.0.tgz) · [更新说明与 SHA-256 校验文件](https://github.com/wysxxx/dsh-account-identity/releases/tag/v0.3.0)

## 设置昵称与头像

打开 **左下角账号菜单 → 设置 → 账号身份**。

1. 填写显示名称，按 Enter 或点击输入框外保存。
2. 点击 **选择图片**，拖动图片调整位置，再用滑块调整大小。
3. 看一下圆框和右侧的小头像预览，满意后点击 **使用此头像**。

后续修改也在这个设置页完成。只想换头像，可以把显示名称留空；点击头像旁的 **移除** 可恢复账号头像。关闭右上角的开关可以暂停自定义，点击 **恢复账号名称与头像** 则会清除已保存的自定义内容。

![拖动与缩放头像选区](https://raw.githubusercontent.com/wysxxx/dsh-account-identity/main/docs/assets/crop.png)

*选好区域后再确认，点击“取消”或按 Escape 不会替换当前头像。示例图片由 ImageGen 生成，界面是插件的实际截图。*

## 使用前了解

- 图片在本地裁切，插件不上传原图。裁切后的头像和显示设置保存在当前 DSH 配置中。
- 自定义仅影响界面显示。原账号资料仍可能出现在其他界面、页面结构或辅助功能中。分享截图前请自行检查。
- 在 DSH 0.3.0-rc.1 的原生界面和 Claude Style 0.23.0 上验证过菜单交互。插件依赖账号行和弹层的界面结构。DSH 更新或主题替换这些控件后，显示或悬停功能可能需要重新适配。

<details>
<summary>安装文件在哪里？</summary>

macOS 默认 Desktop 配置通常将插件安装在下方目录。

```text
~/.dsh/profiles/desktop/node_modules/dsh-account-identity/
```

名称、裁切后的头像等设置保存在同一 profile 的 `cordis.patch.yml` 中。自定义 DSH 数据目录或使用其他 profile 时，路径会不同。日常使用直接打开 **设置 → 账号身份** 即可。

</details>

<details>
<summary>兼容性与已知限制</summary>

主题如沿用原生按钮和菜单，通常可以保留原有外观。费用卡的样式和内容由相应插件决定。侧栏收起时，部分费用插件只显示紧凑图标。

从旧版升级后，插件会尝试还原旧版曾代写的 Claude Style 名称。自行改过的主题名称会保留。新版不再把昵称同步到主题配置。

详见[实现方式、数据保存与已知限制](https://github.com/wysxxx/dsh-account-identity/blob/main/docs/DETAILS.md)。

</details>

遇到问题，可到 [Issues](https://github.com/wysxxx/dsh-account-identity/issues) 提供 DSH 版本、复现步骤和去除个人信息的截图。

## English

Set a separate display name and avatar for the DeepSeek Harness sidebar without changing your DeepSeek account profile. Choose a local image, pan and zoom the crop, preview it, then confirm to save.

Version 0.3.0 requires DSH 0.3.0-rc.1 or later. It keeps the host menu and closes it when the mouse leaves both the account row and the menu. The display override depends on the host markup. Install the release package through **Plugins → Add plugin**, restart if prompted, then open **Settings → Account identity**. See [details](https://github.com/wysxxx/dsh-account-identity/blob/main/docs/DETAILS.md) for data handling, compatibility and development notes.

## License

[MIT](LICENSE). Upstream code notices are included in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
