/**
 * 插件的首次收录时刻（site.market 输出 31）：收录与批准时写进 `plugins.first_included_at`，之后不再改。没有记下时（备份恢复、
 * 以后改了写入路径）取它已收录版本里最早的收录时刻。索引的插件条目与公开目录的快照共用这一个表达式，两处给出的时刻因此一致。
 * 用在 `FROM plugins p` 的查询里。
 */
export const FIRST_INCLUDED_AT_SQL = `COALESCE(p.first_included_at, (SELECT MIN(x.included_at) FROM versions x WHERE x.plugin_id = p.id AND x.included_at IS NOT NULL))`;
