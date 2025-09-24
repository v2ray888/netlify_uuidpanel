document.addEventListener('DOMContentLoaded', () => {
    console.log("--- User Page Debug ---");
    const rawUserData = sessionStorage.getItem('userData');
    console.log("Raw data from sessionStorage:", rawUserData);

    let userData;
    try {
        userData = JSON.parse(rawUserData);
        console.log("Parsed user data:", userData);
    } catch (e) {
        console.error("Failed to parse user data from sessionStorage:", e);
        userData = null;
    }

    if (!userData) {
        alert('未找到用户信息，请返回首页重新兑换。');
        window.location.href = '/index.html';
        return;
    }

    // --- 1. 填充基础信息 ---
    const planMap = {
        monthly: '包月',
        quarterly: '包季',
        yearly: '包年'
    };
    document.getElementById('plan-type').textContent = planMap[userData.plan_type] || userData.plan_type;
    document.getElementById('expiry-date').textContent = new Date(userData.expiry_time).toLocaleDateString('zh-CN');
    
    const subLinkInput = document.getElementById('sub-link');
    subLinkInput.value = userData.subscription_link;

    // --- 2. 生成二维码 ---
    const qrcodeContainer = document.getElementById('qrcode');
    qrcodeContainer.innerHTML = ''; // 清空旧的二维码
    new QRCode(qrcodeContainer, {
        text: userData.subscription_link,
        width: 150,
        height: 150,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.H
    });

    // --- 3. 复制按钮事件 ---
    document.getElementById('copy-button').addEventListener('click', () => {
        subLinkInput.select();
        document.execCommand('copy');
        alert('订阅链接已复制到剪贴板');
    });

    // --- 4. 折叠/展开使用说明 ---
    const collapsibleHeader = document.querySelector('.collapsible-header');
    if (collapsibleHeader) {
        collapsibleHeader.addEventListener('click', function() {
            this.classList.toggle('active');
            const content = this.nextElementSibling;
            if (content.style.maxHeight) {
                content.style.maxHeight = null;
            } else {
                content.style.maxHeight = content.scrollHeight + "px";
            }
        });
    }

    // --- 5. V2.0: 流量查询事件 ---
    const checkTrafficButton = document.getElementById('check-traffic-button');
    if (checkTrafficButton) {
        checkTrafficButton.addEventListener('click', () => {
            if (!userData.uuid) {
                alert('无法获取用户信息，请刷新页面或重新兑换。');
                return;
            }

            // 禁用按钮并显示加载状态
            checkTrafficButton.disabled = true;
            checkTrafficButton.textContent = '查询中...';
            document.getElementById('traffic-used').textContent = '...';
            document.getElementById('traffic-total').textContent = '...';
            document.getElementById('traffic-progress').style.width = '0%';

            fetch(`/.netlify/functions/user/traffic?uuid=${userData.uuid}`)
                .then(res => {
                    if (!res.ok) {
                        throw new Error(`服务器错误: ${res.status}`);
                    }
                    return res.json();
                })
                .then(data => {
                    if (data.success) {
                        document.getElementById('traffic-used').textContent = data.used;
                        document.getElementById('traffic-total').textContent = data.total;
                        document.getElementById('traffic-progress').style.width = `${data.percentage}%`;
                    } else {
                        alert(data.message || '查询流量失败，请稍后再试。');
                        document.getElementById('traffic-used').textContent = '查询失败';
                        document.getElementById('traffic-total').textContent = 'N/A';
                    }
                })
                .catch(err => {
                    console.error('Error fetching traffic:', err);
                    alert('查询流量时发生网络错误。');
                    document.getElementById('traffic-used').textContent = '查询失败';
                    document.getElementById('traffic-total').textContent = 'N/A';
                })
                .finally(() => {
                    checkTrafficButton.disabled = false;
                    checkTrafficButton.textContent = '刷新用量';
                });
        });
    }

    // --- 6. Logout Button ---
    const logoutButton = document.getElementById('logout-button');
    if (logoutButton) {
        logoutButton.addEventListener('click', () => {
            // Clear the user session data
            sessionStorage.removeItem('userData');
            
            // Inform the user
            alert('您已退出，将返回首页。');
            
            // Redirect to the main page to start fresh
            window.location.href = '/index.html';
        });
    }
});