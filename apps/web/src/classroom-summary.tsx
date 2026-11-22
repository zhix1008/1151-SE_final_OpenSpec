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
  return <section className="card leaderboard league-board" aria-label="組別排名">
    <div className="league-board-heading">
      <h3><Icon name="flag"/> 組別排名</h3>
      <span>已定案 {progress.completedGroups}／{progress.totalGroups} 題組</span>
    </div>
    <p>每答對一小題得 1 分。當回合答對最多且至少答對一題的組別中，最快加 2 分，第二快加 1 分。總積分相同則並列。</p>
    {own && <div aria-live="polite"><p className="league-state" data-tone="success">本組第 {own.rank} 名，答對 {own.correctCount} 小題，累計 {own.points} 分</p>
      {progress.completedGroups>0&&<p>第 {progress.completedGroups} 題組 +{own.lastCorrect+own.lastBonus} 分｜答對 {own.lastCorrect} 題 +{own.lastCorrect}，{own.lastBonus===2?'搶答第一 +2':own.lastBonus===1?'搶答第二 +1':'速度加分 +0'}</p>}
    </div>}
    {rows.length === 0 ? <p>尚未建立組別。</p> : <table>
      <thead><tr><th scope="col">名次</th><th scope="col">組別</th><th scope="col">累計答對小題</th><th scope="col">總積分</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.teamId} className={row.teamId === teamId ? 'own-team' : ''}>
        <td>{row.rank}</td>
        <th scope="row">{row.teamName}{row.teamId === teamId && <small>（本組）</small>}{row.retired && <small>（已刪除）</small>}</th>
        <td>{row.correctCount}</td><td><strong>{row.points}</strong></td>
      </tr>)}</tbody>
    </table>}
  </section>;
}
