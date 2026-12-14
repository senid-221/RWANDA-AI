import { useEffect, useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Activity, ArrowUp, Bell, Bot, ChevronDown, ChevronRight, CircleHelp, Code2, Command, FileCode2, FileJson, Folder, GitBranch, GitCommit, Globe2, History, LayoutGrid, Menu, MessageSquare, MoreHorizontal, PanelLeftClose, Plus, Search, Settings, ShieldCheck, Sparkles, Terminal, WandSparkles, X } from 'lucide-react';

type Message = { role: 'assistant' | 'user'; text: string };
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
  const [sending, setSending] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [interactionId, setInteractionId] = useState<string | null>(null);
  useEffect(() => { fetch('/api/health').then(r => r.json()).then(data => setAiConfigured(Boolean(data.aiConfigured))).catch(() => setAiConfigured(false)); }, []);
  const fileIcon = useMemo(() => activeFile.endsWith('.json') ? <FileJson size={14}/> : <FileCode2 size={14}/>, [activeFile]);

  async function sendMessage() {
    const value = prompt.trim();
    if (!value || sending) return;
    const history = [...messages, { role: 'user' as const, text: value }];
    setMessages(history);
    setPrompt('');
    setSending(true);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.map(message => ({ role: message.role, content: message.text })), previousInteractionId: interactionId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'AI request failed.');
      setMessages(current => [...current, { role: 'assistant', text: data.reply }]);
      if (data.interactionId) setInteractionId(data.interactionId);
      setAiConfigured(true);
    } catch (error) {
      setMessages(current => [...current, { role: 'assistant', text: error instanceof Error ? error.message : 'AI ntibashije gusubiza. Ongera ugerageze.' }]);
    } finally {
      setSending(false);
    }
  }

  return <div className="studio-shell">
    <header className="topbar">
      <div className="brand"><button className="icon-btn mobile-only" onClick={() => setMobileNav(!mobileNav)} aria-label="Toggle menu"><Menu size={17}/></button><div className="brand-mark"><Sparkles size={17}/></div><span>RWANDA<span className="brand-light">.AI</span></span><span className="build-tag">STUDIO</span></div>
      <div className="top-center"><div className="branch-pill"><GitBranch size={13}/> main <ChevronDown size={12}/></div><button className="command-search"><Search size={14}/><span>Search files, commands...</span><kbd>Ctrl K</kbd></button></div>
      <div className="top-actions"><div className="collab"><span className="avatar avatar-a">R</span><span className="avatar avatar-b">A</span><span className="avatar avatar-c">+</span><small>Workspace</small></div><button className="icon-btn" title="Notifications"><Bell size={16}/></button><button className="icon-btn" title="Settings"><Settings size={16}/></button><div className="profile">RW</div></div>
    </header>
    <div className="main-layout">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="side-tabs"><button className="side-tab selected"><Folder size={14}/> Explorer</button><button className="side-tab"><Search size={14}/> Search</button><button className="side-tab"><GitBranch size={14}/> Git</button></div>
        <div className="workspace-row"><span>WORKSPACE</span><button className="tiny-btn"><Plus size={14}/></button><button className="tiny-btn"><MoreHorizontal size={15}/></button></div>
        <div className="tree">
          <div className="tree-line"><ChevronDown size={13}/><Folder size={14} className="folder-icon"/> <b>rwanda-ai</b></div>
          <button className={`file-line ${activeFile === 'main.ts' ? 'file-active' : ''}`} onClick={() => {setActiveFile('main.ts');setActiveTab('main.ts')}}><span className="indent"/><FileCode2 size={14} className="ts-icon"/> main.ts</button>
          <button className={`file-line ${activeFile === 'package.json' ? 'file-active' : ''}`} onClick={() => {setActiveFile('package.json');setActiveTab('package.json')}}><span className="indent"/><FileJson size={14} className="json-icon"/> package.json</button>
          <div className="tree-line muted"><ChevronRight size={13}/><Folder size={14}/> src</div>
          <div className="tree-line muted"><ChevronRight size={13}/><Folder size={14}/> public</div>
          <div className="tree-line muted"><FileCode2 size={14}/> vite.config.ts</div>
          <div className="tree-line muted"><FileCode2 size={14}/> README.md</div>
        </div>
        <div className="sidebar-bottom"><div className="side-bottom-title">RWANDA AI WORKSPACE</div><div className="side-bottom-links"><button><LayoutGrid size={13}/> Extensions</button><button><Globe2 size={13}/> Rwanda context</button></div><div className="connected"><span className="pulse-dot"/> Local workspace</div></div>
      </aside>
      <main className="work-area">
        <div className="editor-tabs"><div className="tab active-tab">{fileIcon}<span>{activeTab}</span><X size={12}/></div><button className="tab-plus"><Plus size={14}/></button><div className="editor-breadcrumb">src <ChevronRight size={12}/> {activeFile}</div><button className="icon-btn editor-more"><MoreHorizontal size={16}/></button></div>
        <div className="editor-wrap">
          <div className="editor-heading"><div><span className="eyebrow">PROJECT WORKSPACE</span><h1>Build something meaningful<span>.</span></h1><p>Andika igitekerezo cyawe. Rwanda AI igufashe kugihindura product.</p></div><div className="editor-status"><span className="status-dot"/> Ready</div></div>
          <div className="code-window"><div className="code-toolbar"><div className="code-lang">{fileIcon}<span>{activeFile}</span><span className="code-badge">TypeScript</span></div><div className="code-tools"><button title="AI edit"><WandSparkles size={14}/></button><button title="More"><MoreHorizontal size={15}/></button></div></div><Editor height="100%" language={activeFile.endsWith('.json') ? 'json' : 'typescript'} theme="vs-dark" value={code} onChange={v => setCode(v || '')} options={{ minimap:{enabled:false}, fontSize:13, lineHeight:22, fontFamily:"'JetBrains Mono', monospace", padding:{top:14}, scrollBeyondLastLine:false, automaticLayout:true, wordWrap:'on', roundedSelection:false, renderLineHighlight:'all', overviewRulerBorder:false, scrollbar:{verticalScrollbarSize:7,horizontalScrollbarSize:7} }}/></div>
          <div className={`terminal ${showTerminal ? 'terminal-open' : 'terminal-closed'}`}><div className="terminal-head"><div><Terminal size={14}/><span>TERMINAL</span><span className="terminal-muted">OUTPUT</span></div><div><button onClick={() => setShowTerminal(!showTerminal)}>{showTerminal ? 'Hide' : 'Show'}</button><button><MoreHorizontal size={15}/></button></div></div>{showTerminal && <div className="terminal-content"><p><span className="term-green">➜</span> <span className="term-purple">rwanda-ai</span> npm run dev</p><p className="terminal-dim">Ready for development · Connect an AI provider to enable agent execution.</p><p><span className="term-green">➜</span> <span className="terminal-cursor">_</span></p></div>}</div>
        </div>
      </main>
      <aside className="assistant-panel">
        <div className="assistant-header"><div><div className="assistant-title"><div className="ai-orb"><Bot size={16}/></div><div><b>AI Assistant</b><small>Rwanda AI · Gemini {aiConfigured ? 'Connected' : 'Setup required'}</small></div></div></div><button className="icon-btn"><History size={15}/></button></div>
        <div className="model-select"><div className="model-icon"><Sparkles size={13}/></div><div><b>AI Agent</b><small>{aiConfigured ? 'Provider connected' : 'Add server API key'}</small></div><ChevronDown size={14}/></div>
        <div className="assistant-content">
          {notice && <div className="suggestion-card"><div className="suggestion-top"><Sparkles size={14}/><span>START HERE</span><button onClick={() => setNotice(false)}><X size={13}/></button></div><p>Hitamo icyo ushaka kubaka. AI izagufasha gutegura plan, code na integrations.</p><div className="suggestion-actions"><button onClick={() => setPrompt('Mfungurire plan yo kubaka application ya Rwanda')}>Create a plan <ArrowUp size={12}/></button><button onClick={() => setNotice(false)}>Dismiss</button></div></div>}
          <div className="chat-label"><span>CONVERSATION</span><button onClick={() => { setMessages([]); setInteractionId(null); }}><Plus size={13}/> New</button></div>
          {messages.map((m,i) => <div className={`message ${m.role}`} key={i}><div className="message-avatar">{m.role === 'assistant' ? <Bot size={14}/> : 'RW'}</div><div className="message-body"><div className="message-meta">{m.role === 'assistant' ? 'Rwanda AI' : 'You'} <span>just now</span></div><p>{m.text}</p></div></div>)}
          <div className="quick-prompts"><button onClick={() => setPrompt('Explain this code in Kinyarwanda')}> <Code2 size={13}/> Explain code</button><button onClick={() => setPrompt('Help me debug my project')}> <Activity size={13}/> Debug project</button></div>
        </div>
        <div className="composer"><textarea value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={e => {if(e.key === 'Enter' && !e.shiftKey){e.preventDefault();sendMessage()}}} placeholder="Sobanura icyo ushaka kubaka..." rows={3}/><div className="composer-footer"><div><button title="Help"><CircleHelp size={14}/></button><span>Enter to send · Shift+Enter new line</span></div><button className="send-btn" onClick={sendMessage} disabled={!prompt.trim() || sending}>{sending ? '…' : <ArrowUp size={16}/>}</button></div></div>
        <div className="privacy-note"><ShieldCheck size={12}/> Google Gemini {aiConfigured ? 'connected' : 'not configured'} · Server-side key</div>
      </aside>
    </div>
    <footer className="statusbar"><div><span><GitBranch size={12}/> main</span><span><GitCommit size={12}/> 0 changes</span><span><Activity size={12}/> Workspace ready</span></div><div><span><ShieldCheck size={12}/> Secure workspace</span><span><Command size={12}/> Rwanda AI Studio</span></div></footer>
  </div>;
}
