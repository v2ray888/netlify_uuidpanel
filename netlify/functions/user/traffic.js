const db = require('../utils/db');
const api = require('../utils/3xui-api');

/**
 * Formats bytes into a human-readable string.
 * @param {number} bytes - The number of bytes.
 * @returns {string} - The formatted string (e.g., "1.23 GB").
 */
function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

exports.handler = async (event, context) => {
    const userUuid = event.queryStringParameters.uuid;

    if (!userUuid) {
        return {
            statusCode: 400,
            body: JSON.stringify({ success: false, message: 'User UUID is required.' }),
        };
    }

    try {
        // 1. 获取所有在线的节点
        const { rows: nodes } = await db.query("SELECT * FROM nodes WHERE status = 'online'");
        if (nodes.length === 0) {
            return {
                statusCode: 404,
                body: JSON.stringify({ success: false, message: 'No online nodes available to query traffic.' }),
            };
        }

        // 2. 并发查询所有节点上的用户流量
        const trafficPromises = nodes.map(node => api.getUserTraffic(node, userUuid));
        const results = await Promise.all(trafficPromises);

        // 3. 汇总流量数据
        let totalUp = 0;
        let totalDown = 0;
        let totalTraffic = 0;

        results.forEach(traffic => {
            if (traffic) {
                totalUp += traffic.up;
                totalDown += traffic.down;
                totalTraffic += traffic.total;
            }
        });
        
        const usedTraffic = totalUp + totalDown;

        return {
            statusCode: 200,
            body: JSON.stringify({
                success: true,
                used: formatBytes(usedTraffic),
                total: formatBytes(totalTraffic),
                percentage: totalTraffic > 0 ? ((usedTraffic / totalTraffic) * 100).toFixed(2) : 0,
            }),
        };

    } catch (error) {
        console.error(`[TRAFFIC-HANDLER] Error processing traffic request for UUID ${userUuid}:`, error);
        return {
            statusCode: 500,
            body: JSON.stringify({ success: false, message: 'An internal error occurred while fetching traffic data.' }),
        };
    }
};