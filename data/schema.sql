-- 订阅链接缓存表
CREATE TABLE IF NOT EXISTS subscription_cache (
    user_uuid TEXT PRIMARY KEY,
    content TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 索引可以加速查询
CREATE INDEX IF NOT EXISTS idx_subscription_cache_user_uuid ON subscription_cache(user_uuid);