import { useEffect, useRef, useState, useCallback } from 'react';
import './ImageViewer.css';

/**
 * 大图预览遮罩
 * 点击背景或按 ESC 关闭
 * 支持移动端双指捏合缩放
 */
export default function ImageViewer({ src, onClose }) {
  const imgRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  // 捏合手势状态
  const pinchRef = useRef({
    initialDistance: 0,
    initialScale: 1,
    initialTranslate: { x: 0, y: 0 },
    lastTranslate: { x: 0, y: 0 },
    isPinching: false,
    dragging: false,
    dragStart: { x: 0, y: 0 }
  });

  // ESC 关闭
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  // 双指距离计算
  const getDistance = (touches) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  // 获取两个触摸点的中心
  const getCenter = (touches) => ({
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2
  });

  const handleTouchStart = useCallback((e) => {
    const p = pinchRef.current;

    if (e.touches.length === 2) {
      // 双指开始：记录初始距离和缩放值
      p.isPinching = true;
      p.initialDistance = getDistance(e.touches);
      p.initialScale = scale;
      e.preventDefault();
    } else if (e.touches.length === 1 && scale > 1) {
      // 单指拖动（仅放大后允许）
      p.dragging = true;
      p.dragStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      p.lastTranslate = { ...translate };
    }
  }, [scale, translate]);

  const handleTouchMove = useCallback((e) => {
    const p = pinchRef.current;

    if (p.isPinching && e.touches.length === 2) {
      // 缩放
      const newDist = getDistance(e.touches);
      const ratio = newDist / p.initialDistance;
      const newScale = Math.min(Math.max(p.initialScale * ratio, 0.5), 5);
      setScale(newScale);
      e.preventDefault();
    } else if (p.dragging && e.touches.length === 1 && scale > 1) {
      // 拖动
      const dx = e.touches[0].clientX - p.dragStart.x;
      const dy = e.touches[0].clientY - p.dragStart.y;
      setTranslate({
        x: p.lastTranslate.x + dx,
        y: p.lastTranslate.y + dy
      });
    }
  }, [scale]);

  const handleTouchEnd = useCallback(() => {
    const p = pinchRef.current;
    p.isPinching = false;
    p.dragging = false;

    // 缩放小于1时回弹
    if (scale < 1) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
    }
  }, [scale]);

  // 双击缩放
  const handleDoubleClick = () => {
    if (scale > 1) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
    } else {
      setScale(2.5);
    }
  };

  return (
    <div className="viewer-overlay" onClick={onClose}>
      <img
        ref={imgRef}
        className="viewer-img"
        src={src}
        alt="预览"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => { e.stopPropagation(); handleDoubleClick(); }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `scale(${scale}) translate(${translate.x / scale}px, ${translate.y / scale}px)`,
          transition: scale === 1 ? 'transform 0.3s ease' : 'none'
        }}
      />
    </div>
  );
}