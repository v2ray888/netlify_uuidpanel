const { v4: uuidv4 } = require('uuid');
const jwt = require('jsonwebtoken');
const db = require('./utils/db');
const { verifyToken, JWT_SECRET } = require('./utils/auth');

// 使用环境变量来存储敏感信息
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'your_default_strong_password';

function generateCodes(planType, quantity) {
    const newCodes = [];
    for (let i = 0; i < quantity; i++) {
        newCodes.push({
            code: uuidv4().substr(0, 8),
            planType: planType,
        });
    }
    return newCodes;
}

// --- Main Handler ---
exports.handler = async (event, context) => {
    try {
        if (event.httpMethod !== 'POST') {
            return { statusCode: 405, body: 'Method Not Allowed' };
        }

        const data = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
        if (!data) {
            throw new Error('Request body is missing or empty.');
        }
        const { action, payload, email, password } = data;

        // --- Login Action (Public) ---
        if (action === 'login') {
            console.log(`[ADMIN-LOGIN-DIAG] Attempting login for email: ${email}`);
            if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
                const token = jwt.sign({ user: 'admin', email: email }, JWT_SECRET, { expiresIn: '8h' });
                return { statusCode: 200, body: JSON.stringify({ success: true, token }) };
            } else {
                return { statusCode: 401, body: JSON.stringify({ success: false, message: '邮箱或密码错误' }) };
            }
        }
        
        // --- Authenticated Actions (All actions below require a valid JWT) ---
        const user = verifyToken(event.headers.authorization);
        if (!user) {
            return { statusCode: 401, body: JSON.stringify({ success: false, message: '认证失败' }) };
        }

        switch (action) {
            // --- Node Actions ---
            case 'addNode': {
                const { name, url, username, password, inboundId, sub_path, sub_host, sub_sni, sub_port, sub_network, sub_security, sub_address } = payload;
                const query = `
                    INSERT INTO nodes (name, url, username, password, "inboundId", sub_path, sub_host, sub_sni, sub_port, sub_network, sub_security, sub_address)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                    ON CONFLICT (name) DO UPDATE SET
                        url = EXCLUDED.url,
                        username = EXCLUDED.username,
                        password = COALESCE(EXCLUDED.password, nodes.password),
                        "inboundId" = EXCLUDED."inboundId",
                        sub_path = EXCLUDED.sub_path,
                        sub_host = EXCLUDED.sub_host,
                        sub_sni = EXCLUDED.sub_sni,
                        sub_port = EXCLUDED.sub_port,
                        sub_network = EXCLUDED.sub_network,
                        sub_security = EXCLUDED.sub_security,
                        sub_address = EXCLUDED.sub_address;
                `;
                const params = [
                    name, 
                    url, 
                    username, 
                    password, 
                    inboundId, 
                    sub_path || null, 
                    sub_host || null, 
                    sub_sni || null, 
                    sub_port ? parseInt(sub_port, 10) : null, 
                    sub_network || null,
                    sub_security || null,
                    sub_address || null
                ];
                await db.query(query, params);
                
                console.log('[ADMIN] Node data saved. Clearing all user subscription caches to apply changes.');
                await db.query('UPDATE users SET cached_subscription = NULL');
                console.log('[ADMIN] All user subscription caches have been cleared.');

                return { statusCode: 200, body: JSON.stringify({ success: true }) };
            }
            case 'getNodes': {
                try {
                    const result = await db.query('SELECT name, url, status, "inboundId", username, sub_path, sub_host, sub_sni, sub_port, sub_network, sub_security, sub_address FROM nodes ORDER BY created_at DESC');
                    return { statusCode: 200, body: JSON.stringify({ success: true, nodes: result.rows }) };
                } catch (e) {
                    // If a column is missing (Postgres error code '42703'), it means the DB schema is outdated.
                    if (e.code === '42703') {
                        console.warn(`[ADMIN-getNodes] Column missing, indicating outdated schema. Attempting to run migration automatically... Error: ${e.message}`);
                        try {
                            // Run the migration function to update the schema.
                            await db.createTables();
                            console.log(`[ADMIN-getNodes] Auto-migration successful. Re-querying nodes...`);
                            // Retry the query now that the schema should be up-to-date.
                            const result = await db.query('SELECT name, url, status, "inboundId", username, sub_path, sub_host, sub_sni, sub_port, sub_network, sub_security, sub_address FROM nodes ORDER BY created_at DESC');
                            return { statusCode: 200, body: JSON.stringify({ success: true, nodes: result.rows }) };
                        } catch (migrationError) {
                            console.error(`[ADMIN-getNodes] CRITICAL: Auto-migration failed! Please check DB permissions and logs.`, migrationError);
                            // If auto-migration fails, throw a specific, user-friendly error.
                            throw new Error('数据库结构陈旧，且自动更新失败。请联系管理员检查函数日志。');
                        }
                    } else {
                        // For any other unexpected errors, re-throw to be handled by the main error handler.
                        throw e;
                    }
                }
            }
            case 'deleteNode': {
                await db.query('DELETE FROM nodes WHERE name = $1', [payload.name]);
                return { statusCode: 200, body: JSON.stringify({ success: true }) };
            }

            // --- Code Actions ---
            case 'generateCodes': {
                const { planType, quantity } = payload;
                if (!planType || !quantity) {
                    throw new Error('planType and quantity are required.');
                }
                const newCodes = generateCodes(planType, quantity);
                const client = await db.getClient();
                try {
                    await client.query('BEGIN');
                    for (const item of newCodes) {
                        await client.query('INSERT INTO codes (code, plan_type) VALUES ($1, $2)', [item.code, item.planType]);
                    }
                    await client.query('COMMIT');
                } catch (e) {
                    await client.query('ROLLBACK');
                    throw e;
                } finally {
                    client.release();
                }
                return { statusCode: 200, body: JSON.stringify({ success: true, codes: newCodes }) };
            }
            case 'getCodes': {
                const { filterStatus, searchTerm, page = 1, limit = 10 } = payload;
                const offset = (page - 1) * limit;
                const baseQuery = 'FROM codes';
                const conditions = [];
                const queryParams = [];

                if (filterStatus && filterStatus !== 'all') {
                    queryParams.push(filterStatus);
                    conditions.push(`status = $${queryParams.length}`);
                }
                if (searchTerm) {
                    queryParams.push(`%${searchTerm}%`);
                    conditions.push(`code ILIKE $${queryParams.length}`);
                }

                const whereClause = conditions.length > 0 ? ' WHERE ' + conditions.join(' AND ') : '';
                const countQuery = `SELECT COUNT(*) ${baseQuery}${whereClause}`;
                const countResult = await db.query(countQuery, queryParams);
                const totalCodes = parseInt(countResult.rows[0].count, 10);
                const selectQuery = `SELECT code, plan_type, status, used_by, to_char(expiry_time, 'YYYY-MM-DD') as expiry_time ${baseQuery}${whereClause} ORDER BY created_at DESC LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`;
                const rowsResult = await db.query(selectQuery, [...queryParams, limit, offset]);

                return {
                    statusCode: 200,
                    body: JSON.stringify({
                        success: true,
                        codes: rowsResult.rows,
                        totalCodes: totalCodes,
                        totalPages: Math.ceil(totalCodes / limit),
                        currentPage: page
                    })
                };
            }
            case 'deleteCode': {
                const { code } = payload;
                if (!code) throw new Error('Code is required for deletion.');
                await db.query('DELETE FROM codes WHERE code = $1', [code]);
                return { statusCode: 200, body: JSON.stringify({ success: true, message: 'Code deleted.' }) };
            }

            default:
                return { statusCode: 400, body: JSON.stringify({ success: false, message: '无效的操作' }) };
        }
    } catch (error) {
        console.error('Admin function error:', error);
        return {
            statusCode: 500,
            body: JSON.stringify({ success: false, message: error.message || '服务器内部错误，请检查函数日志。' })
        };
    }
};