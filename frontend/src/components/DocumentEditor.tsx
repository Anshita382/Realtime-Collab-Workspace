import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import { api } from '../utils/api';
import { useStore } from '../utils/store';
import { useCollabSocket } from '../hooks/useCollabSocket';
import {
  ArrowLeft, Bold, Italic, Strikethrough, Code, List, ListOrdered,
  Heading1, Heading2, Quote, Highlighter, CheckSquare,
  MessageSquare, History, Sparkles, Users, Wifi, WifiOff, X,
} from 'lucide-react';

type Panel = 'none' | 'comments' | 'versions' | 'ai';

export default function DocumentEditor() {
  const { docId } = useParams<{ docId: string }>();
  const navigate = useNavigate();
  const user = useStore((s) => s.user);
  const [title, setTitle] = useState('');
  const [panel, setPanel] = useState<Panel>('none');
  const [comments, setComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState('');
  const [versions, setVersions] = useState<any[]>([]);
  const [aiResult, setAiResult] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const isRemoteUpdate = useRef(false);
  const debounceTimer = useRef<ReturnType<typeof setTimeout>>();

  const editor = useEditor({
    extensions: [
      StarterKit,
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: 'Start writing...' }),
    ],
    content: '',
    onUpdate: ({ editor }) => {
      if (isRemoteUpdate.current) return;
      const content = editor.getJSON();
      // Debounced send to WebSocket
      clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        send({ type: 'doc:update', content, title });
      }, 300);
    },
  });

  // WebSocket
  const handleMessage = useCallback((msg: any) => {
    if (msg.type === 'doc:sync') {
      isRemoteUpdate.current = true;
      editor?.commands.setContent(msg.content || { type: 'doc', content: [] });
      setTitle(msg.title || 'Untitled');
      isRemoteUpdate.current = false;
    } else if (msg.type === 'doc:updated' && msg.userId !== user?.id) {
      isRemoteUpdate.current = true;
      // Preserve cursor position
      const { from, to } = editor?.state.selection || { from: 0, to: 0 };
      editor?.commands.setContent(msg.content || {});
      try { editor?.commands.setTextSelection({ from, to }); } catch {}
      if (msg.title) setTitle(msg.title);
      isRemoteUpdate.current = false;
    }
  }, [editor, user?.id]);

  const { send, activeUsers, connected } = useCollabSocket(docId, handleMessage);

  // Load doc on mount
  useEffect(() => {
    if (!docId) return;
    api.getDoc(docId).then((doc) => {
      setTitle(doc.title);
      if (editor) {
        isRemoteUpdate.current = true;
        editor.commands.setContent(doc.content || { type: 'doc', content: [] });
        isRemoteUpdate.current = false;
      }
    }).catch(console.error);
  }, [docId, editor]);

  // Title save
  const handleTitleChange = (newTitle: string) => {
    setTitle(newTitle);
    clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      send({ type: 'doc:update', content: editor?.getJSON(), title: newTitle });
    }, 500);
  };

  // Panels
  const togglePanel = (p: Panel) => {
    if (panel === p) { setPanel('none'); return; }
    setPanel(p);
    if (p === 'comments' && docId) api.getComments(docId).then(setComments);
    if (p === 'versions' && docId) api.getVersions(docId).then(setVersions);
    if (p === 'ai') setAiResult('');
  };

  const addComment = async () => {
    if (!docId || !newComment.trim()) return;
    const c = await api.addComment(docId, newComment.trim());
    setComments((prev) => [...prev, c]);
    setNewComment('');
  };

  const restoreVersion = async (versionId: string) => {
    if (!docId) return;
    const doc = await api.restoreVersion(docId, versionId);
    isRemoteUpdate.current = true;
    editor?.commands.setContent(doc.content);
    setTitle(doc.title);
    isRemoteUpdate.current = false;
    send({ type: 'doc:update', content: doc.content, title: doc.title });
    api.getVersions(docId).then(setVersions);
  };

  const runAI = async (action: string) => {
    if (!docId) return;
    setAiLoading(true);
    try {
      const res = await api.aiAction(docId, action, aiQuestion);
      setAiResult(res.result);
    } catch (err: any) {
      setAiResult('Error: ' + err.message);
    } finally {
      setAiLoading(false);
    }
  };

  if (!editor) return null;

  const ToolBtn = ({ onClick, active, children }: { onClick: () => void; active?: boolean; children: React.ReactNode }) => (
    <button onClick={onClick} className={`p-1.5 rounded hover:bg-gray-100 transition ${active ? 'bg-indigo-100 text-indigo-600' : 'text-gray-500'}`}>
      {children}
    </button>
  );

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Header */}
      <header className="border-b border-gray-200 px-4 py-2 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-gray-400 hover:text-gray-600"><ArrowLeft size={18} /></button>
        <input value={title} onChange={(e) => handleTitleChange(e.target.value)}
          className="text-lg font-semibold outline-none flex-1 bg-transparent" placeholder="Untitled" />

        {/* Status */}
        <div className="flex items-center gap-2 text-xs text-gray-400">
          {connected ? <Wifi size={14} className="text-green-500" /> : <WifiOff size={14} className="text-red-400" />}
          <div className="flex items-center gap-1"><Users size={14} /> {activeUsers.length}</div>
        </div>

        {/* Active user avatars */}
        <div className="flex -space-x-2">
          {activeUsers.map((u, i) => (
            <div key={u.userId} title={u.username}
              className="w-7 h-7 rounded-full border-2 border-white flex items-center justify-center text-xs font-medium text-white"
              style={{ backgroundColor: ['#6366f1', '#ec4899', '#f59e0b', '#10b981'][i % 4] }}>
              {u.username[0]?.toUpperCase()}
            </div>
          ))}
        </div>

        {/* Panel toggles */}
        <div className="flex gap-1 ml-2">
          <ToolBtn onClick={() => togglePanel('comments')} active={panel === 'comments'}><MessageSquare size={16} /></ToolBtn>
          <ToolBtn onClick={() => togglePanel('versions')} active={panel === 'versions'}><History size={16} /></ToolBtn>
          <ToolBtn onClick={() => togglePanel('ai')} active={panel === 'ai'}><Sparkles size={16} /></ToolBtn>
        </div>
      </header>

      {/* Toolbar */}
      <div className="border-b border-gray-100 px-4 py-1.5 flex items-center gap-0.5 flex-wrap">
        <ToolBtn onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} active={editor.isActive('heading', { level: 1 })}><Heading1 size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={editor.isActive('heading', { level: 2 })}><Heading2 size={16} /></ToolBtn>
        <div className="w-px h-5 bg-gray-200 mx-1" />
        <ToolBtn onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')}><Bold size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')}><Italic size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')}><Strikethrough size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleCode().run()} active={editor.isActive('code')}><Code size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleHighlight().run()} active={editor.isActive('highlight')}><Highlighter size={16} /></ToolBtn>
        <div className="w-px h-5 bg-gray-200 mx-1" />
        <ToolBtn onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')}><List size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')}><ListOrdered size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleTaskList().run()} active={editor.isActive('taskList')}><CheckSquare size={16} /></ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive('blockquote')}><Quote size={16} /></ToolBtn>
      </div>

      {/* Main area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Editor */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto py-6">
            <EditorContent editor={editor} />
          </div>
        </div>

        {/* Side panel */}
        {panel !== 'none' && (
          <div className="w-80 border-l border-gray-200 bg-gray-50 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
              <h3 className="font-semibold text-sm capitalize">{panel === 'ai' ? 'AI Assistant' : panel}</h3>
              <button onClick={() => setPanel('none')} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {/* Comments panel */}
              {panel === 'comments' && (
                <div className="space-y-3">
                  {comments.map((c) => (
                    <div key={c.id} className="bg-white rounded-lg p-3 shadow-sm">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-medium text-indigo-600">{c.username}</span>
                        <span className="text-xs text-gray-400">{new Date(c.created_at).toLocaleString()}</span>
                      </div>
                      <p className="text-sm text-gray-700">{c.content}</p>
                    </div>
                  ))}
                  {comments.length === 0 && <p className="text-sm text-gray-400">No comments yet.</p>}
                  <div className="flex gap-2 mt-4">
                    <input value={newComment} onChange={(e) => setNewComment(e.target.value)} placeholder="Add a comment..."
                      onKeyDown={(e) => e.key === 'Enter' && addComment()}
                      className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
                    <button onClick={addComment} className="px-3 py-2 bg-indigo-600 text-white rounded-lg text-sm">Post</button>
                  </div>
                </div>
              )}

              {/* Versions panel */}
              {panel === 'versions' && (
                <div className="space-y-2">
                  {versions.map((v) => (
                    <div key={v.id} className="bg-white rounded-lg p-3 shadow-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">v{v.version_number}</span>
                        <button onClick={() => restoreVersion(v.id)} className="text-xs text-indigo-600 hover:underline">Restore</button>
                      </div>
                      <p className="text-xs text-gray-400 mt-1">{new Date(v.created_at).toLocaleString()}</p>
                    </div>
                  ))}
                  {versions.length === 0 && <p className="text-sm text-gray-400">No version history yet. Versions are saved when edits are made via the API.</p>}
                </div>
              )}

              {/* AI panel */}
              {panel === 'ai' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => runAI('summarize')} disabled={aiLoading}
                      className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50">
                      Summarize
                    </button>
                    <button onClick={() => runAI('action_items')} disabled={aiLoading}
                      className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50">
                      Action Items
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input value={aiQuestion} onChange={(e) => setAiQuestion(e.target.value)} placeholder="Ask about this doc..."
                      onKeyDown={(e) => e.key === 'Enter' && runAI('ask')}
                      className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
                    <button onClick={() => runAI('ask')} disabled={aiLoading || !aiQuestion}
                      className="px-3 py-2 bg-indigo-600 text-white rounded-lg text-sm disabled:opacity-50">Ask</button>
                  </div>
                  {aiLoading && <p className="text-sm text-gray-400 animate-pulse">Thinking...</p>}
                  {aiResult && (
                    <div className="bg-white rounded-lg p-3 shadow-sm">
                      <p className="text-sm text-gray-700 whitespace-pre-wrap">{aiResult}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
