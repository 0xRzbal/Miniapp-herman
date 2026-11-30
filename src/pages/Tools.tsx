import { useState, useEffect, useRef } from 'react';
import { apiFetch } from '../lib/api';
import { showToast } from '../components/Toast';
import { haptic } from '../lib/telegram';
import SecretLinkTool from './OTPage';
import SakugaButton, { type SakugaButtonHandle } from '../components/SakugaButton';

interface ToolOption { label: string; value: string; }
interface Tool { id: string; name: string; icon: string; description: string; placeholder: string; options?: ToolOption[]; hasDelimiter?: boolean; }

const LOCAL_TOOLS: Tool[] = [
  { id: 'pair-lines', name: 'Pair Lines', icon: '||', description: 'Kelompokkan per paragraf, pilih kolom, gabung dengan pemisah.', placeholder: 'Tempel teks...' },
  { id: 'secret-link', name: 'Secret Link', icon: '1x', description: 'Tautan sekali baca — teks hangus setelah dibuka.', placeholder: '' },
];

const CHK_ON = { width: 18, height: 18, borderRadius: 4, border: '2px solid rgba(255,255,255,.4)', background: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, color: 'var(--bg)', flexShrink: 0 } as const;
const CHK_OFF = { width: 18, height: 18, borderRadius: 4, border: '2px solid var(--border)', background: 'transparent', flexShrink: 0 } as const;
function PairLinesTool({ onResult }: { onResult: (r: string) => void }) {
  const [input, setInput] = useState('');
  const [delimiter, setDelimiter] = useState('|');
  const [stripSpaces, setStripSpaces] = useState(true);
  const [parsed, setParsed] = useState<{ entries: string[][]; maxCols: number } | null>(null);
  const [selectedCols, setSelectedCols] = useState<Set<number>>(new Set());

  const parse = () => {
    if (!input.trim()) return showToast('Paste some text first', 'error');
    const lines = input.split('\n');
    const blocks: string[][] = [];
    let current: string[] = [];
    let blankRun = 0;
    for (const line of lines) {
      if (line.trim() === '') { blankRun++; if (blankRun >= 2 && current.length > 0) { blocks.push(current); current = []; } }
      else { blankRun = 0; current.push(stripSpaces ? line.trim().replace(/\s+/g, '') : line.trim()); }
    }
    if (current.length > 0) blocks.push(current);
    if (!blocks.length) return showToast('No entries found', 'error');
    const maxCols = Math.max(...blocks.map(b => b.length));
    setParsed({ entries: blocks, maxCols });
    setSelectedCols(new Set(Array.from({ length: maxCols }, (_, i) => i)));
    showToast(`${blocks.length} entries, ${maxCols} column${maxCols > 1 ? 's' : ''}`, 'info');
  };

  const toggleCol = (col: number) => setSelectedCols(prev => { const next = new Set(prev); next.has(col) ? next.delete(col) : next.add(col); return next; });

  const extractCols = () => {
    if (!parsed || !selectedCols.size) return showToast('Select at least one column', 'error');
    const output = parsed.entries.map(entry => { const cols = [...selectedCols].sort((a, b) => a - b); return cols.map(c => entry[c] ?? '').join(delimiter); }).join('\n');
    onResult(output); showToast('Extracted', 'success');
  };

  const colSummaries: { col: number; values: string[] }[] = [];
  if (parsed) { for (let c = 0; c < parsed.maxCols; c++) { colSummaries.push({ col: c, values: parsed.entries.map(e => e[c]).filter(Boolean) }); } }

  return (
    <>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <input className="input" value={delimiter} onChange={e => setDelimiter(e.target.value)} placeholder="Delim" style={{ width: 70, textAlign: 'center' }} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
          <input type="checkbox" checked={stripSpaces} onChange={e => setStripSpaces(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />
          Strip spaces
        </label>
      </div>
      <textarea className="textarea" aria-label="Input tool" placeholder="Paste entries separated by 2+ blank lines..." value={input} onChange={e => setInput(e.target.value)} />
      <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
        <SakugaButton onClick={parse} style={{ flex: 1 }}>Parse</SakugaButton>
        <SakugaButton variant="secondary" onClick={() => { setInput(''); setParsed(null); setSelectedCols(new Set()); }}>Clear</SakugaButton>
      </div>
      {parsed && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0' }}>
            <span className="list-item-label">{parsed.entries.length} entries &times; {parsed.maxCols} cols</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <SakugaButton className="sk-mini" variant="secondary" onClick={() => setSelectedCols(new Set(Array.from({ length: parsed.maxCols }, (_, i) => i)))}>All</SakugaButton>
              <SakugaButton className="sk-mini" variant="secondary" onClick={() => setSelectedCols(new Set())}>None</SakugaButton>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {colSummaries.map(({ col, values }) => (
              <SakugaButton key={col} className={`sk-row${selectedCols.has(col) ? ' on' : ''}`} variant="secondary" onClick={() => toggleCol(col)}>
                <span style={selectedCols.has(col) ? CHK_ON : CHK_OFF}>{selectedCols.has(col) ? '\u2713' : ''}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11, minWidth: 20 }}>Col {col + 1}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{values.slice(0, 3).join(', ')}{values.length > 3 ? '...' : ''}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 10, marginLeft: 4 }}>({values.length})</span>
              </SakugaButton>
            ))}
          </div>
          <SakugaButton style={{ width: '100%', marginTop: 12 }} onClick={extractCols} disabled={!selectedCols.size}>
            Extract {selectedCols.size > 0 ? `(${selectedCols.size} col${selectedCols.size > 1 ? 's' : ''})` : ''}
          </SakugaButton>
        </div>
      )}
    </>
  );
}

function ExtractFieldsTool({ onResult }: { onResult: (r: string) => void }) {
  const [input, setInput] = useState('');
  const [delimiter, setDelimiter] = useState('|');
  const [fields, setFields] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const detectDelimiter = (text: string): string => {
    const candidates = ['|', ',', ';', ':', '\t', '-'];
    const lines = text.split('\n').filter(l => l.trim());
    if (lines.length < 2) return '|';
    let best = '|', bestScore = 0;
    for (const d of candidates) { const counts = lines.map(l => l.split(d).length); if (counts[0] > 1 && counts[0] > bestScore && counts.every(c => c === counts[0])) { best = d; bestScore = counts[0]; } }
    return best;
  };

  const split = () => {
    if (!input.trim()) return showToast('Paste some text first', 'error');
    const dl = detectDelimiter(input); setDelimiter(dl);
    const regex = new RegExp(dl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    const parts = input.split(regex).map(s => s.trim()).filter(s => s.length > 0);
    if (!parts.length) return showToast('No fields found', 'error');
    setFields(parts); setSelected(new Set()); showToast(`Found ${parts.length} fields`, 'info');
  };

  const toggle = (i: number) => setSelected(prev => { const next = new Set(prev); next.has(i) ? next.delete(i) : next.add(i); return next; });

  const extract = () => {
    if (!selected.size) return showToast('Select at least one field', 'error');
    onResult(fields.filter((_, i) => selected.has(i)).join(delimiter === '\n' ? '\n' : delimiter));
    showToast('Extracted', 'success');
  };

  return (
    <>
      <textarea className="textarea" aria-label="Input tool" placeholder="Paste text here..." value={input} onChange={e => setInput(e.target.value)} />
      <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
        <SakugaButton onClick={split} style={{ flex: 1 }}>Split</SakugaButton>
        <SakugaButton variant="secondary" onClick={() => { setInput(''); setFields([]); setSelected(new Set()); }}>Clear</SakugaButton>
      </div>
      {fields.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0' }}>
            <span className="list-item-label">{fields.length} fields</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <SakugaButton className="sk-mini" variant="secondary" onClick={() => setSelected(new Set(fields.map((_, i) => i)))}>All</SakugaButton>
              <SakugaButton className="sk-mini" variant="secondary" onClick={() => setSelected(new Set())}>None</SakugaButton>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {fields.map((f, i) => (
              <SakugaButton key={i} className={`sk-row${selected.has(i) ? ' on' : ''}`} variant="secondary" onClick={() => toggle(i)}>
                <span style={{
                  width: 18, height: 18, borderRadius: 4,
                  border: `2px solid ${selected.has(i) ? 'rgba(255,255,255,.4)' : 'var(--border)'}`,
                  background: selected.has(i) ? 'var(--text)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 11, fontWeight: 800, color: selected.has(i) ? 'var(--bg)' : 'transparent',
                  flexShrink: 0, transition: 'all 0.15s',
                }}>{selected.has(i) ? '\u2713' : ''}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11, minWidth: 20 }}>{i + 1}.</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f}</span>
              </SakugaButton>
            ))}
          </div>
          <SakugaButton style={{ width: '100%', marginTop: 12 }} onClick={extract} disabled={!selected.size}>
            Extract {selected.size > 0 ? `(${selected.size})` : ''}
          </SakugaButton>
        </div>
      )}
    </>
  );
}

export default function Tools() {
  const [tools, setTools] = useState<Tool[]>([]);
  const [activeTool, setActiveTool] = useState('');
  const [input, setInput] = useState('');
  const [option, setOption] = useState('');
  const [toolQuery, setToolQuery] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  const mergedRef = useRef(false);

  useEffect(() => {
    if (mergedRef.current) return;
    mergedRef.current = true;
    fetch('/api/tools', { signal: AbortSignal.timeout(3000) })
      .then(r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(d => { const all = [...(d.tools || []), ...LOCAL_TOOLS]; setTools(all); all.length && setActiveTool(all[0].id); })
      .catch(() => { setTools(LOCAL_TOOLS); LOCAL_TOOLS.length && setActiveTool(LOCAL_TOOLS[0].id); });
  }, []);

  const tool = tools.find(t => t.id === activeTool) || tools[0];
  const isExtractFields = activeTool === 'strip-text';
  const isPairLines = activeTool === 'pair-lines';
  const isSecretLink = activeTool === 'secret-link';

  const runRef = useRef<SakugaButtonHandle>(null);

  const runTool = async () => {
    if (!input.trim()) return showToast('Please enter some input', 'error');
    setLoading(true); setResult('');
    try {
      const body: Record<string, string> = { text: input };
      if (tool?.options) body.mode = option || tool.options[0].value;
      const data = await apiFetch<{ result: string }>(`/api/tools/${activeTool}`, { method: 'POST', body: JSON.stringify(body) });
      setResult(data.result); runRef.current?.done(); showToast('Done', 'success');
    } catch (err) { showToast(`Error: ${err instanceof Error ? err.message : 'Unknown'}`, 'error'); } finally { setLoading(false); }
  };

  const [wrap, setWrap] = useState(true);
  const [savedId, setSavedId] = useState<string | null>(null);
  const copyResult = async () => {
    try { await navigator.clipboard.writeText(result); showToast('Disalin ke clipboard', 'success'); }
    catch { showToast('Gagal menyalin', 'error'); }
  };
  const downloadResult = () => {
    const blob = new Blob([result], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `hub-${activeTool}-${new Date().toISOString().slice(0,10)}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('File diunduh', 'success');
  };
  const saveResult = async () => {
    if (savedId) {
      try {
        await apiFetch(`/api/notes/${savedId}`, { method: 'PUT', body: JSON.stringify({ title: `Hasil ${tool?.name || activeTool}`, content: result }) });
        showToast('Catatan diperbarui', 'success');
      } catch { showToast('Gagal update catatan', 'error'); }
      return;
    }
    try {
      const d = await apiFetch<{ note: { id: string } }>('/api/notes', { method: 'POST', body: JSON.stringify({ title: `Hasil ${tool?.name || activeTool}`, content: result }) });
      setSavedId(d?.note?.id ?? null);
      showToast('Disimpan ke catatan', 'success');
    } catch { showToast('Gagal simpan catatan', 'error'); }
  };

  if (!tools.length) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}><div className="spinner" /></div>;

  return (
    <div>
      {/* Tool selector */}
      {tools.length > 4 && (
        <div className="search-wrap" style={{ marginBottom: 12 }}>
          <span className="search-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
            </svg>
          </span>
          <input
            className="search-input" aria-label="Cari tool"
            placeholder="Cari tool..."
            value={toolQuery}
            onChange={e => setToolQuery(e.target.value)}
          />
          {toolQuery && (
            <button className="search-clear" aria-label="Hapus pencarian" onClick={() => setToolQuery('')}>×</button>
          )}
        </div>
      )}

      <div className="tools-grid">
        {tools
          .filter(t => !toolQuery.trim() || `${t.name} ${t.description}`.toLowerCase().includes(toolQuery.trim().toLowerCase()))
          .map(t => (
            <SakugaButton
              key={t.id}
              className={`sk-tile${activeTool === t.id ? ' on' : ''}`}
              variant="secondary"
              ariaLabel={`Buka tool ${t.name}`}
              onClick={() => { haptic('light'); setActiveTool(t.id); setResult(''); setInput(''); setOption(''); setSavedId(null); }}
            >
              <span className="tool-tile-icon">{t.icon}</span>
              <span className="tool-tile-text">
                <span className="tool-tile-name">{t.name}</span>
                <span className="tool-tile-desc">{t.description}</span>
              </span>
            </SakugaButton>
          ))}
      </div>

      {toolQuery.trim() && tools.filter(t => `${t.name} ${t.description}`.toLowerCase().includes(toolQuery.trim().toLowerCase())).length === 0 && (
        <div className="empty-state" style={{ padding: '24px 16px' }}>
          <strong>Tidak ada tool cocok</strong>
          Coba kata kunci lain.
        </div>
      )}

      <div className="section-title">{tool?.name || 'Input'}</div>
      <div className="card">
        {isExtractFields ? (
          <ExtractFieldsTool onResult={setResult} />
        ) : isPairLines ? (
          <PairLinesTool onResult={setResult} />
        ) : isSecretLink ? (
          <SecretLinkTool />
        ) : (
          <>
            {tool?.options && (
              <select className="select" style={{ width: '100%', marginBottom: 10 }}
                value={option || tool.options[0].value} onChange={e => setOption(e.target.value)}>
                {tool.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}
            <textarea className="textarea" aria-label="Input tool" placeholder={tool?.placeholder} value={input} onChange={e => setInput(e.target.value)} />
            <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
              <SakugaButton ref={runRef} onClick={runTool} disabled={loading} style={{ flex: 1 }}>
                {loading && <span className="spinner" />}{loading ? 'Running...' : 'Run'}
              </SakugaButton>
              <SakugaButton variant="secondary" onClick={() => { setInput(''); setResult(''); }}>Clear</SakugaButton>
            </div>
          </>
        )}
      </div>

      {result && (
        <>
          <div className="section-title">Result</div>
          <div className="card">
            <div className="result-toolbar">
              <span className="result-count">{result.split('\n').length} baris · {result.length} char</span>
              <div className="result-actions">
                <SakugaButton className="sk-mini" variant="secondary" ariaLabel={wrap ? 'Matikan wrap' : 'Aktifkan wrap'} onClick={() => setWrap(v => !v)}>{wrap ? 'Wrap' : 'Nowrap'}</SakugaButton>
                <SakugaButton className="sk-mini" variant="secondary" ariaLabel="Simpan hasil ke catatan" onClick={saveResult}>{savedId ? 'Update' : 'Save'}</SakugaButton>
                <SakugaButton className="sk-mini" variant="secondary" ariaLabel="Unduh hasil" onClick={downloadResult}>File</SakugaButton>
                <SakugaButton className="sk-mini" ariaLabel="Salin hasil" onClick={copyResult}>Copy</SakugaButton>
              </div>
            </div>
            <div className={`result-area${wrap ? '' : ' nowrap'}`}>{result}</div>
          </div>
        </>
      )}
    </div>
  );
}
