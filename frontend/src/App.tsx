import { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useStore } from './utils/store';
import AuthPage from './components/AuthPage';
import WorkspacesPage from './components/WorkspacesPage';
import WorkspaceDetailPage from './components/WorkspaceDetailPage';
import DocumentEditor from './components/DocumentEditor';

export default function App() {
  const { user, loadAuth } = useStore();

  useEffect(() => { loadAuth(); }, [loadAuth]);

  if (!user) return <AuthPage />;

  return (
    <Routes>
      <Route path="/" element={<WorkspacesPage />} />
      <Route path="/workspace/:workspaceId" element={<WorkspaceDetailPage />} />
      <Route path="/doc/:docId" element={<DocumentEditor />} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}
