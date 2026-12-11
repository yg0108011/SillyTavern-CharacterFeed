# 角色卡信息流 Character Feed

把酒馆（SillyTavern）角色卡列表改成小红书风格的「信息流」界面，作为第三方扩展安装。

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

## 安装

1. 把整个 `CharacterFeed` 文件夹复制到：

   ```
   SillyTavern/public/scripts/extensions/third-party/
   ```

2. 重启酒馆，或刷新页面。
3. 打开「扩展（Extensions）」面板，勾选启用「角色卡信息流 Character Feed」。
4. 点击右下角 🎭 悬浮按钮，打开信息流界面。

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
