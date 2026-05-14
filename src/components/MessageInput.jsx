import { useState, useRef } from 'react';
import './MessageInput.css';

/**
 * 消息输入组件
 * - 文字输入框 + 发送按钮（Enter 发送）
 * - 图片选择按钮 → 触发隐藏的 file input → 调用 onSendImage(file)
 */
export default function MessageInput({ onSendText, onSendImage }) {
  const [text, setText] = useState('');
  const fileRef = useRef(null);

  const handleSend = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setText('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      onSendImage(file);
      // 重置以便重复选择同一文件
      e.target.value = '';
    }
  };

  return (
    <div className="msg-input-bar">
      <input
        className="msg-input"
        type="text"
        placeholder="输入消息..."
        maxLength={500}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      {/* 图片选择按钮 */}
      <button
        className="input-img-btn"
        title="发送图片"
        onClick={() => fileRef.current?.click()}
      >
        🖼
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
      {/* 发送按钮 */}
      <button className="input-send-btn" title="发送" onClick={handleSend}>
        ➤
      </button>
    </div>
  );
}