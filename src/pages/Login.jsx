import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './Login.css';

export default function Login() {
  const [nickname, setNickname] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleJoin = async () => {
    setError('');
    const trimmedNick = nickname.trim();
    if (!trimmedNick) { setError('请输入昵称'); return; }
    if (trimmedNick.length > 20) { setError('昵称不能超过20个字符'); return; }
    if (!inviteCode.trim()) { setError('请输入邀请码'); return; }

    setLoading(true);
    try {
      const res = await fetch('/api/verify-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode: inviteCode.trim(), nickname: trimmedNick })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || '邀请码错误，请重试'); setLoading(false); return; }

      sessionStorage.setItem('chat_token', data.token);
      localStorage.setItem('chat_nickname', trimmedNick);
      localStorage.setItem('chat_userId', data.userId);
      navigate('/chat', { replace: true });
    } catch (err) {
      setError('网络错误，请检查连接后重试');
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => { if (e.key === 'Enter') handleJoin(); };

  return (
    <div className="login-container">
      <div className="login-card">
        <div className="login-icon">💬</div>
        <h1 className="login-title">大帅比</h1>
        <p className="login-subtitle">输入昵称和邀请码，开始聊天</p>
        <input className="login-input" type="text" placeholder="你的昵称..." maxLength={20}
          value={nickname} onChange={(e) => setNickname(e.target.value)}
          onKeyDown={handleKeyDown} autoFocus />
        <input className="login-input" type="password" placeholder="邀请码" maxLength={50}
          value={inviteCode} onChange={(e) => setInviteCode(e.target.value)}
          onKeyDown={handleKeyDown} />
        {error && <div className="login-error">{error}</div>}
        <button className="login-btn" onClick={handleJoin} disabled={loading}>
          {loading ? '验证中...' : '进入聊天'}
        </button>
      </div>
    </div>
  );
}