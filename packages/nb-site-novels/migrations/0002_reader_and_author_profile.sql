-- w00062 t04：作者笔名与简介、读者书架。
-- 只加可空列、带缺省值的列与新表，上一个版本的程序照常读写（登录刷新作者投影的语句不涉及新列）。
ALTER TABLE author_profiles ADD COLUMN pen_name TEXT;
ALTER TABLE author_profiles ADD COLUMN bio TEXT NOT NULL DEFAULT '';

-- 作者主页与作品列表的 `?author=` 按用户名精确查人。
CREATE INDEX idx_author_profiles_username ON author_profiles (username);

-- 作品只做软删，条目随作品留着：作品不可见时书架列表过滤掉它，不在这里清理。
CREATE TABLE bookshelf_items (
    user_id INTEGER NOT NULL,
    work_id TEXT NOT NULL REFERENCES works(id),
    added_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, work_id)
);
CREATE INDEX idx_bookshelf_user_added ON bookshelf_items (user_id, added_at DESC);
