# GitHub 发布操作步骤（0.3.0-rc.4）

本文件记录把 `dsh-progress-reporter 0.3.0-rc.4` 上传到 GitHub 的手动操作步骤。
所有 `git push` 和 GitHub Release 操作均需由仓库所有者本人执行。

## 0. 发布前自检（已全部通过）

- [x] `npm test` 87/87 通过（Node v24.21.0，源码仓库与解包后的 `.tgz` 均通过）。
- [x] 真实 Cordis 4.2.0 36 分钟 / 120 分钟虚拟时钟验证通过，隔离 `DSH_HOME` 离线安装/加载/卸载通过。
- [x] USTC TokenWorks 0.3.1 Desktop 真实模型人工验收通过（14 分 54 秒，7 条增量可见进度正文 + 最终总结）。
- [x] `shasum -a 256 -c SHA256SUMS` 校验通过：
      `4ca5b13e1164302022fb367a2909ac3f4b11bbd9feca7e63dc01e6e8fd978b78  dsh-progress-reporter-0.3.0-rc.4.tgz`。
- [x] 已清理文档中的个人路径与私密会话 ID，保留原作者 `baiyuscc13724-max` 署名与 MIT License。

## 1. 准备 GitHub 仓库（Fork 或新建仓库）

当前 `origin` 指向原上游 `https://github.com/baiyuscc13724-max/dsh-progress-reporter.git`。
除非你拥有该上游仓库的写权限，否则推荐先在 GitHub 网页上 **Fork** 该仓库（或新建一个你自己的空仓库，不要勾选 README/.gitignore/License）。

然后把本地远端指向你自己的仓库（假设你的 GitHub 用户名是 `<你的用户名>`）：

```sh
cd <仓库本地目录>
git remote rename origin upstream
git remote add origin https://github.com/<你的用户名>/dsh-progress-reporter.git
```

## 2. 推送分支与标签

```sh
# 推送当前发布分支
git push -u origin feat/progress-reporter-rc2

# 推送发布标签
git push origin v0.3.0-rc.4
```

（可选：如果想把 `main` 也同步到当前版本，可执行 `git push origin feat/progress-reporter-rc2:main`。）

## 3. 在 GitHub 网页创建 Release 并上传安装包

因为 `.gitignore` 忽略了 `*.tgz`，安装包不会进入 Git 历史，而是作为 Release 附件分发：

1. 打开 `https://github.com/<你的用户名>/dsh-progress-reporter/releases/new`。
2. **Choose a tag**：选择 `v0.3.0-rc.4`。
3. **Release title**：填写 `v0.3.0-rc.4 (TokenWorks 0.3.1 / DSH 0.3.0-rc.1)`。
4. **Describe this release**：粘贴 `CHANGELOG.md` 中 `0.3.0-rc.4` 段落的更新说明，并附上 SHA256。
5. **Attach binaries**：拖入本地的两个文件：
   - `dsh-progress-reporter-0.3.0-rc.4.tgz`
   - `SHA256SUMS`
6. 勾选 **Set as a pre-release**（因为是 `rc.4` 预发布版本），点击 **Publish release**。
