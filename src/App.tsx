import { useEffect, useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import Modules from './Modules';
import { Activity, ArrowUp, Bell, Bot, ChevronDown, ChevronRight, CircleHelp, Code2, Command, FileCode2, FileJson, Folder, GitBranch, GitCommit, Globe2, History, LayoutGrid, Menu, MessageSquare, MoreHorizontal, PanelLeftClose, Plus, Search, Settings, ShieldCheck, Sparkles, Terminal, WandSparkles, X, Save } from 'lucide-react';

type Message = { role: 'assistant' | 'user'; text: string };
type Proposal = { id: string; path: string; createdAt: string };
type AuthUser = { id: string; email: string; name: string; picture?: string | null };
const starterCode = `// Murakaza neza muri Rwanda AI Studio
// Sobanura icyo ushaka kubaka, AI igufashe gutangira.

export function helloRwanda() {
  return {
    message: "Muraho Rwanda! 🇷🇼",
    language: "Kinyarwanda",
    platform: "Rwanda AI Studio",
  };
}
`;

export default function App() {
  const [code, setCode] = useState(starterCode);
  const [prompt, setPrompt] = useState('');
  const [activeFile, setActiveFile] = useState('main.ts');
  const [activeTab, setActiveTab] = useState('main.ts');
  const [showTerminal, setShowTerminal] = useState(true);
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', text: 'Muraho! Ndi Rwanda AI Assistant. Nshobora kugufasha gutegura project, kwandika code, gusobanura errors no kubaka APIs. Tubwire icyo ushaka gukora.' },
  ]);
  const [notice, setNotice] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);
  const [showModules, setShowModules] = useState(false);
  const [sending, setSending] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [databaseConfigured, setDatabaseConfigured] = useState(false);
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [workspaceId] = useState(() => {
    const key = 'rwanda-ai-workspace-id';
    const createId = () => {
      try {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
          return window.crypto.randomUUID();
        }
      } catch { /* Use the compatibility fallback below. */ }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const random = Math.random() * 16 | 0;
        return (char === 'x' ? random : (random & 0x3 | 0x8)).toString(16);
      });
    };
    try {
      const stored = window.localStorage.getItem(key);
      if (stored && /^[0-9a-f-]{36}$/i.test(stored)) return stored;
      const id = createId();
      window.localStorage.setItem(key, id);
      return id;
    } catch {
      // Private browsing or restricted storage must not prevent the app from rendering.
      return createId();
    }
  });
  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>(['main.ts', 'README.md']);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [terminalCommand, setTerminalCommand] = useState('npm run build');
  const [terminalOutput, setTerminalOutput] = useState('Isolated terminal ready when E2B_API_KEY is configured.');
  const [runningCommand, setRunningCommand] = useState(false);
  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(data => setAiConfigured(Boolean(data.aiConfigured))).catch(() => setAiConfigured(false));
    fetch('/api/auth/me').then(r => r.json()).then(data => {
      setGoogleConfigured(Boolean(data.googleConfigured));
      setDatabaseConfigured(Boolean(data.databaseConfigured));
      if (data.authenticated && data.user) setAuthUser(data.user);
    }).catch(() => {}).finally(() => setAuthLoading(false));
  }, []);
  useEffect(() => {
    if (!authUser) return;
    fetch('/api/workspace', { headers: { 'x-workspace-id': workspaceId } }).then(r => r.json()).then(data => {
      if (Array.isArray(data.files)) setWorkspaceFiles(data.files);
      if (Array.isArray(data.proposals)) setProposals(data.proposals);
    }).catch(() => {});
    fetch('/api/workspace/file?path=main.ts', { headers: { 'x-workspace-id': workspaceId } }).then(r => r.json()).then(data => { if (typeof data.content === 'string') setCode(data.content); }).catch(() => {});
  }, [workspaceId, authUser]);
  const fileIcon = useMemo(() => activeFile.endsWith('.json') ? <FileJson size={14}/> : <FileCode2 size={14}/>, [activeFile]);

  async function openWorkspaceFile(path: string) {
    const response = await fetch('/api/workspace/file?path=' + encodeURIComponent(path), { headers: { 'x-workspace-id': workspaceId } });
    const data = await response.json();
    if (!response.ok) { setMessages(current => [...current, { role: 'assistant', text: data.error || 'Could not open file.' }]); return; }
    setActiveFile(path); setActiveTab(path); setCode(data.content || '');
    setMobileNav(false);
  }

  async function createWorkspaceFile() {
    const path = window.prompt('New file path (example: src/app.ts):');
    if (!path?.trim()) return;
    const response = await fetch('/api/workspace/create', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': workspaceId }, body: JSON.stringify({ path: path.trim() }) });
    const data = await response.json();
    if (!response.ok) { window.alert(data.error || 'Could not create file.'); return; }
    setWorkspaceFiles(current => [...new Set([...current, data.path])].sort());
    await openWorkspaceFile(data.path);
  }

  async function saveWorkspaceFile() {
    const response = await fetch('/api/workspace/file', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-workspace-id': workspaceId }, body: JSON.stringify({ path: activeFile, content: code }) });
    const data = await response.json();
    if (!response.ok) { setMessages(current => [...current, { role: 'assistant', text: data.error || 'Could not save file.' }]); return; }
    setMessages(current => [...current, { role: 'assistant', text: 'Saved ' + activeFile + ' to your workspace.' }]);
  }

  async function runTerminalCommand() {
    const command = terminalCommand.trim();
    if (!command || runningCommand) return;
    setRunningCommand(true); setTerminalOutput('$ ' + command + '\nRunning in isolated E2B sandbox...');
    try {
      await saveWorkspaceFile();
      const response = await fetch('/api/workspace/run', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': workspaceId }, body: JSON.stringify({ command }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Command failed.');
      setTerminalOutput('$ ' + command + '\n' + (data.stdout || '') + (data.stderr ? '\n' + data.stderr : '') + '\nExit code: ' + data.exitCode + '\n' + data.sandbox);
    } catch (error) { setTerminalOutput('$ ' + command + '\n' + (error instanceof Error ? error.message : 'Execution failed.')); }
    finally { setRunningCommand(false); }
  }

  async function reviewProposal(proposalId: string, action: 'approve' | 'reject') {
    const response = await fetch('/api/workspace/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': workspaceId }, body: JSON.stringify({ proposalId }) });
    const data = await response.json();
    if (!response.ok) { setMessages(current => [...current, { role: 'assistant', text: data.error || 'Could not process proposal.' }]); return; }
    setProposals(current => current.filter(item => item.id !== proposalId));
    if (action === 'approve') {
      setWorkspaceFiles(current => [...new Set([...current, data.path])].sort());
      if (data.path === activeFile) setCode(data.content);
      setMessages(current => [...current, { role: 'assistant', text: 'Approved: ' + data.path + ' has been updated in this workspace.' }]);
    } else {
      setMessages(current => [...current, { role: 'assistant', text: 'Proposal rejected. No file was changed.' }]);
    }
  }

  async function sendMessage() {
    const value = prompt.trim();
    if (!value || sending) return;
    setMessages(current => [...current, { role: 'user', text: value }]);
    setPrompt('');
    setSending(true);
    try {
      const response = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-workspace-id': workspaceId },
        body: JSON.stringify({ prompt: value, previousInteractionId: interactionId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Agent request failed.');
      setMessages(current => [...current, { role: 'assistant', text: data.reply || 'Agent completed the request.' }]);
      if (data.interactionId) setInteractionId(data.interactionId);
      if (Array.isArray(data.proposals)) setProposals(data.proposals);
      setAiConfigured(true);
    } catch (error) {
      setMessages(current => [...current, { role: 'assistant', text: error instanceof Error ? error.message : 'Rwanda AI Agent ntibashije kurangiza. Ongera ugerageze.' }]);
    } finally {
      setSending(false);
    }
  }

  if (authLoading) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark"><Sparkles size={20}/></div><h1>RWANDA<span>.AI</span></h1><p>Preparing your secure workspace…</p></div></div>;
  if (!authUser) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark"><Sparkles size={20}/></div><span className="build-tag">RWANDA AI STUDIO</span><h1>Murakaza neza<span>.</span></h1><p>Injira ukoresheje konti ya Google kugira ngo ubike imishinga yawe kandi uyikoreshe aho uri hose.</p>{googleConfigured && databaseConfigured ? <a className="google-signin" href="/api/auth/google"><span className="google-g">G</span> Continue with Google</a> : <div className="auth-warning">{!googleConfigured ? 'Google OAuth ntirategurwa. Shyiraho GOOGLE_CLIENT_ID na GOOGLE_CLIENT_SECRET muri Render Environment.' : 'Google login ntirakora: shyiraho DATABASE_URL ya Neon PostgreSQL muri Render Environment, hanyuma wongere ugerageze.'}</div>}<small>Konti yawe irinzwe. Imishinga yawe ibikwa muri database yawe bwite.</small></div></div>;
  if (showModules) return <Modules onBack={() => setShowModules(false)} />;

  return <div className="studio-shell">
    <header className="topbar">
      <div className="brand"><button className="icon-btn mobile-only" onClick={() => setMobileNav(!mobileNav)} aria-label="Toggle menu"><Menu size={17}/></button><div className="brand-mark"><Sparkles size={17}/></div><span>RWANDA<span className="brand-light">.AI</span></span><span className="build-tag">STUDIO</span></div>
      <div className="top-center"><div className="branch-pill"><GitBranch size={13}/> main <ChevronDown size={12}/></div><button className="command-search" onClick={() => setShowModules(true)}><LayoutGrid size={14}/><span>All AI modules...</span><kbd>Open</kbd></button></div>
      <div className="top-actions"><div className="collab"><span className="avatar avatar-a">R</span><span className="avatar avatar-b">A</span><span className="avatar avatar-c">+</span><small>Workspace</small></div><button className="icon-btn" title="Notifications"><Bell size={16}/></button><button className="icon-btn" title="Settings"><Settings size={16}/></button><div className="profile">{authUser.name.slice(0,2).toUpperCase()}</div><button className="icon-btn" title="Sign out" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); setAuthUser(null); }}><X size={15}/></button></div>
    </header>
    <div className="main-layout">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="side-tabs"><button className="side-tab selected"><Folder size={14}/> Explorer</button><button className="side-tab"><Search size={14}/> Search</button><button className="side-tab"><GitBranch size={14}/> Git</button></div>
        <div className="workspace-row"><span>WORKSPACE</span><button className="tiny-btn" onClick={createWorkspaceFile} title="Create file"><Plus size={14}/></button><button className="tiny-btn"><MoreHorizontal size={15}/></button></div>
        <div className="tree">
          <div className="tree-line"><ChevronDown size={13}/><Folder size={14} className="folder-icon"/> <b>rwanda-ai</b></div>
          {workspaceFiles.map(path => <button key={path} className={`file-line ${activeFile === path ? 'file-active' : ''}`} onClick={() => openWorkspaceFile(path)}><span className="indent"/>{path.endsWith('.json') ? <FileJson size={14} className="json-icon"/> : <FileCode2 size={14} className="ts-icon"/>}{path}</button>)}
        </div>
        <div className="sidebar-bottom"><div className="side-bottom-title">RWANDA AI WORKSPACE</div><div className="side-bottom-links"><button onClick={() => setShowModules(true)}><LayoutGrid size={13}/> AI Modules</button><button><Globe2 size={13}/> Rwanda context</button></div><div className="connected"><span className="pulse-dot"/> Local workspace</div></div>
      </aside>
      <main className="work-area">
        <div className="editor-tabs"><div className="tab active-tab">{fileIcon}<span>{activeTab}</span><X size={12}/></div><button className="tab-plus"><Plus size={14}/></button><div className="editor-breadcrumb">src <ChevronRight size={12}/> {activeFile}</div><button className="icon-btn editor-more"><MoreHorizontal size={16}/></button></div>
        <div className="editor-wrap">
          <div className="editor-heading"><div><span className="eyebrow">PROJECT WORKSPACE</span><h1>Build something meaningful<span>.</span></h1><p>Andika igitekerezo cyawe. Rwanda AI igufashe kugihindura product.</p></div><div className="editor-status"><span className="status-dot"/> Ready</div></div>
          <div className="code-window"><div className="code-toolbar"><div className="code-lang">{fileIcon}<span>{activeFile}</span><span className="code-badge">TypeScript</span></div><div className="code-tools"><button title="Save file" onClick={saveWorkspaceFile}><Save size={14}/></button><button title="AI edit" onClick={() => setPrompt("Review and improve " + activeFile + ". Propose changes for my approval.")}><WandSparkles size={14}/></button><button title="More"><MoreHorizontal size={15}/></button></div></div><Editor height="100%" language={activeFile.endsWith('.json') ? 'json' : 'typescript'} theme="vs-dark" value={code} onChange={v => setCode(v || '')} options={{ minimap:{enabled:false}, fontSize:13, lineHeight:22, fontFamily:"'JetBrains Mono', monospace", padding:{top:14}, scrollBeyondLastLine:false, automaticLayout:true, wordWrap:'on', roundedSelection:false, renderLineHighlight:'all', overviewRulerBorder:false, scrollbar:{verticalScrollbarSize:7,horizontalScrollbarSize:7} }}/></div>
          <div className={`terminal ${showTerminal ? 'terminal-open' : 'terminal-closed'}`}><div className="terminal-head"><div><Terminal size={14}/><span>TERMINAL</span><span className="terminal-muted">E2B SANDBOX</span></div><div><button onClick={() => setShowTerminal(!showTerminal)}>{showTerminal ? 'Hide' : 'Show'}</button><button><MoreHorizontal size={15}/></button></div></div>{showTerminal && <div className="terminal-content"><pre className="terminal-output">{terminalOutput}</pre><form className="terminal-command" onSubmit={e => { e.preventDefault(); runTerminalCommand(); }}><span className="term-green">➜</span><input value={terminalCommand} onChange={e => setTerminalCommand(e.target.value)} placeholder="npm run build" aria-label="Terminal command"/><button type="submit" disabled={runningCommand}>{runningCommand ? 'Running…' : 'Run'}</button></form></div>}</div>
        </div>
      </main>
      <aside className="assistant-panel">
        <div className="assistant-header"><div><div className="assistant-title"><div className="ai-orb"><Bot size={16}/></div><div><b>AI Assistant</b><small>Rwanda AI · Gemini {aiConfigured ? 'Connected' : 'Setup required'}</small></div></div></div><button className="icon-btn"><History size={15}/></button></div>
        <div className="model-select"><div className="model-icon"><Sparkles size={13}/></div><div><b>AI Agent</b><small>{aiConfigured ? 'Provider connected' : 'Add server API key'}</small></div><ChevronDown size={14}/></div>
        <div className="assistant-content">
          {notice && <div className="suggestion-card"><div className="suggestion-top"><Sparkles size={14}/><span>START HERE</span><button onClick={() => setNotice(false)}><X size={13}/></button></div><p>Hitamo icyo ushaka kubaka. AI izagufasha gutegura plan, code na integrations.</p><div className="suggestion-actions"><button onClick={() => setPrompt('Mfungurire plan yo kubaka application ya Rwanda')}>Create a plan <ArrowUp size={12}/></button><button onClick={() => setNotice(false)}>Dismiss</button></div></div>}
          <div className="chat-label"><span>CONVERSATION</span><button onClick={() => { setMessages([]); setInteractionId(null); }}><Plus size={13}/> New</button></div>{proposals.length > 0 && <div className="proposal-list"><div className="proposal-heading"><ShieldCheck size={13}/> FILE CHANGES NEED APPROVAL</div>{proposals.map(proposal => <div className="proposal-card" key={proposal.id}><div className="proposal-path"><FileCode2 size={13}/>{proposal.path}</div><p>Gemini proposed a file change. Review and approve before it is applied.</p><div className="proposal-actions"><button onClick={() => reviewProposal(proposal.id, 'approve')}>Approve change</button><button onClick={() => reviewProposal(proposal.id, 'reject')}>Reject</button></div></div>)}</div>}
          {messages.map((m,i) => <div className={`message ${m.role}`} key={i}><div className="message-avatar">{m.role === 'assistant' ? <Bot size={14}/> : 'RW'}</div><div className="message-body"><div className="message-meta">{m.role === 'assistant' ? 'Rwanda AI' : 'You'} <span>just now</span></div><p>{m.text}</p></div></div>)}
          <div className="quick-prompts"><button onClick={() => setPrompt('Explain this code in Kinyarwanda')}> <Code2 size={13}/> Explain code</button><button onClick={() => setPrompt('Help me debug my project')}> <Activity size={13}/> Debug project</button></div>
        </div>
        <div className="composer"><textarea value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={e => {if(e.key === 'Enter' && !e.shiftKey){e.preventDefault();sendMessage()}}} placeholder="Sobanura icyo ushaka kubaka..." rows={3}/><div className="composer-footer"><div><button title="Help"><CircleHelp size={14}/></button><span>Enter to send · Shift+Enter new line</span></div><button className="send-btn" onClick={sendMessage} disabled={!prompt.trim() || sending}>{sending ? '…' : <ArrowUp size={16}/>}</button></div></div>
        <div className="privacy-note"><ShieldCheck size={12}/> Gemini {aiConfigured ? 'connected' : 'not configured'} · Approval-gated workspace</div>
      </aside>
    </div>
    <footer className="statusbar"><div><span><GitBranch size={12}/> main</span><span><GitCommit size={12}/> 0 changes</span><span><Activity size={12}/> Workspace ready</span></div><div><span><ShieldCheck size={12}/> Secure workspace</span><span><Command size={12}/> Rwanda AI Studio</span></div></footer>
  </div>;
}
