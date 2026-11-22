import { useState, useEffect, useRef } from 'react';
import { api } from './api';
import { WaitingCard, Icon } from './ui';
import { QuestionText, type ClassroomQuestion } from './question-text';
import type { Actions } from './main';

type Verdict = 'PENDING' | 'CORRECT' | 'INCORRECT';
type Answer = { question_id: string; raw_answer: string; final_verdict: Verdict; review_source: string };
type Submission = { id: string; rank: number; team_name: string; disqualified: boolean; answers: Answer[] };
type Cooldown = { teamId: string; teamName: string; durationMs: number; accuracy: number | null; lookback: number };
type StandardAnswer={question_id:string;primary_answer:string;accepted:string[]};
type ReviewActions = Actions & { command: (action: string, options?: Record<string, unknown>) => Promise<void> };
const verdicts = { PENDING: '待核對', CORRECT: '正確', INCORRECT: '錯誤' };

function cooldownDetails(c: Cooldown) {
  if (c.accuracy == null) return '';
  return ' · 近期答對率 ' + (c.accuracy * 100).toFixed(1) + '% · ' + (c.lookback === 1 ? '上一題得標' : '上上題得標（60%）');
}

function TeamSubmission({ entry, questions, standards, reviewing, busy, command, run }: ReviewActions & {
  entry: Submission; questions: ClassroomQuestion[]; standards:Map<string,StandardAnswer>; reviewing: boolean;
}) {
  function changeQualification() {
    const reason = window.prompt(entry.disqualified ? '恢復資格原因' : '取消資格原因');
    if (reason) void run(() => command('qualification', { submissionId: entry.id, disqualified: !entry.disqualified, reason }));
  }
  return <article className="submission league-submission">
    <div className="league-submission-heading">
      <h4>第 {entry.rank} 順位 · {entry.team_name}{entry.disqualified && '（已取消資格）'}</h4>
      {reviewing && <button className="secondary" disabled={busy} onClick={changeQualification}>{entry.disqualified ? '恢復資格' : '取消資格'}</button>}
    </div>
    {questions.map(q => {
      const answer = entry.answers.find(a => a.question_id === q.id);
      const standard=standards.get(q.id);
      if (!answer) return null;
      function judge(verdict: Verdict) {
        void run(() => command('verdict', { submissionId: entry.id, questionId: q.id, verdict }));
      }
      return <div key={q.id} className="league-response-row">
        <span className="league-q-label">小題 {q.label}</span>
        <div><QuestionText prompt={q.prompt}/><p className="answer">{answer.raw_answer}</p>
          {reviewing&&<p className="field-hint">{standard?.primary_answer?'標準答案為 '+[standard.primary_answer,...(standard.accepted??[])].join(' 或 '):'這一題由老師核對。'}</p>}
          <small className="league-verdict" data-verdict={answer.final_verdict}>{verdicts[answer.final_verdict]}{answer.final_verdict !== 'PENDING' && (answer.review_source === 'teacher' ? ' · 老師覆核' : ' · 系統判定')}</small>
        </div>
        {reviewing && <div className="toolbar league-judge-controls">
          <button id={'judge-'+entry.id+'-'+q.id} className="secondary" aria-pressed={answer.final_verdict==='CORRECT'} disabled={busy} onClick={() => judge('CORRECT')}>判正確</button>
          <button className="secondary" aria-pressed={answer.final_verdict==='INCORRECT'} disabled={busy} onClick={() => judge('INCORRECT')}>判錯誤</button>
        </div>}
      </div>;
    })}
  </article>;
}

export function Review({ state, busy, command, run }: ReviewActions & { state: any }) {
  const [edits,setEdits]=useState<Record<string,string>>({});
  const [saveMessage,setSaveMessage]=useState('');
  const round = state.round;
  if (!round || round.status === 'FINALIZED') return null;
  const questions: ClassroomQuestion[] = round.questions;
  const reviewing = round.status === 'REVIEWING';
  const collecting = round.status === 'OPEN';
  const submissions: Submission[] = state.submissions ?? [];
  const pending=submissions.filter(s=>!s.disqualified).flatMap(s=>s.answers.filter(a=>a.final_verdict==='PENDING').map(a=>'judge-'+s.id+'-'+a.question_id));
  const savedAnswers:Record<string,string>=Object.fromEntries((state.supplements??[]).map((s: {question_id:string;answer:string})=>[s.question_id,s.answer]));
  const standards=new Map<string,StandardAnswer>((state.keys??[]).map((key:StandardAnswer)=>[key.question_id,key]));
  const showList = !reviewing && (!collecting || submissions.length === 0);
  return <div className="league-host" data-reviewing={reviewing}>
    <section className="card league-host-desk">
      {round.cooldowns?.length > 0 && <div className="league-callout" data-tone="waiting">
        <strong>本題組冷卻設定</strong>{round.cooldowns.map((c: Cooldown) => <p key={c.teamId}>{c.teamName}：{(c.durationMs / 1000).toFixed(1)} 秒{cooldownDetails(c)}</p>)}
      </div>}
      {showList && <><h3>本題組題目</h3>{questions.map(q => <div key={q.id} className="league-response-row"><span className="league-q-label">小題 {q.label}</span><QuestionText prompt={q.prompt}/></div>)}</>}
      {(reviewing || collecting) && <><h3 aria-live="polite">收到 {submissions.length} 組作答</h3>
        {submissions.map(entry => <TeamSubmission key={entry.id} {...{ entry, questions, standards, reviewing, busy, command, run }}/>)}
      </>}
    </section>
    {reviewing && <aside id="review-decision" tabIndex={-1} className="card league-review-desk">
      <h3>順位遞補審核</h3>
      <div className="league-callout" data-tone={state.candidate.pending ? 'waiting' : state.candidate.winner ? 'success' : 'locked'}>
        <strong>{state.candidate.pending ? '尚有待核對，不能定案' : state.candidate.winner ? '候選：' + state.candidate.winner.team_name + ' · 答對 ' + state.candidate.threshold + ' 題' : '沒有組別答對'}</strong>
        <p>每個題組從全對開始遞補，同分由最早提交的組別得標。</p>
        {pending.length>0&&<button className="secondary" onClick={()=>document.getElementById(pending[0])?.focus()}>前往待核對作答（剩 {pending.length} 筆）</button>}
      </div>
      <form onSubmit={e => {
        e.preventDefault();
        const finalize=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='finalize';
        const answers=Object.fromEntries(Object.entries(edits).filter(([id,v])=>v.trim()!==(savedAnswers[id]??'')));
        void run(async()=>{
          await command(finalize?'finalize':'supplement',{answers});
          setEdits({});setSaveMessage('教師補答已儲存。');
        });
      }}>
        <h4>教師補答</h4>
        <p>得標組答錯的小題會採用補答或標準答案。按「確認定案」會一併儲存這裡的補答。</p>
        {questions.map(q => <div key={q.id} className="question-field">
          <label htmlFor={'supplement-' + q.id}>小題 {q.label}</label><QuestionText id={'supplement-prompt-' + q.id} prompt={q.prompt}/>
          <input id={'supplement-' + q.id} aria-describedby={'supplement-prompt-' + q.id} name={q.id} maxLength={2000} disabled={busy} value={edits[q.id]??savedAnswers[q.id]??''} onChange={e=>{setEdits({...edits,[q.id]:e.target.value});setSaveMessage('');}}/>
        </div>)}
        <div className="toolbar"><button className="secondary" type="submit" value="save" disabled={busy}>儲存教師補答</button>
        <button type="submit" value="finalize" disabled={busy||state.candidate.pending}>確認定案<Icon name="check"/></button></div>
        <p role="status">{saveMessage}</p>
      </form>
      {!state.candidate.winner && <div className="league-blank-option"><p>全部保留空白時，會略過已儲存的補答與標準答案。</p>
        <button className="secondary" disabled={busy || state.candidate.pending} onClick={() => void run(() => command('finalize', { leaveBlank: true }))}>留白定案（不補答）</button>
      </div>}
    </aside>}
  </div>;
}

export function Student({ who, state, online, run, busy, refresh }: Actions & { who: any; state: any; online: boolean; refresh: () => Promise<void> }) {
  const round = state.round;
  const storage = 'quiz-pending-' + who.id + '-' + who.team_id + '-' + round?.id;
  const draftSlot='quiz-personal-round-draft';
  const [draft,setDraft]=useState<Record<string,string>>(()=>{
    try{
      const saved=JSON.parse(sessionStorage.getItem(draftSlot)??'null');
      if(round?.status==='OPEN'&&saved?.scope===storage&&saved.answers&&typeof saved.answers==='object'&&Object.values(saved.answers).every(v=>typeof v==='string'))return saved.answers;
    }catch{/* A private tab may disable storage. */}
    return {};
  });
  const [invalid,setInvalid]=useState<string[]>([]);
  const rejectedField=useRef('');
  const [now, setNow] = useState(Date.now());
  const [unknown, setUnknown] = useState<any>(null);
  const offset = useRef(0);
  useEffect(()=>{
    if(rejectedField.current&&!unknown){
      document.getElementById('answer-'+rejectedField.current)?.focus();
      rejectedField.current='';
    }
  },[invalid,unknown]);
  useEffect(() => { offset.current = state.serverTime - Date.now(); }, [state.serverTime]);
  useEffect(() => {
    if (round?.status !== 'OPEN' || !round.eligibleAt || state.submission) return;
    setNow(Date.now());
    if (round.eligibleAt <= Date.now() + offset.current) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (round.eligibleAt <= Date.now() + offset.current) clearInterval(timer);
    }, 150);
    return () => clearInterval(timer);
  }, [round?.status, round?.eligibleAt, state.submission?.id, state.serverTime]);
  useEffect(() => {
    try {
      const legacy = 'quiz-pending-' + who.id + '-' + round?.id;
      const pending = localStorage.getItem(storage) ?? localStorage.getItem(legacy);
      if (pending) { localStorage.setItem(storage, pending); localStorage.removeItem(legacy); }
      setUnknown(JSON.parse(pending ?? 'null'));
    } catch { setUnknown(null); }
  }, [storage]);
  useEffect(()=>{
    if(!state.submission&&round?.status==='OPEN')return;
    try{sessionStorage.removeItem(draftSlot);}catch{/* Storage is optional. */}
  },[round?.status,state.submission?.id]);
  useEffect(() => {
    if (state.submission) { localStorage.removeItem(storage); setUnknown(null); }
  }, [state.submission?.id, storage]);
  if (!round || round.status === 'PREPARED') return <WaitingCard/>;
  const questions: ClassroomQuestion[] = round.questions;
  if (state.submission) return <section className="card league-locked-sheet">
    <span className="league-state" data-tone="success"><Icon name="check"/>伺服器已收到作答</span>
    <h3><Icon name="lock"/>本組已鎖定送出</h3>
    {questions.map(q => <div key={q.id} className="question-field">
      <strong className="league-q-label">小題 {q.label}</strong><QuestionText prompt={q.prompt}/>
      <p className="answer">{state.submission.answers.find((a: Answer) => a.question_id === q.id)?.raw_answer}</p>
    </div>)}
  </section>;
  const open = round.status === 'OPEN';
  const cooldown = Math.max(0, Math.ceil(((round.eligibleAt ?? 0) - now - offset.current) / 1000));
  const disabled = busy || !online || (!unknown && (!open || cooldown > 0));
  const answers = unknown?.answers ?? draft;
  const filled = questions.filter(q => answers[q.id]?.trim()).length;
  const status = !online ? '連線中斷' : unknown ? '等待提交確認' : !open ? '已停止收件' : cooldown > 0 ? '冷卻中，可先填寫' : '開放作答';
  async function send(body: any) {
    const request = { ...body, expectedTeamId: body.expectedTeamId ?? who.team_id };
    localStorage.setItem(storage, JSON.stringify(request));
    setUnknown(request);
    try {
      await api('/sessions/' + who.session_id + '/commands', request);
      localStorage.removeItem(storage);
      setUnknown(null);
      await refresh();
    } catch (error) {
      const failure=error as {code?:string;questionIds?:string[]};
      if(failure.code){localStorage.removeItem(storage);setUnknown(null);}
      if(failure.code==='INVALID_ANSWERS'&&Array.isArray(failure.questionIds)){
        const affected=questions.filter(q=>failure.questionIds!.includes(q.id)).map(q=>q.id);
        if(affected.length){rejectedField.current=affected[0];setInvalid(affected);return;}
      }
      throw error;
    }
  }
  return <form className="card league-answer-sheet" onSubmit={e => {
    e.preventDefault();
    if (!disabled) void run(() => send(unknown ?? { requestId: crypto.randomUUID(), roundId: round.id, action: 'submit', answers: draft }));
  }}>
    <div className="league-sheet-heading"><h3>本組作答</h3>
      <span className="league-state" data-tone={!online || !open || unknown ? 'locked' : cooldown > 0 ? 'waiting' : 'open'}>
        <Icon name={!online || !open || unknown ? 'lock' : cooldown > 0 ? 'clock' : 'flag'}/>{status}
      </span>
    </div>
    <p>和組員討論，一次送出完整題組。任一人送出後，全組同步鎖定。</p>
    {round.cooldown && <p className="league-callout" data-tone="waiting">本組冷卻 {(round.cooldown.durationMs / 1000).toFixed(1)} 秒{cooldownDetails(round.cooldown)}</p>}
    {questions.map(q => <div key={q.id} className="question-field">
      <label htmlFor={'answer-' + q.id} className="league-q-label">小題 {q.label}</label><QuestionText id={'prompt-' + q.id} prompt={q.prompt}/>
      <textarea id={'answer-' + q.id} aria-invalid={invalid.includes(q.id)} aria-describedby={'prompt-' + q.id+(invalid.includes(q.id)?' error-'+q.id:'')} required maxLength={2000} value={answers[q.id] ?? ''} disabled={!!unknown || !open} onChange={e=>{
        const next={...draft,[q.id]:e.target.value};setDraft(next);
        setInvalid(current=>current.filter(id=>id!==q.id));
        try{sessionStorage.setItem(draftSlot,JSON.stringify({scope:storage,answers:next}));}catch{/* Typing still works without storage. */}
      }}/>
      {invalid.includes(q.id)&&<p id={'error-'+q.id} className="field-error">請填寫答案。空白或未被接受的符號無法送出。</p>}
    </div>)}
    {unknown && <p className="league-callout" data-tone="waiting">上次送出的結果尚待確認。重試會沿用同一份答案。</p>}
    {!!invalid.length&&<p role="alert" className="field-error">請修改小題 {questions.filter(q=>invalid.includes(q.id)).map(q=>q.label).join('、')}，再送出本組答案。</p>}
    <div className="league-submit-bar"><span>已填 <b>{filled}／{questions.length}</b> 小題</span>
      <button disabled={disabled}>{busy ? '送出中…' : unknown ? '查詢／重試原提交' : cooldown > 0 && open ? '冷卻中 · ' + cooldown + ' 秒' : '送出本組答案'}</button>
    </div>
  </form>;
}
