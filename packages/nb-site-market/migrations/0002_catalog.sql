-- 公开目录与精选（docs/specs/site/market.md 输出 28、31、35、36）。只加列与表，旧程序照常运行。

-- 下架信息（输出 35）：从这一版起每次下架都记，恢复时清掉；之前下架的插件这几列是 NULL。
-- 管理区的列表按 `delisted = 1` 筛，不按这几列是否为 NULL 筛：回滚到旧程序期间恢复的插件不清它们，残留的旧值不能让它留在列表里。
ALTER TABLE plugins ADD COLUMN delisted_at INTEGER;
ALTER TABLE plugins ADD COLUMN delisted_by_kind TEXT CHECK (delisted_by_kind IN ('author', 'admin', 'cli', 'system'));
ALTER TABLE plugins ADD COLUMN delisted_by_user INTEGER;
ALTER TABLE plugins ADD COLUMN delisted_reason TEXT;

-- 副本问题的记下时刻（输出 36）；之前记下的问题这一列是 NULL。
ALTER TABLE versions ADD COLUMN hosted_problem_at INTEGER;

-- 精选（输出 28）：position 0 到 3 就是顺序。不引用 plugins，照 bans 的做法：插件下架或消失后这一项留在表里，只是失效。
-- 整张表的修订号在 market_meta 的 featured_revision。
CREATE TABLE featured (
    position INTEGER PRIMARY KEY CHECK (position BETWEEN 0 AND 3),
    plugin_id TEXT NOT NULL UNIQUE,
    note TEXT,
    created_at INTEGER NOT NULL,
    created_by INTEGER NOT NULL
);
