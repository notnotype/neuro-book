# 状态迁移夹具：plugin-registry-v1

迁移 0002（`../../0002-plugin-registry-origin.ts`）的输入：本迁移之前的版本真实写出的 `nbook.plugins/v1` 登记表与安装目录。
不要手工改，要重新生成。不属于 `testing/upgrade-fixtures.ts` 的 `FIXTURE_SOURCES`（那一组是 0001 的 bot 目录夹具）。

## 来源

- 提交 `a3b0992937d670edfc509ce5ddae91f8ade50f82`（登记表还是 v1 的最后一个提交）的 `nbook` 命令行（源码入口 `src/cli/main.ts`）真跑：
  在 `packages/neuro-book` 下，对一个空状态根 `$S` 依次执行（插件文件夹是 `{publisher: example, engines: {neurobook: ">=0.0.1"}}`、带
  `README.md` 与 `dist/note.txt` 的最小插件，设置项贡献一个）：
  1. `bun src/cli/main.ts plugin install <hello 1.0.0> --state-root $S`
  2. 安装 `pend` 1.0.0，再安装 `pend` 1.1.0（得到待切换的 `pendingVersion`）
  3. 安装 `off` 2.3.4，再 `plugin disable example.off`
  4. 安装 `gone` 0.9.0，再 `plugin uninstall example.gone`
- 取 `$S/plugins/` 整个目录；不收 `logs/`。空的 `.staging/` 不进 Git。

## 文件

- `plugins/plugins.json`：真跑。四项：`example.hello`（启用）、`example.pend`（启用，`pendingVersion` 为 `1.1.0`）、`example.off`（禁用）、`example.gone`（卸载中）。
- `plugins/<id>/<版本>/…`：真跑；插件文件夹的字节。
