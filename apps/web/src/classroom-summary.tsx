import { Icon } from './ui';
import './league-live.css';

type Progress = { currentGroup: number; totalGroups: number; questionStart: number; questionEnd: number; totalQuestions: number; completedGroups: number };
type Standing = { teamId: string; teamName: string; correctCount: number; points:number; lastCorrect:number; lastBonus:number; rank: number; retired: boolean };

export function QuestionProgress({ progress }: { progress: Progress }) {
  if (!progress?.currentGroup) return null;
  const range = progress.questionStart === progress.questionEnd ? progress.questionStart : progress.questionStart + '–' + progress.questionEnd;
  return <div className="question-progress" role="group" aria-label="作答進度">
    <strong>題組 {progress.currentGroup}／{progress.totalGroups}</strong>
    <span>小題 {range}／{progress.totalQuestions}</span>
  </div>;
}

export function Leaderboard({ rows, progress, teamId }: { rows: Standing[]; progress: Progress; teamId?: string }) {
  const own = rows.find(row => row.teamId === teamId);
  const scored = progress.completedGroups > 0;
  const leaders = scored ? rows.filter(row => row.rank === 1 && row.points > 0) : [];
  const highlighted = own ?? leaders[0];
  return <section className="card leaderboard league-board" aria-label="組別排名">
    <header className="score-cover">
      <div className="score-cover-title"><h3><Icon name="flag"/>組別排名</h3><span>已定案 {progress.completedGroups}／{progress.totalGroups} 題組</span></div>
      <div className="score-highlight" aria-live="polite" aria-atomic="true">
        <div>
          <small>{own ? '我的組別' : leaders.length > 1 ? '並列領先' : leaders.length ? '目前領先' : '全班積分'}</small>
          <p className="score-team-name">{own?.teamName ?? (leaders.length === 1 ? leaders[0].teamName : leaders.length > 1 ? leaders.length + ' 組並列第一' : scored ? '尚無組別得分' : '等待首題組定案')}</p>
          {own && scored && <p>本組第 {own.rank} 名，答對 {own.correctCount} 小題</p>}
        </div>
        {highlighted && <div className="score-total"><small>{own ? '本組積分' : '領先積分'}</small><strong>{highlighted.points}<span> 分</span></strong></div>}
      </div>
    </header>
    {own && scored && <p className="score-breakdown">第 {progress.completedGroups} 題組 +{own.lastCorrect+own.lastBonus} 分｜答對 {own.lastCorrect} 題 +{own.lastCorrect}，{own.lastBonus===2?'搶答第一 +2':own.lastBonus===1?'搶答第二 +1':'速度加分 +0'}</p>}
    <div className="score-body">
    {rows.length === 0 ? <p>尚未建立組別。</p> : <table aria-label="全班積分排名">
      <thead><tr><th scope="col">名次</th><th scope="col">組別</th><th scope="col">答對小題</th><th scope="col">總積分</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.teamId} className={row.teamId === teamId ? 'own-team' : ''}>
        <td><span className="score-place" data-place={scored && row.points > 0 ? row.rank : undefined}>{scored ? row.rank : '—'}</span></td>
        <th scope="row">{row.teamName}{row.teamId === teamId && <small>（本組）</small>}{row.retired && <small>（已刪除）</small>}</th>
        <td>{row.correctCount}</td><td><strong>{row.points}</strong></td>
      </tr>)}</tbody>
    </table>}
    <details className="score-rules"><summary>計分方式</summary><p>每答對一小題得 1 分。當回合答對最多且至少答對一題的組別中，最快加 2 分，第二快加 1 分。總積分相同則並列。</p></details>
    </div>
  </section>;
}
