import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../utils/api';
import { useStore } from '../utils/store';
import { Plus, LogOut, FolderOpen } from 'lucide-react';

interface Workspace {
  id: string;
  name: string;
  role: string;
  created_at: string;
}

export default function WorkspacesPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const navigate = useNavigate();
  const { user, logout } = useStore();

  useEffect(() => {
    api.getWorkspaces().then(setWorkspaces).catch(console.error);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const ws = await api.createWorkspace(newName.trim());
    setWorkspaces((prev) => [ws, ...prev]);
    setNewName('');
    setShowCreate(false);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-3 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-800">Workspaces</h1>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">{user?.username}</span>
          <button onClick={logout} className="text-gray-400 hover:text-gray-600"><LogOut size={18} /></button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-semibold">Your Workspaces</h2>
          <button onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition">
            <Plus size={16} /> New Workspace
          </button>
        </div>

        {showCreate && (
          <form onSubmit={handleCreate} className="mb-6 flex gap-2">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Workspace name"
              className="flex-1 px-4 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" autoFocus />
            <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm">Create</button>
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-gray-500 text-sm">Cancel</button>
          </form>
        )}

        {workspaces.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <FolderOpen size={48} className="mx-auto mb-3 opacity-50" />
            <p>No workspaces yet. Create one to get started.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {workspaces.map((ws) => (
              <button key={ws.id} onClick={() => navigate(`/workspace/${ws.id}`)}
                className="bg-white rounded-lg border border-gray-200 p-4 text-left hover:border-indigo-300 hover:shadow-sm transition">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium text-gray-800">{ws.name}</h3>
                  <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-500 rounded-full capitalize">{ws.role}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
