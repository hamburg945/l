import './UserList.css';

/**
 * 在线用户列表组件
 * PC：在侧边栏下方展示
 * 点击用户可发起一对一私聊
 */
export default function UserList({ users, myUserId, visible, onClose, onUserClick }) {
  return (
    <>
      <aside className={`user-list ${visible ? 'user-list--show' : ''}`}>
        <div className="user-list-header">
          <span>在线用户 ({users.length})</span>
          <button className="user-list-close" onClick={onClose}>✕</button>
        </div>
        <ul className="user-list-items">
          {users.map((u, i) => {
            const isMe = u.user_id === myUserId;
            return (
              <li
                key={u.user_id || i}
                className={`user-list-item ${isMe ? 'user-list-item--self' : 'user-list-item--clickable'}`}
                onClick={() => !isMe && onUserClick && onUserClick(u)}
              >
                <span className="user-avatar">{u.nickname.charAt(0).toUpperCase()}</span>
                <span className="user-name">
                  {u.nickname}{isMe ? ' (我)' : ''}
                </span>
              </li>
            );
          })}
          {users.length === 0 && (
            <li className="user-list-empty">暂无在线用户</li>
          )}
        </ul>
      </aside>
      {visible && <div className="user-list-overlay" onClick={onClose} />}
    </>
  );
}