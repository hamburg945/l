import { Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Chat from './pages/Chat';

function ProtectedRoute({ children }) {
  const nickname = localStorage.getItem('chat_nickname');
  const token = sessionStorage.getItem('chat_token');
  const userId = localStorage.getItem('chat_userId');
  if (!nickname || !token || !userId) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/chat" element={
        <ProtectedRoute><Chat /></ProtectedRoute>
      } />
      <Route path="*" element={<Navigate to="/chat" replace />} />
    </Routes>
  );
}