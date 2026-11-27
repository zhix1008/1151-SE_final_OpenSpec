import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { ClassroomTabs } from './classroom-tabs';
import { FinalAnswers } from './final-answers';
import { api } from './api';
import type { Actions } from './main';
import { Leaderboard, QuestionProgress } from './classroom-summary';
import { Review, Student } from './roles';
import { Icon } from './ui';
import { RoundPrompts } from './question-text';

export type HostCommand = (action: string, options?: Record<string, unknown>) => Promise<void>;

type ClassroomProps = Actions & {
  who: any;
  state: any;
  online: boolean;
  command: HostCommand;
  refresh: () => Promise<void>;
};

const phases = {
  PREPARED: { text: '等待開題', tone: 'waiting', icon: 'clock' },
  OPEN: { text: '搶答中', tone: 'open', icon: 'flag' },
  REVIEWING: { text: '老師審核中', tone: 'locked', icon: 'lock' },
  INTERRUPTED: { text: '服務中斷，等待老師處理', tone: 'waiting', icon: 'clock' },
  FINALIZED: { text: '已定案', tone: 'success', icon: 'check' },
} as const;

function HostControls({ state, busy, online, run, command, refresh, showQuestions }: ClassroomProps & { showQuestions: () => void }) {
  const disabled = busy || !online;
  switch (state.round?.status) {
    case 'PREPARED':
      return <div className="toolbar league-round-actions">
        {state.canReturnToPreparation && <button className="secondary" disabled={disabled} onClick={() => void run(async () => {
          await api('/sessions/' + state.sessionId + '/return-to-preparation', { expectedVersion: state.version });
          await refresh();
        })}>返回準備頁</button>}
        <button disabled={disabled} onClick={() => void run(() => command('open'))}>開放搶答<Icon name="arrow"/></button>
      </div>;
    case 'OPEN':
      return <div className="toolbar league-round-actions">
        <button disabled={disabled} onClick={() => void run(() => command('close'))}>結束搶答，開始審核<Icon name="arrow"/></button>
      </div>;
    case 'REVIEWING':
      return <a className="room-nav" href="#review-decision" onClick={showQuestions}>前往審核與定案</a>;
    case 'INTERRUPTED':
      return <div className="toolbar league-round-actions">
        <button disabled={disabled} onClick={() => void run(() => command('recover', { recovery: 'review' }))}>保留作答並續審</button>
        <button className="secondary" disabled={disabled} onClick={() => {
          if (window.confirm('作廢本次搶答並建立新嘗試？')) void run(() => command('recover', { recovery: 'restart' }));
        }}>作廢並重新開題</button>
      </div>;
    default:
      return null;
  }
}

type ProjectorTeam = { id: string; name: string; submitted: boolean; offset_ms?: number | string };

function ProjectorWall({ teams, status }: { teams: ProjectorTeam[]; status?: string }) {
  const count = teams.filter(team => team.submitted).length;
  const waiting = status === 'OPEN' ? '等待作答' : status === 'PREPARED' || !status ? '等待開題' : '尚未提交';
  return <section className="league-wall card" aria-label="教室戰況">
    <div className="league-wall-summary">
      <h3>已作答 <b>{count}</b>／{teams.length} 組</h3>
      {teams.length > 0 && <progress aria-label="各組提交進度" value={count} max={teams.length}/>}
    </div>
    {teams.length === 0 ? <p>尚未建立組別。</p> : <div className="league-team-grid">
      {teams.map(team => <article key={team.id} className="league-team" data-submitted={team.submitted}>
        <span className="league-team-icon" aria-hidden="true"><Icon name={team.submitted ? 'lock' : 'clock'}/></span>
        <h3>{team.name}</h3>
        <p key={String(team.submitted)} className="league-team-stamp">{team.submitted ? '已鎖定送出' : waiting}</p>
        {team.submitted && <strong className="league-team-time">{(Number(team.offset_ms) / 1000).toFixed(3)} 秒</strong>}
      </article>)}
    </div>}
  </section>;
}

export function LiveClassroom(props: ClassroomProps) {
  const { state, who, busy, online, run, command, refresh } = props;
  const round = state.round;
  const [tab, setTab] = useState(0);
  useEffect(() => {
    if (round?.status === 'OPEN') setTab(0);
  }, [round?.status]);
  const questions = who.role === 'teacher'
    ? <Review state={state} busy={busy || !online} run={run} command={command}/>
    : <Student key={[who.id,who.team_id,round?.id].join('/')} who={who} state={state} online={online} busy={busy} run={run} refresh={refresh}/>;
  const phase = phases[round?.status as keyof typeof phases];

  return <div className="league-live">
    {round && <section className="round-title league-round" aria-label="目前題組">
      {who.role !== 'projector' && <div className="league-round-number" key={round.id}>
        <p>目前題組</p>
        <h2>{round.label}</h2>
      </div>}
      <div className="league-round-info">
        {phase && <span className="league-state" data-tone={phase.tone} aria-live="polite">
          <Icon name={phase.icon}/>{phase.text}
        </span>}
        <QuestionProgress progress={state.progress}/>
      </div>
      {who.role === 'teacher' && <HostControls {...props} showQuestions={() => flushSync(() => setTab(0))}/>}
    </section>}
    {who.role !== 'projector' && (state.status === 'ACTIVE'
      ? <ClassroomTabs label="搶答控制台" labels={['題目', '組別排名', '題目答案']} selected={tab} onSelect={setTab}
          panels={[questions, <Leaderboard rows={state.leaderboard ?? []} progress={state.progress} teamId={who.team_id}/>,
            <FinalAnswers results={state.results}/>]}/>
      : questions)}
    {who.role === 'projector' && (round
      ? <>{round.openedAt != null && <RoundPrompts questions={round.questions}/>}
          <ProjectorWall teams={state.teams ?? []} status={round.status}/></>
      : <section className="league-wall card"><h3>等待老師啟用活動</h3><p>活動啟用後將顯示各組的搶答狀態。</p></section>)}
  </div>;
}
