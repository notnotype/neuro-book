// Hutch 与 Electrobun 的版本固定（ADR 0051 决定 1），升级单独提交。Hutch 自己的版本写在 package.json 的 `config.hutch`
// （发布流水线按它装 Hutch；这个文件里没有放 Hutch 版本的字段）。两者成对升：Electrobun 2.0.8 配 Hutch 0.31.0（上游 `npm/electrobun/bin/resolve-hutch.cjs`）。
// Hutch 0.29.0 设了 HTTPS_PROXY 时下载会失败；0.31.0 的上游有代理的回归测试，没在本仓库验过，构建前仍清掉。
export default {
    packageManager: "bun",
    electrobun: {version: "2.0.8"},
    scripts: {
        install: ["hutch", "pm", "install"],
        build: ["hutch", "electrobun", "build", "--env=stable"],
    },
};
