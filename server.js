/**
 * server.js - 极简在线聊天室系统后端入口
 * 
 * 技术栈：Node.js + Express + Socket.IO + SQLite (better-sqlite3)
 * 功能：群聊 + 一对一私聊、图片上传、消息持久化、邀请码保护
 */

// ===================== 环境变量 =====================
require('dotenv').config();
const INVITE_CODE = process.env.INVITE_CODE || 'chat2024';

// ===================== 引入依赖 =====================
const http = require('http');
const express = require('express');
const { Server: SocketIOServer } = require('socket.io');
const Database = require('better-sqlite3');
const cors = require('cors');
const multer = require('multer');
const sharp = require('sharp');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');

// ===================== 创建 Express 应用和 HTTP 服务 =====================
const app = express();
const server = http.createServer(app);

// ===================== 中间件配置 =====================
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ===================== 目录初始化 =====================
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// ===================== SQLite 数据库初始化 =====================
const db = new Database(path.join(__dirname, 'chat.db'));
db.pragma('journal_mode = WAL');

// users 表：存储用户信息，id 为全局唯一 UUID
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         TEXT PRIMARY KEY,
    nickname   TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// 为 nickname 建索引，加速按昵称查用户
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_users_nickname ON users(nickname)
`);

// messages 表
db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    room      TEXT DEFAULT 'main',
    user_id   TEXT,
    nickname  TEXT,
    type      TEXT CHECK(type IN ('text', 'image')),
    content   TEXT,
    thumbnail TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_messages_room_id
  ON messages(room, id DESC)
`);

// ===================== Multer 图片上传配置 =====================
const storage = multer.diskStorage({
  destination: function (req, file, cb) { cb(null, uploadsDir); },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '_' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: function (req, file, cb) {
    const allowedMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('只允许上传图片文件（jpg/png/gif/webp/bmp）'), false);
    }
  }
});

// ===================== 在线用户追踪 =====================
// key: socket.id → { user_id, nickname }
const onlineUsers = {};

// ===================== userId → sockets 映射（支持多标签页） =====================
// key: userId → Set of socket.id
// 用于私聊时将同一用户所有标签页的 socket 加入房间
const userIdToSockets = new Map();

/**
 * 注册 socket 到 userId 映射
 */
function registerSocket(userId, socketId) {
  if (!userIdToSockets.has(userId)) {
    userIdToSockets.set(userId, new Set());
  }
  userIdToSockets.get(userId).add(socketId);
}

/**
 * 移除 socket 从 userId 映射（socket 断开时清理）
 */
function unregisterSocket(userId, socketId) {
  const sockets = userIdToSockets.get(userId);
  if (sockets) {
    sockets.delete(socketId);
    if (sockets.size === 0) {
      userIdToSockets.delete(userId);
    }
  }
}

/**
 * 检查用户是否在线（至少有一个活跃 socket）
 */
function isUserOnline(userId) {
  const sockets = userIdToSockets.get(userId);
  return sockets && sockets.size > 0;
}

/**
 * 获取用户的所有 socket 实例并执行回调
 */
function forEachUserSocket(userId, fn) {
  const sockets = userIdToSockets.get(userId);
  if (!sockets) return;
  for (const sid of sockets) {
    const sock = io.sockets.sockets.get(sid);
    if (sock) fn(sock);
  }
}

// ===================== 生成私聊房间名 =====================
// 两个 userId 排序后拼接，保证双方看到同一个房间名
function getPrivateRoomName(uid1, uid2) {
  const sorted = [uid1, uid2].sort();
  return 'private_' + sorted[0] + '_' + sorted[1];
}

// ===================== Token 管理系统 =====================
const tokenStore = new Map();
const TOKEN_EXPIRY = 24 * 60 * 60 * 1000;

function createToken(nickname, userId) {
  const token = uuidv4();
  tokenStore.set(token, { nickname, userId, createdAt: Date.now() });
  return token;
}

function validateToken(token) {
  if (!token) return false;
  const data = tokenStore.get(token);
  if (!data) return false;
  if (Date.now() - data.createdAt > TOKEN_EXPIRY) {
    tokenStore.delete(token);
    return false;
  }
  return true;
}

function getTokenData(token) {
  const data = tokenStore.get(token);
  if (!data) return null;
  if (Date.now() - data.createdAt > TOKEN_EXPIRY) {
    tokenStore.delete(token);
    return null;
  }
  return data;
}

setInterval(() => {
  const now = Date.now();
  for (const [token, data] of tokenStore) {
    if (now - data.createdAt > TOKEN_EXPIRY) tokenStore.delete(token);
  }
}, 10 * 60 * 1000);

// ===================== 获取/创建用户 =====================
function ensureUser(nickname) {
  // 先按昵称查，存在则返回已有 userId
  const existing = db.prepare('SELECT id FROM users WHERE nickname = ?').get(nickname);
  if (existing) return existing.id;

  // 不存在则创建新用户
  const id = uuidv4();
  db.prepare('INSERT INTO users (id, nickname) VALUES (?, ?)').run(id, nickname);
  return id;
}

// ===================== IP 限流 =====================
const ipFailures = new Map();
const MAX_FAILURES = 3;
const LOCK_DURATION = 60 * 1000;

function checkIpLock(ip) {
  const record = ipFailures.get(ip);
  if (!record) return null;
  if (record.lockUntil && Date.now() < record.lockUntil) {
    const remain = Math.ceil((record.lockUntil - Date.now()) / 1000);
    return '操作过于频繁，请 ' + remain + ' 秒后重试';
  }
  if (record.lockUntil && Date.now() >= record.lockUntil) {
    ipFailures.delete(ip);
  }
  return null;
}

function recordIpFailure(ip) {
  const record = ipFailures.get(ip) || { count: 0, lockUntil: null };
  record.count += 1;
  if (record.count >= MAX_FAILURES) {
    record.lockUntil = Date.now() + LOCK_DURATION;
    console.log('[安全] IP ' + ip + ' 已被锁定 ' + (LOCK_DURATION / 1000) + ' 秒');
  }
  ipFailures.set(ip, record);
}

// ===================== Socket.IO 配置 =====================
const io = new SocketIOServer(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// --- 连接认证中间件：nickname + token + userId ---
io.use(function (socket, next) {
  const nickname = socket.handshake.auth.nickname;
  const token = socket.handshake.auth.token;
  const userId = socket.handshake.auth.userId;

  if (!nickname || !nickname.trim()) {
    return next(new Error('缺少昵称'));
  }
  if (!token) {
    return next(new Error('缺少访问 token'));
  }
  if (!userId) {
    return next(new Error('缺少 userId'));
  }

  const tokenData = getTokenData(token);
  if (!tokenData) {
    return next(new Error('token 无效或已过期'));
  }

  // 将认证信息绑定到 socket.data
  socket.data.nickname = nickname.trim();
  socket.data.userId = userId;
  socket.data.token = token;

  next();
});

// ===================== Socket.IO 事件处理 =====================
io.on('connection', function (socket) {
  const nickname = socket.data.nickname;
  const userId = socket.data.userId;

  // 注册 socket 到 userIdToSockets 映射
  registerSocket(userId, socket.id);

  // 注册到在线用户列表
  onlineUsers[socket.id] = { user_id: userId, nickname: nickname };

  console.log('[连接] ' + nickname + '(' + userId.substring(0, 8) + ') socket: ' + socket.id);

  // 自动加入群聊房间
  socket.join('main');

  // ---- 广播在线用户列表 ----
  io.emit('user_list', Object.values(onlineUsers));

  // ---- 发送欢迎消息 ----
  socket.emit('system_message', {
    text: '欢迎 ' + nickname + '，你已成功加入聊天室',
    room: 'main',
    timestamp: new Date().toISOString()
  });

  // ===================== 发送消息 =====================
  socket.on('send_message', function (data) {
    const room = data.room || 'main';
    const type = data.type;
    const content = data.content;

    if (type !== 'text' && type !== 'image') {
      socket.emit('error_message', { message: '无效的消息类型' });
      return;
    }
    if (!content || (type === 'text' && !content.trim())) {
      socket.emit('error_message', { message: '消息内容不能为空' });
      return;
    }

    // 确保发送者在房间内
    socket.join(room);

    // 存入数据库
    let messageObj;
    try {
      const stmt = db.prepare(
        'INSERT INTO messages (room, user_id, nickname, type, content) VALUES (?, ?, ?, ?, ?)'
      );
      const result = stmt.run(room, userId, nickname, type, content);
      messageObj = db.prepare('SELECT * FROM messages WHERE id = ?').get(result.lastInsertRowid);
    } catch (err) {
      console.error('[数据库] 保存消息失败:', err.message);
      socket.emit('error_message', { message: '消息保存失败' });
      return;
    }

    // 向房间内所有用户广播（包括发送者自己的其他标签页）
    // io.to(room) 发送给房间内所有 socket，包括自己
    io.to(room).emit('new_message', messageObj);

    console.log('[消息] ' + nickname + ' → ' + room + ' (' + type + '): ' +
      (type === 'text' ? content.substring(0, 50) : content));
  });

  // ===================== 获取历史消息 =====================
  socket.on('fetch_history', function (data) {
    const room = data.room || 'main';
    const limit = Math.min(data.limit || 50, 200);
    const beforeId = data.beforeId;

    let history;
    try {
      if (beforeId) {
        history = db.prepare(
          'SELECT * FROM messages WHERE room = ? AND id < ? ORDER BY id DESC LIMIT ?'
        ).all(room, beforeId, limit);
      } else {
        history = db.prepare(
          'SELECT * FROM messages WHERE room = ? ORDER BY id DESC LIMIT ?'
        ).all(room, limit);
      }
    } catch (err) {
      console.error('[数据库] 查询历史消息失败:', err.message);
      socket.emit('error_message', { message: '获取历史消息失败' });
      return;
    }

    socket.emit('fetch_history', history.reverse());
  });

  // ===================== 发起一对一私聊 =====================
  socket.on('start_private_chat', function (data) {
    const targetUserId = data.targetUserId;
    const myUserId = userId;
    const myNickname = nickname;

    // 不能和自己私聊
    if (myUserId === targetUserId) {
      socket.emit('error_message', { message: '不能和自己私聊' });
      return;
    }

    // 检查目标是否在线
    if (!isUserOnline(targetUserId)) {
      socket.emit('error_message', { message: '该用户已离线' });
      return;
    }

    // 生成私聊房间名
    const roomName = getPrivateRoomName(myUserId, targetUserId);

    // 获取目标昵称
    const targetUser = db.prepare('SELECT nickname FROM users WHERE id = ?').get(targetUserId);
    const targetNickname = targetUser ? targetUser.nickname : '未知用户';

    // 将自己的所有 socket 加入房间
    forEachUserSocket(myUserId, (sock) => {
      sock.join(roomName);
    });

    // 将对方的所有 socket 加入房间
    forEachUserSocket(targetUserId, (sock) => {
      sock.join(roomName);
    });

    // 通知发起方私聊房间已创建
    socket.emit('private_chat_ready', {
      room: roomName,
      name: targetNickname,
      targetUserId: targetUserId
    });

    // 通知对方有人发起了私聊（你被拉入了房间）
    forEachUserSocket(targetUserId, (sock) => {
      sock.emit('private_chat_ready', {
        room: roomName,
        name: myNickname,
        targetUserId: myUserId
      });
    });

    console.log('[私聊] ' + myNickname + ' ↔ ' + targetNickname + ' 房间: ' + roomName);
  });

  // ===================== 断开连接 =====================
  socket.on('disconnect', function () {
    // 从 userIdToSockets 移除，检查是否完全离线
    const wasOnline = isUserOnline(userId);
    unregisterSocket(userId, socket.id);
    const stillOnline = isUserOnline(userId);

    // 从在线用户列表移除
    delete onlineUsers[socket.id];

    console.log('[断开] ' + nickname + ' socket: ' + socket.id);

    // 仅当该用户所有标签页都关闭时才广播用户离线
    if (wasOnline && !stillOnline) {
      io.emit('user_list', Object.values(onlineUsers));
      socket.broadcast.emit('system_message', {
        text: nickname + ' 离开了聊天室',
        room: 'main',
        timestamp: new Date().toISOString()
      });
    } else {
      // 仍在线的话更新列表
      io.emit('user_list', Object.values(onlineUsers));
    }
  });
});

// ===================== API 路由 =====================
function getClientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
         req.socket.remoteAddress || '';
}

function extractAuthToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7);
}

// POST /api/verify-invite
app.post('/api/verify-invite', function (req, res) {
  const { inviteCode, nickname } = req.body;
  const ip = getClientIp(req);

  const lockMsg = checkIpLock(ip);
  if (lockMsg) return res.status(429).json({ error: lockMsg });

  if (!inviteCode) return res.status(400).json({ error: '请输入邀请码' });

  if (inviteCode !== INVITE_CODE) {
    recordIpFailure(ip);
    return res.status(403).json({ error: '邀请码错误，请重试' });
  }

  ipFailures.delete(ip);

  // 获取或创建用户
  const userId = ensureUser(nickname || 'unknown');
  const token = createToken(nickname || 'unknown', userId);

  console.log('[认证] ' + nickname + ' userId: ' + userId.substring(0, 8) +
    ' token: ' + token.substring(0, 8));
  res.json({ valid: true, token: token, userId: userId });
});

// POST /api/upload
app.post('/api/upload', function (req, res, next) {
  const token = extractAuthToken(req);
  if (!token || !validateToken(token)) {
    return res.status(401).json({ error: '未授权访问，请重新验证邀请码' });
  }
  next();
}, upload.single('image'), async function (req, res) {
  try {
    if (!req.file) return res.status(400).json({ error: '请选择要上传的图片' });

    const thumbFileName = 'thumb_' + req.file.filename;
    const thumbPath = path.join(uploadsDir, thumbFileName);

    await sharp(req.file.path)
      .resize(200, 200, { fit: 'inside', withoutEnlargement: true })
      .toFile(thumbPath);

    res.json({
      url: '/uploads/' + req.file.filename,
      thumbnail: '/uploads/' + thumbFileName
    });
  } catch (err) {
    console.error('[上传] 处理失败:', err.message);
    res.status(500).json({ error: '图片处理失败' });
  }
});

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// multer 错误处理
app.use(function (err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: '文件大小不能超过 5MB' });
    }
    return res.status(400).json({ error: '上传错误: ' + err.message });
  } else if (err) {
    return res.status(400).json({ error: err.message });
  }
  next();
});

// ===================== 启动服务器 =====================
const PORT = process.env.PORT || 3000;
server.listen(PORT, function () {
  console.log('========================================');
  console.log('  大帅比服务已启动！');
  console.log('  访问地址: http://localhost:' + PORT);
  console.log('========================================');
});