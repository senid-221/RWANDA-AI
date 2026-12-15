import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

type BoundaryState = { error: Error | null };
class StartupBoundary extends React.Component<React.PropsWithChildren, BoundaryState> {
  state: BoundaryState = { error: null };
  static getDerivedStateFromError(error: Error): BoundaryState { return { error }; }
  componentDidCatch(error: Error) { console.error('Rwanda AI frontend render error:', error); }
  render() {
    if (this.state.error) {
      return <main style={{minHeight:'100vh',display:'grid',placeContent:'center',padding:24,background:'#0b0918',color:'#eee9fa',fontFamily:'system-ui,sans-serif'}}>
        <section style={{maxWidth:560}}>
          <h1 style={{color:'#b99aff'}}>Rwanda AI Studio</h1>
          <p>Frontend yananiwe kwerekana interface kubera ikibazo cya JavaScript.</p>
          <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',padding:12,borderRadius:8,background:'#211b3a',color:'#f2c6c6'}}>{this.state.error.message}</pre>
          <button onClick={() => window.location.reload()} style={{padding:'10px 16px',border:0,borderRadius:6,background:'#8059d3',color:'#fff'}}>Ongera ufungure</button>
        </section>
      </main>;
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Missing #root element in index.html');
ReactDOM.createRoot(rootElement).render(
  <React.StrictMode><StartupBoundary><App /></StartupBoundary></React.StrictMode>,
);
