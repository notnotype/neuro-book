-- w00062 t04：登录用户的阅读位置与阅读偏好按账号同步。只加新表，上一个版本的程序照常读写。

-- 每人每部作品一行。`deleted_at` 非空表示软删标记：位置字段清空、只留标记，
-- 让另一台设备知道“这条被用户删了”，而不是把本机残留当成没同步过的记录推回来。
-- 两个时间列都是毫秒时间戳：`updated_at` 是客户端写入位置的时刻（服务端校正过），`deleted_at` 是服务端记下的删除时刻。
-- 不给 `work_id` 加外键：作品只做软删、没有物理删除的路径；而且删除标记允许指向服务端从没见过的作品 id
-- （让别的设备也能清掉本机残留），外键会拦住这种行。
CREATE TABLE reading_positions (
    user_id INTEGER NOT NULL,
    work_id TEXT NOT NULL,
    chapter_id TEXT,
    paragraph_key TEXT,
    block_index INTEGER,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY (user_id, work_id),
    -- 有效记录必有章，标记必没有章：读取时靠它不再判空
    CHECK ((deleted_at IS NULL) = (chapter_id IS NOT NULL))
);
CREATE INDEX idx_reading_positions_user_updated ON reading_positions (user_id, updated_at DESC);

-- 每人一行，整份 JSON 按 `updated_at` 取新。
CREATE TABLE reader_prefs (
    user_id INTEGER PRIMARY KEY,
    prefs TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
