import { useEffect, useState } from 'react';
import { ArrowLeft, Brain, Bot, Clapperboard, ShoppingCart, Headphones, BookOpen, Upload, Send, Plus, Trash2, Play, Download, Sparkles, LoaderCircle } from 'lucide-react';

type ModuleKey = 'mindmates' | 'glimmer' | 'batchclip' | 'cart' | 'tts' | 'epub';
const modules: Array<{id:ModuleKey;title:string;subtitle:string;detail:string;icon:typeof Brain}> = [
  {id:'mindmates',title:'MindMates',subtitle:'AI emotional companion',detail:'Ibiganiro byubaka, memory y’ikiganiro n’ubufasha bwitonze.',icon:Brain},
  {id:'glimmer',title:'Glimmer',subtitle:'AI agent & task planning',detail:'Tegura tasks mu ntambwe, usuzume ibikorwa mbere yo kubyemeza.',icon:Bot},
  {id:'batchclip',title:'BatchClip',subtitle:'Video asset workspace',detail:'Ohereza videos, uzibike kandi ucunge assets zawe.',icon:Clapperboard},
  {id:'cart',title:'CartService',subtitle:'Shopping cart API',detail:'Kora cart, ongeramo products, hindura quantities kandi ubone total.',icon:ShoppingCart},
  {id:'tts',title:'NovelTTS',subtitle:'Text to speech',detail:'Hindura inyandiko amajwi ukoresheje GLM-TTS.',icon:Headphones},
  {id:'epub',title:'EPUB Tools',subtitle:'eBook converter',detail:'Soma EPUB, ukuremo text kandi uyigabanyemo chapters.',icon:BookOpen},
];

export default function Modules({onBack}:{onBack:()=>void}) {
  const [active,setActive]=useState<ModuleKey|null>(null);
  const [status,setStatus]=useState<Record<string,boolean>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState('');
  const [prompt,setPrompt]=useState('');
  const [chat,setChat]=useState<Array<{role:string;text:string}>>([]);
  const [cartId,setCartId]=useState('');
  const [cart,setCart]=useState<any>(null);
  const [productId,setProductId]=useState('');
  const [price,setPrice]=useState('1000');
  const [quantity,setQuantity]=useState('1');
  const [text,setText]=useState('');
  const [voice,setVoice]=useState('female');
  const [file,setFile]=useState<File|null>(null);
  const [assets,setAssets]=useState<any[]>([]);
  const [epubFile,setEpubFile]=useState<File|null>(null);
  const [knowledgeTitle,setKnowledgeTitle]=useState('');
  const [knowledgeText,setKnowledgeText]=useState('');
  const [knowledgeFile,setKnowledgeFile]=useState<File|null>(null);
  const [knowledgeDocs,setKnowledgeDocs]=useState<any[]>([]);

  useEffect(()=>{fetch('/api/modules/status').then(r=>r.json()).then(d=>setStatus(d.modules||{})).catch(()=>{});},[]);
  useEffect(()=>{if(active==='batchclip') loadAssets(); if(active==='cart'){if(cartId)loadCart(cartId);else fetch('/api/modules/cart').then(r=>r.json()).then(d=>{const first=d.carts?.[0];if(first?.id){setCartId(first.id);loadCart(first.id)}}).catch(()=>{})}},[active]);
  useEffect(()=>{if(active==='mindmates'||active==='glimmer'){fetch('/api/modules/'+active+'/history').then(r=>r.json()).then(d=>{if(Array.isArray(d.messages))setChat(d.messages.map((m:any)=>({role:m.role,text:m.content}))) }).catch(()=>{});} if(active==='mindmates')loadKnowledge();},[active]);
  async function call(path:string, options:RequestInit={}) {
    const r=await fetch(path,options); const ct=r.headers.get('content-type')||'';
    if(!r.ok) {const d=ct.includes('json')?await r.json():{error:await r.text()};throw new Error(d.error||d.message||'Request failed');}
    return ct.includes('json')?r.json():r;
  }
  async function ask(kind:'mindmates'|'glimmer') {
    if(!prompt.trim()||busy)return; const q=prompt.trim();setPrompt('');setChat(v=>[...v,{role:'user',text:q}]);setBusy(true);setError('');
    try {const d=await call('/api/modules/'+kind+'/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q})});setChat(v=>[...v,{role:'assistant',text:d.reply||'Byarangiye.'}]);}
    catch(e){setError(e instanceof Error?e.message:'Request failed');}finally{setBusy(false);}
  }
  async function loadKnowledge(){try{const d=await call('/api/modules/mindmates/knowledge');setKnowledgeDocs(d.documents||[])}catch(e){setError((e as Error).message)}}
  async function addKnowledge(){if(!knowledgeTitle.trim()||!knowledgeText.trim()||busy)return;setBusy(true);setError('');try{await call('/api/modules/mindmates/knowledge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:knowledgeTitle,content:knowledgeText})});setKnowledgeTitle('');setKnowledgeText('');await loadKnowledge();setResult('Knowledge document yongewemo. MindMates izajya iyifashisha iyo ibonye ko ijyanye n’ikibazo.')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function uploadKnowledgeFile(){if(!knowledgeFile||busy)return;setBusy(true);setError('');try{const form=new FormData();form.append('file',knowledgeFile);const d=await call('/api/modules/mindmates/knowledge/upload',{method:'POST',body:form});setKnowledgeFile(null);await loadKnowledge();setResult('Inyandiko yongewemo: '+d.filename+' ('+d.chunks+' chunks).')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function removeKnowledge(id:string){try{await call('/api/modules/mindmates/knowledge/'+id,{method:'DELETE'});await loadKnowledge()}catch(e){setError((e as Error).message)}}
  async function createCart(){setBusy(true);setError('');try{const d=await call('/api/modules/cart',{method:'POST'});setCartId(d.id);setCart(d);}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function loadCart(id:string){try{const d=await call('/api/modules/cart/'+id);setCart(d)}catch(e){setError((e as Error).message)}}
  async function addItem(){if(!cartId)return;setBusy(true);try{const d=await call('/api/modules/cart/'+cartId+'/items',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({productId,unitPrice:Number(price),quantity:Number(quantity)})});setCart(d);setProductId('')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function deleteItem(id:string){try{setCart(await call('/api/modules/cart/'+cartId+'/items/'+id,{method:'DELETE'}))}catch(e){setError((e as Error).message)}}
  async function updateQuantity(id:string,quantity:number){try{setCart(await call('/api/modules/cart/'+cartId+'/items/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({quantity})}))}catch(e){setError((e as Error).message)}}
  async function clearCart(){try{await call('/api/modules/cart/'+cartId+'/clear',{method:'POST'});setCartId('');setCart(null)}catch(e){setError((e as Error).message)}}
  async function loadAssets(){try{const d=await call('/api/modules/batchclip/assets');setAssets(d.assets||[])}catch(e){setError((e as Error).message)}}
  async function processAsset(id:string){setBusy(true);setError('');try{const d=await call('/api/modules/batchclip/'+id+'/process',{method:'POST'});setResult(d.output||'Processing completed.');await loadAssets()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function uploadAsset(){if(!file)return;setBusy(true);setError('');try{const f=new FormData();f.append('file',file);const d=await call('/api/modules/batchclip/upload',{method:'POST',body:f});setResult('Uploaded: '+d.asset.filename);setFile(null);await loadAssets()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function makeAudio(){setBusy(true);setError('');try{const r=await fetch('/api/modules/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voice})});if(!r.ok){const d=await r.json();throw new Error(d.error||'TTS failed')}const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='rwanda-ai-audio.wav';a.click();URL.revokeObjectURL(url);setResult('Audio yateguwe kandi yakuweho.')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  async function convertEpub(){if(!epubFile)return;setBusy(true);setError('');try{const base64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(new Error('Could not read EPUB'));reader.readAsDataURL(epubFile)});const d=await call('/api/modules/epub/convert',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filename:epubFile.name,data:base64})});setResult(d.text||'No text extracted');}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  const activeModule=modules.find(m=>m.id===active);
  return <section className="modules-shell">
    <header className="modules-top"><button className="module-back" onClick={active?()=>{setActive(null);setError('');setResult('')}:onBack}><ArrowLeft size={16}/> {active?'All modules':'Back to Studio'}</button><div className="modules-brand"><Sparkles size={16}/> RWANDA AI <span>INTEGRATED WORKSPACE</span></div><span className="module-count">6 MODULES</span></header>
    {!active?<><div className="modules-intro"><span className="eyebrow">ONE PLATFORM · SHARED ACCOUNT</span><h1>Rwanda AI <em>Modules</em></h1><p>Ibikoresho bya HelloQoder byahurijwe muri workspace imwe. Hitamo module ushaka gukoresha.</p></div><div className="module-grid">{modules.map(m=>{const Icon=m.icon;return <button className="module-card" key={m.id} onClick={()=>{setActive(m.id);setError('');setResult('');setChat([])}}><div className="module-icon"><Icon size={22}/></div><div className="module-card-title">{m.title}<span>{status[m.id]?'API ready':'Module'}</span></div><small>{m.subtitle}</small><p>{m.detail}</p><b>Open module <span>↗</span></b></button>})}</div><div className="modules-note">Modules zisangiye Google account na Neon database. Services zisaba provider keys cyangwa media runtimes zizerekana neza niba ziteguye.</div></>
    :<><div className="module-work-title"><div className="module-icon large">{activeModule&&<activeModule.icon size={24}/>}</div><div><span className="eyebrow">RWANDA AI MODULE</span><h1>{activeModule?.title}</h1><p>{activeModule?.detail}</p></div></div>
      {error&&<div className="module-error">{error}</div>}{result&&<div className="module-result"><pre>{result}</pre></div>}
      {active==='mindmates'&&<div className="module-form-card"><h3>MindMates · Knowledge Base (RAG)</h3><p>Ongeramo inyandiko zizewe cyangwa amabwiriza. Zibikwa kuri konti yawe muri Neon kandi MindMates izishakamo amakuru ajyanye n’ikibazo cyawe.</p><div className="module-fields"><input value={knowledgeTitle} onChange={e=>setKnowledgeTitle(e.target.value)} placeholder="Izina ry'inyandiko / source"/></div><textarea className="module-textarea" value={knowledgeText} onChange={e=>setKnowledgeText(e.target.value)} placeholder="Shyiramo inyandiko (max 100,000 characters)..." rows={6}/><div className="module-upload"><input type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" onChange={e=>setKnowledgeFile(e.target.files?.[0]||null)}/><button className="module-primary" onClick={uploadKnowledgeFile} disabled={busy||!knowledgeFile}><Upload size={15}/> Upload PDF / DOCX / TXT</button></div><small>PDF, DOCX cyangwa TXT; max 12 MB. Scanned PDFs zisaba OCR mbere.</small><button className="module-primary" onClick={addKnowledge} disabled={busy||!knowledgeTitle.trim()||!knowledgeText.trim()}><Plus size={15}/> Add to knowledge base</button>{knowledgeDocs.map((doc:any)=><div className="cart-item" key={doc.id}><span>{doc.title}</span><small>{doc.chunks} chunks</small><button onClick={()=>removeKnowledge(doc.id)} aria-label="Delete knowledge document"><Trash2 size={14}/></button></div>)}</div>}
      {(active==='mindmates'||active==='glimmer')&&<div className="module-chat"><div className="module-chat-history">{chat.length===0?<p className="module-empty">{active==='mindmates'?'Tangira ikiganiro. MindMates izagusubiza mu rurimi ukoresha.':'Sobanura task. Glimmer izakora plan y’intambwe n’ibikorwa bisaba confirmation.'}</p>:chat.map((m,i)=><div className={'module-bubble '+m.role} key={i}><b>{m.role==='user'?'Wowe':active==='mindmates'?'MindMates':'Glimmer'}</b><p>{m.text}</p></div>)}</div><div className="module-chat-compose"><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Andika ubutumwa hano..." rows={3}/><button onClick={()=>ask(active)} disabled={busy||!prompt.trim()}>{busy?<LoaderCircle className="spin" size={16}/>:<Send size={16}/>} Send</button></div></div>}
      {active==='cart'&&<div className="module-form-card"><h3>Shopping cart</h3>{!cartId?<button className="module-primary" onClick={createCart} disabled={busy}><Plus size={15}/> Create cart</button>:<><div className="cart-summary"><b>Cart</b><span>{cart?.items?.length||0} products</span><strong>{cart?.total||'0.00'} FRW</strong><button onClick={clearCart} disabled={!cart?.items?.length}>Clear</button></div><div className="module-fields"><input value={productId} onChange={e=>setProductId(e.target.value)} placeholder="Product ID"/><input type="number" value={price} onChange={e=>setPrice(e.target.value)} placeholder="Unit price"/><input type="number" min="1" value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="Quantity"/><button className="module-primary" onClick={addItem} disabled={busy||!productId.trim()}><Plus size={15}/> Add item</button></div>{(cart?.items||[]).map((it:any)=><div className="cart-item" key={it.id}><span>{it.product_id}</span><span><button onClick={()=>updateQuantity(it.id,Math.max(1,it.quantity-1))}>−</button> {it.quantity} <button onClick={()=>updateQuantity(it.id,Math.min(999,it.quantity+1))}>+</button> × {it.unit_price}</span><b>{it.total}</b><button onClick={()=>deleteItem(it.id)} aria-label="Remove item"><Trash2 size={14}/></button></div>)}</>}</div>}
      {active==='batchclip'&&<div className="module-form-card"><h3>Video assets</h3><p>Upload ya video zibikwa muri temporary server storage; processing ikenera FFmpeg.</p><div className="module-upload"><input type="file" accept="video/*" onChange={e=>setFile(e.target.files?.[0]||null)}/><button className="module-primary" onClick={uploadAsset} disabled={busy||!file}><Upload size={15}/> Upload video</button></div>{assets.map((a:any)=><div className="cart-item" key={a.id}><span>{a.filename}</span><small>{Math.round(a.size/1024/1024*10)/10} MB</small><span>{a.status}</span>{a.status!=='processed'&&<button onClick={()=>processAsset(a.id)} disabled={busy}>Process</button>}</div>)}</div>}
      {active==='tts'&&<div className="module-form-card"><h3>NovelTTS · GLM-TTS</h3><textarea className="module-textarea" value={text} onChange={e=>setText(e.target.value)} placeholder="Andika cyangwa shyiramo igice cy'igitabo ushaka guhindura amajwi..." rows={8}/><div className="module-fields"><select value={voice} onChange={e=>setVoice(e.target.value)}><option value="female">Female voice</option><option value="male">Male voice</option></select><button className="module-primary" onClick={makeAudio} disabled={busy||!text.trim()}><Play size={15}/> Generate audio</button></div></div>}
      {active==='epub'&&<div className="module-form-card"><h3>EPUB converter</h3><p>Fungura EPUB, ukuremo inyandiko kandi uyigabanyemo ibice.</p><input type="file" accept=".epub,application/epub+zip" onChange={e=>setEpubFile(e.target.files?.[0]||null)}/><button className="module-primary" onClick={convertEpub} disabled={busy||!epubFile}><BookOpen size={15}/> Convert EPUB</button></div>}
    </>}
  </section>;
}
