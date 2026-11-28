import { ClassroomTabs } from './classroom-tabs';
import { ProjectorLink } from './entry';
import { AIAnswers } from './ai-answers';
import { applySuggestions } from './ai-answer-draft';
import React, { useState, useEffect, useRef } from 'react';
import { api } from './api';
import { GoogleImport } from './google-import';
import type { Actions } from './main';
import { moveQuestions, renumberQuestions, validateQuestions } from './preparation-input';
import './league-preparation.css';

export function Preparation({
  who,
  state,
  busy,
  run,
  refresh,
  googleReturn,
  openGroups,
  onDraftChange,
}: Actions & {
  openGroups: () => void;
  onDraftChange: (modified:boolean) => void;
  who: any;
  state: any;
  refresh: () => Promise<void>;
  googleReturn: string | null;
}) {
  const [tab, setTab] = useState(0);
  const [doc, setDoc] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const dragPoint = useRef<{x: number; y: number} | null>(null);
  const [moveNotice, setMoveNotice] = useState('');
  const [codes, setCodes] = useState<{ name: string; code: string; teamId?: string; collapsed?: boolean }[]>([]);
  const [copiedCode, setCopiedCode] = useState('');
  const [manualCopy, setManualCopy] = useState('');
  const base = '/sessions/' + who.session_id;
  const [studentCount, setStudentCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    void api(base + '/groups')
      .then(groups => {
        if (active) setStudentCount(groups.reduce((sum: number, g: any) => sum + g.members.length, 0));
      })
      .catch(() => {
        if (active) setStudentCount(null);
      });
    return () => {
      active = false;
    };
  }, [base, state.viewVersion]);

  const [xlsx, setXlsx] = useState<File | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [ranges, setRanges] = useState<Record<string, string>>({});
  const [included, setIncluded] = useState<string[]>([]);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState('');
  const [modified,setModified]=useState(false);
  useEffect(()=>{
    onDraftChange(modified);
    return ()=>onDraftChange(false);
  },[modified,onDraftChange]);
  const [cooldown, setCooldown] = useState<number>(state.cooldownSeconds ?? 5);
  const [cooldownMax, setCooldownMax] = useState<number>(state.cooldownMaxSeconds ?? 8);

  function dirty() {
    setModified(true);
    setSaveError('');
    setSaved('');
    setDoc((d: any) => (d ? { ...d, confirmed: false } : d));
  }

  async function upload(file: File) {
    const data = new FormData();
    data.set('file', file);
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      const result = await api(base + '/imports/worksheets', data);
      setXlsx(file);
      setTabs(result.sheets);
      setIncluded(result.sheets);
      setRanges({});
      return;
    }
    setXlsx(null);
    await api(base + '/imports', data);
    await reload();
    await refresh();
  }

  async function importSelected() {
    if (!xlsx) return;
    const data = new FormData();
    data.set('file', xlsx);
    data.set('sheets', JSON.stringify(included));
    data.set(
      'ranges',
      JSON.stringify(Object.fromEntries(Object.entries(ranges).filter(([sheet, r]) => included.includes(sheet) && r)))
    );
    await api(base + '/imports', data);
    setXlsx(null);
    await reload();
    await refresh();
  }

  async function reload() {
    const data = await api(base + '/imports');
    setModified(false);
    setDoc(data.documents[0] ?? null);
    setSaveError('');
    setSaved('');
    setQuestions(
      renumberQuestions(
        data.questions.map((q: any) => ({
          ...q,
          groupKey: String(q.group_ordinal),
          primary: q.primary_answer ?? '',
          accepted: (q.accepted ?? []).join('\n'),
          caseSensitive: q.case_sensitive ?? false,
        }))
      )
    );
  }

  useEffect(() => {
    void run(reload);
  }, []);

  function update(index: number, patch: any) {
    setQuestions(q => renumberQuestions(q.map((value, i) => (i === index ? { ...value, ...patch } : value))));
    dirty();
  }

  function move(from: number, to: number) {
    if (busy) return;
    const next = moveQuestions(questions, from, to);
    if (next === questions) return;
    setQuestions(next);
    const position = next.findIndex(q => q.id === questions[from].id) + 1;
    setMoveNotice('原第 ' + (from + 1) + ' 筆題目已移至第 ' + position + ' 筆。');
    dirty();
  }

  function endDrag() {
    dragPoint.current = null;
    setDragId(null);
    setTargetId(null);
  }

  function dropOn(id: string | null) {
    if (dragId && id) move(questions.findIndex(q => q.id === dragId), questions.findIndex(q => q.id === id));
    endDrag();
  }

  function questionAt(x: number, y: number) {
    return document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-question-id]')?.dataset.questionId ?? null;
  }

  useEffect(() => {
    if (!dragId) return;
    let frame: number;
    function followPointer() {
      const point = dragPoint.current;
      if (point) {
        const edge = 64;
        const offset = point.y < edge ? point.y - edge : Math.max(0, point.y - window.innerHeight + edge);
        if (offset) window.scrollBy(0, Math.sign(offset) * Math.min(18,Math.ceil(Math.abs(offset)/3)));
        setTargetId(questionAt(point.x,point.y));
      }
      frame = requestAnimationFrame(followPointer);
    }
    frame = requestAnimationFrame(followPointer);
    return () => cancelAnimationFrame(frame);
  }, [dragId]);

  async function save(confirm: boolean) {
    setSaveError('');
    setSaved('');
    try {
      validateQuestions(questions);
      const result = await api(
        base + '/mapping',
        {
          documentId: doc.id,
          questions,
          keys: questions.map(q => ({
            questionId: q.id,
            primaryAnswer: q.primary?.trim() || null,
            accepted: (q.accepted ?? '')
              .split('\n')
              .map((s: string) => s.trim())
              .filter(Boolean),
            caseSensitive: q.caseSensitive ?? false,
          })),
          cooldownSeconds: cooldown,
          cooldownMaxSeconds: cooldownMax,
          confirm,
        },
        'PUT'
      );
      await reload();
      setDoc((d: any) => ({ ...d, confirmed: result.confirmed }));
      setSaved(confirm ? '設定已儲存，預覽已確認。' : '設定已儲存；確認預覽後即可啟用活動。');
      await refresh();
    } catch (e) {
      setSaveError((e as Error).message);
    }
  }

  return (
    <div className="league-prep">
      <ClassroomTabs label="備課步驟" labels={['1. 匯入學習單', '2. 分組與名單']} selected={tab} onSelect={setTab} panels={[<>
        <div className="card prep-station" data-panel="rooms">
          <h3 className="prep-heading"><span className="prep-step">1</span>匯入學習單</h3>
          <p>TXT、Markdown 或 XLSX，最多 10 MiB、200 個填空。</p>
          <label className="prep-file-upload">
            選擇學習單
            <input
              type="file"
              accept=".txt,.md,.xlsx"
              disabled={busy}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void run(() => upload(file));
              }}
            />
          </label>
          {doc && <p className="prep-shortcuts"><a href="#review-questions">核對已匯入的題目</a><a href="#save-worksheet">前往儲存與開題</a></p>}
          {xlsx && (
            <fieldset>
              <legend>選擇工作表與範圍</legend>
              {tabs.map(name => (
                <div key={name}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={included.includes(name)}
                      onChange={e =>
                        setIncluded(e.target.checked ? [...included, name] : included.filter(n => n !== name))
                      }
                    />
                    {name}
                  </label>
                  <label>
                    {name} 的範圍（留空使用整張）
                    <input
                      value={ranges[name] ?? ''}
                      placeholder="A1:H20"
                      onChange={e => setRanges({ ...ranges, [name]: e.target.value.toUpperCase() })}
                    />
                  </label>
                </div>
              ))}
              <button disabled={busy || !included.length} onClick={() => void run(importSelected)}>
                匯入選定工作表
              </button>
            </fieldset>
          )}
          <GoogleImport
            busy={busy}
            run={run}
            googleReturn={googleReturn}
            onImported={async () => {
              await reload();
              await refresh();
            }}
          />
        </div>



      {doc && (
        <section id="review-questions" className="card prep-review" data-panel="classroom" tabIndex={-1}>
          <h3 className="prep-heading"><span className="prep-step">2</span>確認題組與答案位置</h3>
          <div className="prep-document">
            <strong>{doc.name}</strong>{' · '}<span>{questions.length} 小題</span>{' · '}
            <span className="prep-document-state" data-confirmed={!!doc.confirmed}>{doc.confirmed ? '已確認' : '尚未確認'}</span>
          </div>
          <p id="numbering-help">
            要一起搶答的連續小題，請填相同題組號碼。小題會自動編號。標準答案可以留空，上課時再由老師核對。
          </p>
          {modified&&<p className="field-hint">題目設定有未儲存的修改。<a href="#save-worksheet">前往儲存</a></p>}
          <details className="prep-optional"><summary>用 AI 建議標準答案（選用）</summary><AIAnswers
            key={doc.id}
            base={base}
            documentId={doc.id}
            questions={questions}
            busy={busy}
            run={run}
            onApply={preview => {
              const result = applySuggestions(questions, preview);
              if (result.count) {
                setQuestions(result.questions);
                dirty();
              }
              return result.count;
            }}
          /></details>
          {questions.length > 1 && <p className="field-hint">拖曳「排序」或使用上下箭頭調整出題順序。同題組可調整小題順序，跨題組會整組移動。</p>}
          <span role="status" className="sr-only">{moveNotice}</span>
          {questions.map((q, index) => (
            <div className="question-edit" key={q.id} data-question-id={q.id} data-drop-target={targetId === q.id && dragId !== q.id}>
              <div className="prep-question-heading">
                <label htmlFor={'question-text-' + q.id}>第 {index + 1} 筆題目</label>
                {questions.length > 1 && <div className="prep-sort-tools">
                  <span className="prep-sort-handle" aria-label={'拖曳第 ' + (index + 1) + ' 筆題目'}
                    onPointerDown={event => {
                      if (busy || !event.isPrimary || event.button !== 0) return;
                      event.preventDefault();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      setDragId(q.id);
                    }}
                    onPointerMove={event => {
                      if (event.isPrimary && dragId === q.id) dragPoint.current = {x:event.clientX,y:event.clientY};
                    }}
                    onLostPointerCapture={endDrag}
                    onPointerUp={event => {
                      if (event.isPrimary && dragId === q.id) dropOn(questionAt(event.clientX, event.clientY));
                    }}><span aria-hidden="true">⠿</span> 排序</span>
                  <button type="button" className="secondary" aria-label={'上移第 ' + (index + 1) + ' 筆題目'}
                    disabled={busy || index === 0} onClick={() => move(index,index-1)}>↑</button>
                  <button type="button" className="secondary" aria-label={'下移第 ' + (index + 1) + ' 筆題目'}
                    disabled={busy || index === questions.length-1} onClick={() => move(index,index+1)}>↓</button>
                </div>}
                <button
                type="button"
                className="secondary"
                disabled={busy}
                aria-label={'移除第 ' + (index + 1) + ' 筆題目'}
                onClick={() => {
                  setQuestions(v => renumberQuestions(v.filter(item => item.id !== q.id)));
                  dirty();
                }}
              >
                移除此填空
              </button>
              </div>
              <textarea
                id={'question-text-' + q.id}
                className="prompt-editor"
                maxLength={5000}
                rows={2}
                value={q.prompt}
                placeholder="輸入這一小題的題目文字"
                onChange={e => update(index, { prompt: e.target.value })}
              />
              <div className="prep-answer-fields">
                <label>
                  題組
                  <input value={q.groupKey} onChange={e => update(index, { groupKey: e.target.value })} />
                </label>
                <label>
                  小題標號
                  <input value={q.label} readOnly aria-describedby="numbering-help" />
                </label>
                <label>
                  主要標準答案（可留空）
                  <input value={q.primary ?? ''} onChange={e => update(index, { primary: e.target.value })} />
                </label>
              </div>
              <details open={q.manual || undefined}>
                <summary>回填位置與可接受寫法</summary>
                <p>請指定原學習單的答案位置。調整出題順序後，答案仍會寫回這個位置。</p>
                <LocatorEditor locator={q.locator} update={locator => update(index, { locator })} />
                <label>
                  其他可接受寫法（每行一個）
                  <textarea value={q.accepted ?? ''} onChange={e => update(index, { accepted: e.target.value })} />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={q.caseSensitive ?? false}
                    onChange={e => update(index, { caseSensitive: e.target.checked })}
                  />
                  區分英文大小寫
                </label>
              </details>
            </div>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={busy || questions.length >= 200}
            onClick={() => {
              const next = (field: string) => String(Math.max(0, ...questions.map(q => Number(q[field]) || 0)) + 1);
              setQuestions(v =>
                renumberQuestions([
                  ...v,
                  {
                    id: crypto.randomUUID(),
                    groupKey: next('groupKey'),
                    label: next('label'),
                    prompt: '',
                    primary: '',
                    accepted: '',
                    manual: true,
                    locator: ['txt', 'md'].includes(doc.format)
                      ? { kind: 'text', start: undefined, end: undefined }
                      : {
                          kind: 'cell',
                          sheet: doc.source?.sheets?.[0] ?? doc.source?.selections?.[0]?.title ?? '',
                          address: '',
                        },
                  },
                ])
              );
              dirty();
            }}
          >
            手動新增填空
          </button>
          <form className="prep-save" id="save-worksheet" tabIndex={-1}
            onInvalidCapture={e=>{const details=(e.target as HTMLElement).closest('details');if(details)details.open=true;}}
            onSubmit={e => {
              e.preventDefault();
              const confirm = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'draft';
              void run(() => save(confirm));
            }}
          >
            <details className="prep-optional"><summary>調整得標組冷卻時間（目前 {cooldown}～{cooldownMax} 秒）</summary>
            <fieldset className="prep-cooldown">
              <legend>得標組冷卻時間</legend>
              <div className="prep-cooldown-fields">
            <label>
              基本冷卻秒數
              <input
                name="cooldown"
                type="number"
                required
                min={5}
                max={10}
                value={cooldown}
                onChange={e => {
                  const value = Number(e.target.value);
                  setCooldown(value);
                  setCooldownMax(current => Math.max(current, value));
                  dirty();
                }}
              />
            </label>
            <label>
              冷卻上限秒數
              <input
                name="cooldownMax"
                type="number"
                required
                min={cooldown}
                max={10}
                value={cooldownMax}
                onChange={e => {
                  setCooldownMax(Number(e.target.value));
                  dirty();
                }}
              />
            </label>
              </div>
            <p>
              依各組最近 5 個已定案題組的答對率計算：基本秒數＋（上限－基本）×答對率²。上一題得標組適用完整時間，上上題得標組適用 60%；連續得標取較長時間，不累加。未作答與取消資格不算答對，其他組不冷卻。
            </p>
            </fieldset></details>
            {saveError && (
              <p className="error" role="alert">
                {saveError}
              </p>
            )}
            <p className="prep-save-message" aria-live="polite">{saved}</p>
            <div className="prep-save-actions">
            <button type="submit" value="draft" className="secondary" disabled={busy}>
              儲存設定
            </button>
            <button type="submit" value="confirm" disabled={busy || !questions.length}>
              儲存設定並確認預覽
            </button>
            </div>
          </form>
        </section>
      )}
      </>,
        <div className="card prep-station preparation-groups" data-panel="groups">
          <h3 className="prep-heading"><span className="prep-step">1</span>分組與名單</h3>
          <dl className="prep-metrics" aria-label="分組摘要">
            <div><dt>個組別</dt><dd>{state.teams.length}</dd></div>
            <div><dt>位學生</dt><dd>{studentCount ?? '—'}</dd></div>
          </dl>
          <p className="subtitle">新增組別、匯入名單與分享組碼，統一在分組管理完成。</p>
          <button className="secondary" onClick={openGroups}>
            管理分組與名單
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const value = await api(base + '/projector', {});
                setCodes(c => [...c, { name: '投影', code: value.code }]);
              })
            }
          >
            產生投影加入碼
          </button>
          {codes
            .filter(c => !c.teamId)
            .map(c => (
              <section className="projector-invite" key={c.code} aria-label="投影加入碼" data-expanded={!c.collapsed}>
                <div className="projector-invite-heading">
                  <div className="projector-invite-title">
                    <strong>投影加入碼</strong>
                    {c.collapsed && <p>供投影裝置輸入並開啟教室畫面</p>}
                  </div>
                  <button
                    type="button"
                    className={c.collapsed ? 'projector-reveal' : 'projector-collapse'}
                    aria-expanded={!c.collapsed}
                    aria-controls={'projector-code-' + c.code}
                    disabled={busy}
                    onClick={() => {
                      setCopiedCode('');setManualCopy('');
                      setCodes(current =>
                        current.map(item => (item.code === c.code ? { ...item, collapsed: !item.collapsed } : item))
                      );
                    }}
                  >
                    {c.collapsed ? '顯示加入碼' : '收起加入碼'}
                  </button>
                </div>
                <div id={'projector-code-' + c.code} hidden={!!c.collapsed}>
                  <div className="projector-invite-number-row">
                    <code className="projector-invite-number">{c.code}</code>
                    <button type="button" className="projector-copy" disabled={busy} aria-live="polite" onClick={async()=>{
                      try{await navigator.clipboard.writeText(c.code);setCopiedCode(c.code);setManualCopy('');}
                      catch{setManualCopy(c.code);}
                    }}>{copiedCode === c.code ? '已複製' : '複製'}</button>
                  </div>
                  {manualCopy === c.code && <label className="projector-manual-copy">手動複製投影加入碼<input readOnly value={c.code} onFocus={e=>e.currentTarget.select()}/></label>}
                  <div className="projector-invite-actions">
                    <ProjectorLink code={c.code}/>
                    <button
                      type="button"
                      className="projector-revoke"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api(base + '/codes/revoke', { code: c.code });
                          setCodes(v => v.filter(x => x.code !== c.code));
                        })
                      }
                    >
                      撤銷此加入碼
                    </button>
                  </div>
                </div>
              </section>
            ))}
        </div>
      ]}/>
      <div className="activation-bar prep-activation" data-ready={!!doc?.confirmed}>
        <div>
          <strong>開題控制台</strong>
          <p>{!doc ? '請先匯入學習單，完成題目與答案設定。' : doc.confirmed ? '預覽已確認，可以進入控制台開放第一題。' : '請先儲存設定並確認預覽，即可進入控制台。'}</p>
        </div>
        <button
          disabled={busy || !doc?.confirmed}
          onClick={() =>
            void run(async () => {
              await api(base + '/activate', {});
              await refresh();
            })
          }
        >
          進入開題
        </button>
      </div>
    </div>
  );
}

function LocatorEditor({ locator, update }: { locator: any; update: (v: any) => void }) {
  const partial = locator.partial ?? (locator.start !== undefined || locator.end !== undefined);
  return (
    <div className="grid two">
      {locator.kind === 'cell' && (
        <>
          <label>
            工作表
            <input value={locator.sheet} onChange={e => update({ ...locator, sheet: e.target.value })} />
          </label>
          <label>
            儲存格（合併區左上角）
            <input
              value={locator.address}
              onChange={e => update({ ...locator, address: e.target.value.trim().toUpperCase() })}
            />
          </label>
          <label>
            題目儲存格（可留空自動辨識）
            <input
              value={locator.promptAddress ?? ''}
              placeholder="例如 C5"
              onChange={e => update({ ...locator, promptAddress: e.target.value.trim().toUpperCase() || undefined })}
            />
          </label>
          <p>匯出時，題目寫入同工作表指定的儲存格；留白則依「題目／作答」表頭辨識。無表頭時請自行指定。</p>
          <label className="check">
            <input
              type="checkbox"
              checked={partial}
              onChange={e =>
                update(
                  e.target.checked
                    ? { ...locator, partial: true, start: undefined, end: undefined }
                    : { ...locator, partial: false, start: undefined, end: undefined }
                )
              }
            />
            只替換格內一段文字
          </label>
        </>
      )}
      {(locator.kind === 'text' || partial) && (
        <>
          <label>
            起始位置（從 0 起算）
            <input
              type="number"
              min={0}
              value={locator.start ?? ''}
              onChange={e =>
                update({ ...locator, partial: true, start: e.target.value === '' ? undefined : Number(e.target.value) })
              }
            />
          </label>
          <label>
            結束位置（不含）
            <input
              type="number"
              min={1}
              value={locator.end ?? ''}
              onChange={e =>
                update({ ...locator, partial: true, end: e.target.value === '' ? undefined : Number(e.target.value) })
              }
            />
          </label>
        </>
      )}
    </div>
  );
}
