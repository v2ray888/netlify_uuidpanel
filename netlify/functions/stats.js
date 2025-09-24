const db = require('./utils/db');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'your_default_jwt_secret';

function verifyToken(authHeader) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.split(' ')[1];
    try {
        return jwt.verify(token, JWT_SECRET);
    } catch (e) {
        console.error('Invalid token:', e.message);
        return null;
    }
}

exports.handler = async (event, context) => {
    const user = verifyToken(event.headers.authorization);
    if (!user) {
        return { 
            statusCode: 401, 
            body: JSON.stringify({ success: false, message: '认证失败' }) 
        };
    }

    try {
        // 1. 节点统计
        const nodeStatsPromise = db.query(`
            SELECT
                COUNT(*) AS total_nodes,
                COUNT(CASE WHEN status = 'online' THEN 1 END) AS online_nodes
            FROM nodes;
        `);

        // 2. 用户总数统计
        const userStatsPromise = db.query(`
            SELECT COUNT(*) AS total_users FROM users;
        `);

        // 3. 兑换码使用情况统计
        const codeStatsPromise = db.query(`
            SELECT
                plan_type,
                COUNT(*) AS count
            FROM codes
            WHERE status = 'used'
            GROUP BY plan_type;
        `);

        const [nodeResult, userResult, codeResult] = await Promise.all([
            nodeStatsPromise,
            userStatsPromise,
            codeStatsPromise
        ]);

        const planCounts = {
            monthly: 0,
            quarterly: 0,
            yearly: 0
        };

        codeResult.rows.forEach(row => {
            if (planCounts.hasOwnProperty(row.plan_type)) {
                planCounts[row.plan_type] = parseInt(row.count, 10);
            }
        });

        const stats = {
            nodes: {
                total: parseInt(nodeResult.rows[0].total_nodes, 10),
                online: parseInt(nodeResult.rows[0].online_nodes, 10)
            },
            users: {
                total: parseInt(userResult.rows[0].total_users, 10)
            },
            codes: {
                used_by_plan: planCounts
            }
        };

        return {
            statusCode: 200,
            body: JSON.stringify({ success: true, stats }),
        };

    } catch (error) {
        console.error('Error fetching statistics:', error);
        return {
            statusCode: 500,
            body: JSON.stringify({ success: false, message: '获取统计数据时出错' }),
        };
    }
};