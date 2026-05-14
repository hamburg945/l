import { useRef, useEffect } from 'react';
import './MessageList.css';

/**
 * 从原图 URL 推导缩略图 URL
 */
function getThumbUrl(url) {
  if (!url) return '';
  const i = url.lastIndexOf('/');
  return url.substring(0, i + 1) + 'thumb_' + url.substring(i + 1);
}

/**
 * 智能时间格式化
 * - 今天：HH:mm
 * - 昨天：昨天 HH:mm
 * - 其他：YYYY-MM-DD HH:mm
 */
function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today - target) / 86400000);

  const hm = d.getHours().toString().padStart(2, '0') + ':' +
             d.getMinutes().toString().padStart(2, '0');

  if (diffDays === 0) return hm;
  if (diffDays === 1) return '昨天 ' + hm;

  const y = d.getFullYear();
  const mo = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return y + '-' + mo + '-' + day + ' ' + hm;
}

export default function MessageList({ messages, userId, onImageClick, messagesEndRef }) {
  const listRef = useRef(null);
  const userScrolledUp = useRef(false);

  // 检测用户是否手动向上滚动
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;

    const handleScroll = () => {
      // 距底部超过 100px 视为用户主动翻阅历史
      userScrolledUp.current =
        el.scrollHeight - el.scrollTop - el.clientHeight > 100;
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, []);

  // 新消息到来时：仅当用户在底部才自动滚动
  useEffect(() => {
    if (!userScrolledUp.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, messagesEndRef]);

  return (
    <div className="msg-list" ref={listRef}>
      {messages.map((msg) => {
        if (msg.type === 'system') {
          return (
            <div key={msg.id} className="msg-system">
              {msg.content}
            </div>
          );
        }

        const isSelf = msg.user_id === userId;

        return (
          <div key={msg.id} className={`msg-item ${isSelf ? 'msg-self' : 'msg-other'}`}>
            <div className="msg-nick">{msg.nickname}</div>

            {msg.type === 'image' ? (
              <img
                className="msg-img"
                src={getThumbUrl(msg.content)}
                alt="图片"
                loading="lazy"
                onClick={() => onImageClick(msg.content)}
              />
            ) : (
              <div className="msg-bubble">{msg.content}</div>
            )}

            <div className="msg-time">{formatTime(msg.created_at)}</div>
          </div>
        );
      })}
      <div ref={messagesEndRef} />
    </div>
  );
}