const { query } = require('./utils/db');
const { getClientLinkFromNode } = require('./utils/3xui-api');

// Helper to create a response based on the Accept header
const createResponse = (acceptHeader, statusCode, data) => {
    if (acceptHeader && acceptHeader.includes('application/json')) {
        return {
            statusCode,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify(data),
        };
    }
    const bodyContent = data.success ? (data.subscription || '') : (data.error || 'Error');
    return {
        statusCode,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: bodyContent,
    };
};

// Helper to sleep for a given duration
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

exports.handler = async (event, context) => {
    const { uuid } = event.queryStringParameters;
    const acceptHeader = event.headers.accept;
    const logPrefix = `[SUB-GEN-FINAL]`;

    if (!uuid) {
        return createResponse(acceptHeader, 400, { success: false, error: 'Missing UUID' });
    }

    console.log(`${logPrefix} Subscription generation requested for UUID: ${uuid}.`);

    try {
        const userResult = await query('SELECT id FROM users WHERE uuid = $1', [uuid]);
        if (userResult.rows.length === 0) {
            console.error(`${logPrefix} User with UUID ${uuid} not found.`);
            return createResponse(acceptHeader, 404, { success: false, error: 'User not found.' });
        }
        console.log(`${logPrefix} User validated.`);

        const nodesResult = await query('SELECT * FROM nodes');
        let nodesToProcess = nodesResult.rows;
        if (nodesToProcess.length === 0) {
            console.warn(`${logPrefix} No active nodes found.`);
            return createResponse(acceptHeader, 200, { success: true, subscription: '' });
        }
        
        const allLinks = new Map(); // Use a Map to store links by node name to avoid duplicates
        const MAX_WAIT_MS = 8000; // Max wait time: 8 seconds
        const POLLING_INTERVAL_MS = 2000; // Poll every 2 seconds
        const startTime = Date.now();

        console.log(`${logPrefix} Starting smart polling for ${nodesToProcess.length} nodes. Max wait: ${MAX_WAIT_MS}ms.`);

        while (Date.now() - startTime < MAX_WAIT_MS) {
            if (nodesToProcess.length === 0) {
                console.log(`${logPrefix} All nodes processed successfully. Exiting poll loop early.`);
                break; // All nodes have links, exit loop
            }

            console.log(`${logPrefix} Polling attempt for ${nodesToProcess.length} remaining nodes.`);
            const promises = nodesToProcess.map(node => getClientLinkFromNode(node, uuid));
            const results = await Promise.allSettled(promises);

            const stillFailingNodes = [];
            results.forEach((result, index) => {
                const node = nodesToProcess[index];
                // getClientLinkFromNode now returns an array of links.
                if (result.status === 'fulfilled' && result.value && result.value.length > 0) {
                    console.log(`${logPrefix} ---> SUCCESS: Got ${result.value.length} link(s) from ${node.name}.`);
                    allLinks.set(node.name, result.value);
                } else {
                    // If it failed (or returned null/empty array), add it to the list for the next poll attempt
                    console.log(`${logPrefix} ---> PENDING: Still no link from ${node.name}. Will retry.`);
                    stillFailingNodes.push(node);
                }
            });

            nodesToProcess = stillFailingNodes; // Update the list of nodes to process

            // If there are still failing nodes and we have time, wait before the next poll
            if (nodesToProcess.length > 0 && (Date.now() - startTime + POLLING_INTERVAL_MS) < MAX_WAIT_MS) {
                await sleep(POLLING_INTERVAL_MS);
            }
        }

        if (nodesToProcess.length > 0) {
            console.warn(`${logPrefix} Polling finished, but ${nodesToProcess.length} nodes failed to provide a link after ${MAX_WAIT_MS}ms.`);
        } else {
            console.log(`${logPrefix} Polling finished successfully. All nodes provided a link.`);
        }

        const finalLinks = Array.from(allLinks.values()).flat();
        console.log(`${logPrefix} Total links generated: ${finalLinks.length}.`);

        const combinedLinks = finalLinks.join('\n');
        const base64Subscription = Buffer.from(combinedLinks).toString('base64');

        return createResponse(acceptHeader, 200, { success: true, subscription: base64Subscription });

    } catch (error) {
        console.error(`${logPrefix} CRITICAL outer error:`, error);
        return createResponse(acceptHeader, 500, { success: false, error: 'Internal Server Error' });
    }
};