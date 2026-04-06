const API_BASE = '/api';

async function request(path: string, options: RequestInit = {}) {
  const token = localStorage.getItem('token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || 'Request failed');
  }
  return res.json();
}

export const api = {
  // Auth
  register: (email: string, username: string, password: string) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify({ email, username, password }) }),
  login: (email: string, password: string) => {
    const form = new URLSearchParams();
    form.append('username', email);
    form.append('password', password);
    return fetch(`${API_BASE}/auth/login`, { method: 'POST', body: form }).then(async r => {
      if (!r.ok) throw new Error('Invalid credentials');
      return r.json();
    });
  },
  me: () => request('/auth/me'),

  // Workspaces
  getWorkspaces: () => request('/workspaces'),
  createWorkspace: (name: string) => request('/workspaces', { method: 'POST', body: JSON.stringify({ name }) }),
  addMember: (wsId: string, email: string, role: string) =>
    request(`/workspaces/${wsId}/members`, { method: 'POST', body: JSON.stringify({ email, role }) }),

  // Documents
  getDocs: (wsId: string) => request(`/workspaces/${wsId}/documents`),
  createDoc: (wsId: string, title: string) =>
    request(`/workspaces/${wsId}/documents`, { method: 'POST', body: JSON.stringify({ title }) }),
  getDoc: (docId: string) => request(`/documents/${docId}`),
  updateDoc: (docId: string, data: { title?: string; content?: object }) =>
    request(`/documents/${docId}`, { method: 'PUT', body: JSON.stringify(data) }),
  getVersions: (docId: string) => request(`/documents/${docId}/versions`),
  restoreVersion: (docId: string, versionId: string) =>
    request(`/documents/${docId}/versions/${versionId}/restore`, { method: 'POST' }),

  // Comments
  getComments: (docId: string) => request(`/documents/${docId}/comments`),
  addComment: (docId: string, content: string) =>
    request(`/documents/${docId}/comments`, { method: 'POST', body: JSON.stringify({ content }) }),

  // AI
  aiAction: (docId: string, action: string, question?: string) =>
    request(`/ai/documents/${docId}`, { method: 'POST', body: JSON.stringify({ action, question: question || '' }) }),
};
