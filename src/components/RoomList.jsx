import './RoomList.css';

/**
 * 房间列表组件
 * 展示群聊和所有已加入的私聊房间，每个房间有未读标记
 */
export default function RoomList({ rooms, activeRoom, unreadRooms, onSelectRoom }) {
  return (
    <div className="room-list-section">
      <div className="room-list-header">房间列表</div>
      <ul className="room-list-items">
        {rooms.map((r) => {
          const isActive = r.room === activeRoom;
          const hasUnread = unreadRooms.has(r.room);
          return (
            <li
              key={r.room}
              className={`room-item ${isActive ? 'room-item--active' : ''}`}
              onClick={() => onSelectRoom(r)}
            >
              <span className="room-icon">{r.room === 'main' ? '💬' : '👤'}</span>
              <span className="room-name">{r.name}</span>
              {hasUnread && <span className="room-unread-dot" />}
            </li>
          );
        })}
        {rooms.length === 0 && (
          <li className="room-list-empty">暂无房间</li>
        )}
      </ul>
    </div>
  );
}