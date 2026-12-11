# fixtures

`vuejs-core-releases.atom`：2026-12-08 用 `curl https://github.com/vuejs/core/releases.atom` 取到的真实应答原文（未改动，10 个条目，含预发布）。
`../github.test.ts` 与应用的假 GitHub（`neuro-book/src/plugin-platform/testing/fake-github.ts`）用它锁住 Atom 的解析：GitHub 没有承诺这个格式，格式变了时先换新的样本、再改 `parseAtomReleases`。
