# 角色卡信息流 Character Feed

把酒馆（SillyTavern）角色卡列表改成小红书风格的「信息流」界面，作为第三方扩展安装。

## 从酒馆内一键安装（推荐）

1. 打开酒馆 → 「扩展」面板（堆叠方块图标）→ 点「安装扩展 / Install Extension」
2. 在输入框里粘贴仓库地址：

   ```
   https://github.com/yg0108011/SillyTavern-CharacterFeed
   ```

3. 下面的 `Branch or tag name (optional)` **留空**，然后点「Install just for me」（或管理员点「Install for all users」）
4. 看到 `'角色卡信息流 Character Feed' has been installed successfully!` 后刷新页面
5. 回到「扩展」面板，勾选启用「角色卡信息流 Character Feed」
6. 点右下角 🎭 悬浮按钮打开信息流

> 酒馆的安装逻辑是：把仓库 clone 到 `data/<你的用户>/extensions/<仓库名>`，然后读取**仓库根目录**的 `manifest.json`。本仓库所有扩展文件都放在根目录，所以可以直接用仓库地址安装，不需要填子目录。

## 更新到最新版

在酒馆「管理扩展程序」里找到「角色卡信息流 Character Feed」，点右侧的 **更新** 按钮（↻），然后刷新页面。

## 看不到入口怎么办

v1.1.0 开始有两个入口，任意一个都能打开：

- 酒馆输入框上方 ✨ 扩展菜单里的「角色卡信息流」
- 屏幕右下角的 🎭 悬浮按钮（位置抬高了，避免被输入框挡住）

如果两个都没有：

1. 确认「管理扩展程序」里这个扩展的勾是选中的，然后**刷新页面**（新装的扩展要重载才会执行 JS）
2. 打开浏览器控制台（F12）看有没有 `[CharacterFeed]` 开头的日志：
   - 没有任何日志 → JS 没被加载，检查扩展目录里 `index.js` 是否存在
   - 有 `未找到 SillyTavern 全局对象` → 说明不是装进酒馆网页，或装到了错误目录
   - 有红色报错 → 把报错内容发我
3. 也可以在控制台手动打开：`CharacterFeed.open()`

## 手动安装

把整个文件夹放到：

```
SillyTavern/public/scripts/extensions/third-party/CharacterFeed
```

（或 `data/<你的用户>/extensions/CharacterFeed`），重启酒馆后到「扩展」面板启用。

如果提示 `Directory already exists`，说明之前手动放过同名文件夹，先删掉再装即可。

## 功能

- 一行最多两张角色卡，双列布局，支持向下滚动
- 顶部左边：「＋ 新建」「⬆ 导入」等添加角色卡操作
- 顶部右边：搜索框 + 编辑图标（✎）
- 原列表的排序 / 筛选等按钮收进左上角 ☰ 图标，点击展开
- 「随机」开关：打开后随机打乱角色卡顺序（随机推送）
- 每张角色卡从上到下：标签 → 小头像 + 角色名 → 一句话简介
- 点右上角 ✎ 进入编辑模式，再点卡片即可编辑「一句话简介」和「标签」
- 一句话不限字数；标签由用户自行添加 / 删除
- 不修改原角色卡数据；自定义内容保存在酒馆扩展设置里

## 说明

- 若你的酒馆版本中「新建 / 导入」按钮 id 不同，打开 `index.js`，修改顶部 `CONFIG.selectors`：

  ```js
  const CONFIG = {
      selectors: {
          newCharacter: '#create_button',
          importFile: '#character_import_file',
          importButton: '#character_import_button',
      },
  };
  ```

- 标签首次会读取角色卡自带标签；一旦你手动编辑过该卡标签，之后以你添加的标签为准。
- 自定义的「一句话 / 标签」随酒馆的 `settings.json` 保存，不会写入角色卡 PNG / JSON 文件。

## License

MIT
