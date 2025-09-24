const { v4: uuidv4 } = require('uuid');
const db = require('./utils/db');
const { createClientOnNode, updateUserOnNode } = require('./utils/3xui-api');

function getPlanDuration(planType) {
    switch (planType) {
        case 'monthly': return 30;
        case 'quarterly': return 90;
        case 'yearly': return 365;
        default: return 0;
    }
}

exports.handler = async (event, context) => {
    console.log('[REDEEM] Function invoked.');
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    let data;
    try {
        data = JSON.parse(event.body);
    } catch (error) {
        return { statusCode: 400, body: JSON.stringify({ success: false, message: '请求格式错误 (Invalid JSON)' }) };
    }

    const { code, uuid } = data;
    console.log(`[REDEEM] Parsed data. Code: "${code}", UUID: "${uuid}"`);

    if (!code) {
        return { statusCode: 400, body: JSON.stringify({ success: false, message: '兑换码不能为空' }) };
    }

    let client;
    try {
        client = await db.getClient();
        await client.query('BEGIN');
        console.log('[REDEEM] Transaction started.');

        const codeResult = await client.query(`SELECT * FROM codes WHERE code = $1 AND status = 'unused' FOR UPDATE`, [code]);
        if (codeResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return { statusCode: 404, body: JSON.stringify({ success: false, message: '无效或已使用的兑换码' }) };
        }
        const redeemCode = codeResult.rows[0];
        const durationDays = getPlanDuration(redeemCode.plan_type);

        if (uuid) {
            // RENEWAL LOGIC
            console.log(`[REDEEM] Starting RENEWAL process for user ${uuid}`);
            const userResult = await client.query('SELECT * FROM users WHERE uuid = $1', [uuid]);
            if (userResult.rows.length === 0) {
                await client.query('ROLLBACK');
                return { statusCode: 404, body: JSON.stringify({ success: false, message: '续费失败：找不到指定的用户' }) };
            }
            const currentUser = userResult.rows[0];
            const currentExpiry = new Date(currentUser.expiry_time);
            const newExpiryTime = new Date(currentExpiry.setDate(currentExpiry.getDate() + durationDays));

            await client.query('UPDATE users SET expiry_time = $1 WHERE uuid = $2', [newExpiryTime, uuid]);
            await client.query(`UPDATE codes SET status = 'used', used_by = $1, expiry_time = $2 WHERE id = $3`, [uuid, newExpiryTime, redeemCode.id]);
            
            const nodesResult = await client.query('SELECT * FROM nodes');
            if (nodesResult.rows.length > 0) {
                const updatePromises = nodesResult.rows.map(node => 
                    updateUserOnNode(node, uuid, newExpiryTime.getTime())
                );
                await Promise.all(updatePromises);
            }

            await client.query('COMMIT');
            const userInfo = {
                uuid: currentUser.uuid,
                plan_type: currentUser.plan_type,
                expiry_time: newExpiryTime.getTime(),
                subscription_link: currentUser.subscription_link
            };
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    renewal: true,
                    message: `续费成功！新到期时间: ${newExpiryTime.toLocaleDateString('zh-CN')}`,
                    userInfo
                })
            };

        } else {
            // NEW USER REGISTRATION LOGIC
            console.log('[REDEEM] Starting NEW USER registration process.');
            const newExpiryTime = new Date();
            newExpiryTime.setDate(newExpiryTime.getDate() + durationDays);

            const newUser = {
                id: uuidv4(),
                email: `${redeemCode.code}-${redeemCode.plan_type}`,
                totalGB: 0,
                expiryTime: newExpiryTime.getTime(),
                limitIp: 0,
                enable: true,
                flow: "", tgId: "", subId: Math.random().toString(36).substring(2, 18), reset: 0
            };
            console.log(`[REDEEM] New user UUID: ${newUser.id}`);

            const nodesResult = await client.query('SELECT * FROM nodes');
            if (nodesResult.rows.length > 0) {
                console.log(`[REDEEM] Found ${nodesResult.rows.length} nodes to create user on.`);
                const creationPromises = nodesResult.rows.map(node => createClientOnNode(node, newUser));
                const results = await Promise.allSettled(creationPromises);
                
                const successfulCreations = results.filter(r => r.status === 'fulfilled' && r.value).length;
                if (successfulCreations === 0) {
                    throw new Error(`无法在任何节点上创建用户。`);
                }
                console.log(`[REDEEM] Successfully created user on ${successfulCreations} nodes.`);
            }

            await client.query(`UPDATE codes SET status = 'used', used_by = $1, expiry_time = $2 WHERE id = $3`, [newUser.id, newExpiryTime, redeemCode.id]);
            const subscriptionLink = `${process.env.URL || 'http://localhost:8888'}/.netlify/functions/subscription?uuid=${newUser.id}`;
            await client.query('INSERT INTO users (uuid, plan_type, expiry_time, subscription_link) VALUES ($1, $2, $3, $4)', [newUser.id, redeemCode.plan_type, newExpiryTime, subscriptionLink]);
            
            await client.query('COMMIT');
            console.log(`[REDEEM] New user ${newUser.id} created and transaction committed.`);

            const userInfo = {
                uuid: newUser.id,
                plan_type: redeemCode.plan_type,
                expiry_time: newExpiryTime.getTime(),
                subscription_link: subscriptionLink
            };

            return {
                statusCode: 200,
                body: JSON.stringify({ success: true, userInfo })
            };
        }
    } catch (error) {
        if (client) {
            await client.query('ROLLBACK').catch(err => console.error('[REDEEM] Failed to rollback transaction:', err));
        }
        console.error('[REDEEM] An error occurred in handler:', error);
        return {
            statusCode: 500,
            body: JSON.stringify({ success: false, message: `服务器内部错误: ${error.message}` })
        };
    } finally {
        if (client) {
            client.release();
            console.log('[REDEEM] Database client released.');
        }
    }
};