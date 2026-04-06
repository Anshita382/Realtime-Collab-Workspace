import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../utils/api';
import { Plus, ArrowLeft, FileText, UserPlus } from 'lucide-react';

interface Doc {
  id: string;
  title: string;
  updated_at: string;
}

export default function WorkspaceDetailPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteMsg, setInviteMsg] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (workspaceId) api.getDocs(workspaceId).then(setDocs).catch(console.error);
  }, [workspaceId]);

  const createDoc = async () => {
    if (!workspaceId) return;
    const doc = await api.createDoc(workspaceId, 'Untitled Document');
    navigate(`/doc/${doc.id}`);
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId || !inviteEmail.trim()) return;
    try {
      await api.addMember(workspaceId, inviteEmail.trim(), 'editor');
      setInviteMsg('Member added!');
      setInviteEmail('');
      setTimeout(() => { setInviteMsg(''); setShowInvite(false); }, 1500);
    } catch (err: any) {
      setInviteMsg(err.message);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-3 flex items-center gap-4">
        <button onClick={() => navigate('/')} className="text-gray-400 hover:text-gray-600"><ArrowLeft size={18} /></button>
        <h1 className="text-lg font-semibold text-gray-800">Documents</h1>
        <div className="ml-auto flex gap-2">
          <button onClick={() => setShowInvite(!showInvite)}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">
            <UserPlus size={15} /> Invite
          </button>
          <button onClick={createDoc}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700">
            <Plus size={15} /> New Doc
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-6">
        {showInvite && (
          <form onSubmit={handleInvite} className="mb-6 flex gap-2 items-center">
            <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="user@email.com"
              className="flex-1 px-4 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
            <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm">Add</button>
            {inviteMsg && <span className="text-sm text-gray-500">{inviteMsg}</span>}
          </form>
        )}

        {docs.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <FileText size={48} className="mx-auto mb-3 opacity-50" />
            <p>No documents yet. Create one to start collaborating.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {docs.map((doc) => (
              <button key={doc.id} onClick={() => navigate(`/doc/${doc.id}`)}
                className="bg-white rounded-lg border border-gray-200 p-4 text-left hover:border-indigo-300 hover:shadow-sm transition">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText size={16} className="text-gray-400" />
                    <span className="font-medium text-gray-800">{doc.title}</span>
                  </div>
                  <span className="text-xs text-gray-400">{new Date(doc.updated_at).toLocaleDateString()}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
