document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('redeem-form');
    const input = document.getElementById('redeem-code');
    const button = form.querySelector('button');

    // V2.0: 如果用户数据已存在，说明可能是续费操作，更新UI提示
    const existingUserData = JSON.parse(sessionStorage.getItem('userData'));
    if (existingUserData && existingUserData.uuid) {
        button.textContent = '兑换或续费';
        input.placeholder = '输入新兑换码进行续费';
    }

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const code = input.value.trim();
        if (!code) {
            alert('请输入兑换码');
            return;
        }

        button.disabled = true;
        button.textContent = '处理中...';

        // V2.0: 检查是否存在用户数据，以决定是续费还是新注册
        const userData = JSON.parse(sessionStorage.getItem('userData'));
        const payload = { code: code };
        if (userData && userData.uuid) {
            console.log('Submitting renewal for user:', userData.uuid);
            payload.uuid = userData.uuid;
        } else {
            console.log('Submitting for new user.');
        }

        fetch('/.netlify/functions/redeem', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        })
        .then(res => {
            if (!res.ok) {
                return res.json().then(errData => {
                    throw new Error(errData.message || `服务器错误: ${res.status}`);
                });
            }
            return res.json();
        })
        .then(data => {
            if (data.success) {
                // V2.0: 处理续费成功的情况
                if (data.renewal) {
                    alert(data.message); // 例如: "续费成功！新到期时间: ..."
                    // 续费后，直接跳转到用户中心以刷新显示信息
                    window.location.href = '/user.html';
                } else { // 处理新用户注册成功的情况
                    sessionStorage.setItem('userData', JSON.stringify(data.userInfo));
                    window.location.href = 'user.html';
                }
            } else {
                // 正常情况下，错误会在.catch中处理，这里作为备用
                alert(data.message || '操作失败，请检查您的兑换码。');
            }
        })
        .catch(error => {
            console.error('Redemption failed:', error);
            alert(error.message || '兑换失败，请稍后再试。');
        })
        .finally(() => {
            button.disabled = false;
            // 根据是否存在用户数据，重置按钮文本
            if (existingUserData && existingUserData.uuid) {
                button.textContent = '兑换或续费';
            } else {
                button.textContent = '立即兑换';
            }
        });
    });
});