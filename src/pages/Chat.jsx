import { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import MessageList from '../components/MessageList';
import MessageInput from '../components/MessageInput';
import UserList from '../components/UserList';
import RoomList from '../components/RoomList';
import ImageViewer from '../components/ImageViewer';
import './Chat.css';

const MAIN_ROOM = { room: 'main', name: '群聊大厅' };

export default function Chat() {
  const navigate = useNavigate();
  const nickname = localStorage.getItem('chat_nickname');
  const token = sessionStorage.getItem('chat_token');
  const myUserId = localStorage.getItem('chat_userId');

  // ---- 状态 ----
  const [rooms, setRooms] = useState([MAIN_ROOM]);                     // 已加入的房间列表
  const [activeRoom, setActiveRoom] = useState('main');               // 当前活跃房间名
  const [messagesByRoom, setMessagesByRoom] = useState({ main: [] }); // room → messages[]
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [showSidebar, setShowSidebar] = useState(false);              // 移动端侧边栏
  const [viewerImage, setViewerImage] = useState(null);
  const [compressing, setCompressing] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [connectError, setConnectError] = useState(null);
  const [unreadRooms, setUnreadRooms] = useState(new Set());          // 未读房间

  const socketRef = useRef(null);
  const messagesEndRef = useRef(null);
  const roomsRef = useRef(rooms);      // ref 保持最新，供 socket 回调使用
  roomsRef.current = rooms;
  const activeRoomRef = useRef(activeRoom);
  activeRoomRef.current = activeRoom;

  // ---- 获取当前房间消息 ----
  const activeMessages = messagesByRoom[activeRoom] || [];

  // ---- 初始化 Socket.IO ----
  useEffect(() => {
    if (!nickname || !token || !myUserId) {
      navigate('/login', { replace: true });
      return;
    }

    const socket = io(window.location.origin, {
      auth: { nickname, token, userId: myUserId },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnecting(false);
      setReconnecting(false);
      setConnectError(null);
      socket.emit('fetch_history', { room: 'main', limit: 50 });
    });

    socket.on('disconnect', () => setReconnecting(true));
    socket.io.on('reconnect_attempt', () => setReconnecting(true));
    socket.io.on('reconnect', () => { setReconnecting(false); setConnectError(null); });
    socket.io.on('reconnect_failed', () => {
      setReconnecting(false);
      setConnectError('重连失败，请刷新页面');
    });

    // ---- 历史消息 ----
    socket.on('fetch_history', (msgs) => {
      // 使用第一条消息的 room 推断是哪个房间的历史
      const room = msgs.length > 0 ? msgs[0].room : 'main';
      setMessagesByRoom(prev => ({ ...prev, [room]: msgs }));
    });

    // ---- 新消息：按 room 分派 ----
    socket.on('new_message', (msg) => {
      const room = msg.room || 'main';
      setMessagesByRoom(prev => {
        const existing = prev[room] || [];
        if (existing.some(m => m.id === msg.id)) return prev;
        return { ...prev, [room]: [...existing, msg] };
      });
      // 如果当前不在该房间，标记未读
      if (room !== activeRoomRef.current) {
        setUnreadRooms(prev => new Set(prev).add(room));
      }
    });

    // ---- 系统消息 ----
    socket.on('system_message', (data) => {
      const room = data.room || 'main';
      const sysMsg = { id: 'sys_' + Date.now(), type: 'system', content: data.text, created_at: data.timestamp, room };
      setMessagesByRoom(prev => {
        const existing = prev[room] || [];
        return { ...prev, [room]: [...existing, sysMsg] };
      });
    });

    // ---- 在线用户列表 ----
    socket.on('user_list', (users) => setOnlineUsers(users));

    socket.on('error_message', (data) => alert(data.message));

    socket.on('connect_error', (err) => {
      setConnecting(false);
      setConnectError(err.message.includes('token')
        ? '访问 token 无效或已过期，请重新验证邀请码'
        : '连接失败: ' + err.message);
    });

    // ---- 私聊房间创建成功 ----
    socket.on('private_chat_ready', (data) => {
      setRooms(prev => {
        if (prev.some(r => r.room === data.room)) return prev;
        return [...prev, { room: data.room, name: data.name }];
      });
      // 自动拉取这个私聊房间的历史
      socket.emit('fetch_history', { room: data.room, limit: 50 });
    });

    return () => { socket.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nickname]);

  // ---- 切换房间 ----
  const handleSelectRoom = useCallback((roomObj) => {
    setActiveRoom(roomObj.room);
    // 清除未读标记
    setUnreadRooms(prev => { const next = new Set(prev); next.delete(roomObj.room); return next; });
    // 如果该房间还没加载过消息，拉取历史
    if (!messagesByRoom[roomObj.room]) {
      socketRef.current?.emit('fetch_history', { room: roomObj.room, limit: 50 });
    }
    // 手机端关闭侧边栏
    setShowSidebar(false);
  }, [messagesByRoom]);

  // ---- 点击用户 → 发起私聊 ----
  const handleUserClick = useCallback((user) => {
    const roomName = [myUserId, user.user_id].sort().join('_');
    const alreadyExists = roomsRef.current.some(r => r.room === 'private_' + roomName);
    if (alreadyExists) {
      // 已经存在，直接切换
      handleSelectRoom({ room: 'private_' + roomName, name: user.nickname });
      return;
    }
    socketRef.current?.emit('start_private_chat', { targetUserId: user.user_id });
    // 关闭移动端侧边栏
    setShowSidebar(false);
  }, [myUserId, handleSelectRoom]);

  // ---- Canvas 压缩（不变） ----
  const compressImage = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1280;
        let w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => {
          if (blob) resolve(new File([blob], file.name, { type: 'image/jpeg' }));
          else reject(new Error('压缩失败'));
        }, 'image/jpeg', 0.7);
      };
      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });

  // ---- 发送文字 ----
  const handleSendText = (text) => {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('send_message', { room: activeRoom, type: 'text', content: text });
  };

  // ---- 发送图片 ----
  const handleSendImage = async (file) => {
    if (!socketRef.current?.connected) return;
    let uploadFile = file;
    if (file.type.startsWith('image/') && file.type !== 'image/gif') {
      try { setCompressing(true); uploadFile = await compressImage(file); }
      catch (err) { console.warn('[压缩] 跳过:', err.message); }
      finally { setCompressing(false); }
    }
    const formData = new FormData();
    formData.append('image', uploadFile);
    try {
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: formData
      });
      if (res.status === 401) { alert('token 已过期，请重新登录'); handleLogout(); return; }
      if (!res.ok) { const err = await res.json(); alert('上传失败: ' + (err.error || '')); return; }
      const { url } = await res.json();
      socketRef.current.emit('send_message', { room: activeRoom, type: 'image', content: url });
    } catch (err) { alert('上传请求失败: ' + err.message); }
  };

  // ---- 退出 ----
  const handleLogout = () => {
    localStorage.removeItem('chat_nickname');
    localStorage.removeItem('chat_userId');
    sessionStorage.removeItem('chat_token');
    navigate('/login', { replace: true });
  };

  const openViewer = (url) => setViewerImage(url);
  const closeViewer = () => setViewerImage(null);

  // 当前房间标题
  const activeRoomObj = rooms.find(r => r.room === activeRoom) || MAIN_ROOM;

  return (
    <div className="chat-layout">
      {/* 顶部栏 */}
      <header className="chat-topbar">
        <button className="topbar-menu-btn" onClick={() => setShowSidebar(!showSidebar)}>
          {showSidebar ? '✕' : '☰'}
        </button>
        <span className="topbar-title">
          {activeRoomObj.room === 'main' ? '💬 群聊大厅' : '👤 ' + activeRoomObj.name}
          <span className="topbar-online"> ({onlineUsers.length}人在线)</span>
        </span>
        <div className="topbar-actions">
          <span className="topbar-nickname">{nickname}</span>
          <button className="topbar-logout-btn" onClick={handleLogout}>退出</button>
        </div>
      </header>

      <div className="chat-body">
        {/* 左侧栏：房间列表 + 在线用户（PC固定 / 手机Drawer） */}
        <div className={`sidebar ${showSidebar ? 'sidebar--show' : ''}`}>
          <RoomList
            rooms={rooms}
            activeRoom={activeRoom}
            unreadRooms={unreadRooms}
            onSelectRoom={handleSelectRoom}
          />
          <div className="sidebar-divider" />
          <UserList
            users={onlineUsers}
            myUserId={myUserId}
            visible={true}
            onUserClick={handleUserClick}
          />
        </div>
        {showSidebar && <div className="sidebar-overlay" onClick={() => setShowSidebar(false)} />}

        {/* 消息主区域 */}
        <div className="chat-main">
          {connecting && <div className="status-bar status-connecting">正在连接服务器...</div>}
          {reconnecting && <div className="status-bar status-reconnecting">连接断开，正在重连...</div>}
          {connectError && (
            <div className="status-bar status-error">
              {connectError}
              <button className="status-retry-btn" onClick={() => window.location.reload()}>刷新页面</button>
            </div>
          )}
          <MessageList
            messages={activeMessages}
            userId={myUserId}
            onImageClick={openViewer}
            messagesEndRef={messagesEndRef}
          />
          {compressing && <div className="compress-hint">压缩中...</div>}
          <MessageInput onSendText={handleSendText} onSendImage={handleSendImage} />
        </div>
      </div>

      {viewerImage && <ImageViewer src={viewerImage} onClose={closeViewer} />}
    </div>
  );
}