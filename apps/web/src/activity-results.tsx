import {useEffect, useId, useState, type ComponentProps, type CSSProperties, type ReactNode} from 'react';
import type {Leaderboard} from './classroom-summary';
import './awards.css';

type BoardProps = ComponentProps<typeof Leaderboard>;
type ResultProps = Pick<BoardProps, 'rows' | 'teamId'> & {
  progress: Pick<BoardProps['progress'], 'completedGroups' | 'totalQuestions'>;
  children?: ReactNode;
};
const places = [
  {rank: 1, label: '第一名', medal: 'gold'},
  {rank: 2, label: '第二名', medal: 'silver'},
  {rank: 3, label: '第三名', medal: 'bronze'},
] as const;

const revealInterval = 1800;
const motionQuery = '(prefers-reduced-motion: reduce)';
const resultAnchors = ['#settlement-ranking', '#settlement-answers', '#settlement-export'];

function Trophy() {
  return <svg className="award-trophy" viewBox="0 0 100 88" aria-hidden="true">
    <ellipse cx="50" cy="82" rx="25" ry="3" fill="var(--award-line)"/>
    <g fill="none" stroke="var(--award-gold)" strokeWidth="5">
      <path d="M29 17H12v7c0 12 8 20 24 21m36-28h16v7c0 12-8 20-24 21"/>
    </g>
    <path d="M45 50h10v13c0 4 2 6 6 8H39c4-2 6-4 6-8z" fill="var(--trophy-shade)"/>
    <path d="M25 10h50l-3 21c-2 15-12 24-22 24s-20-9-22-24z" fill="var(--award-gold)"/>
    <path d="M25 10h9l2 23c1 8 4 15 7 19-9-4-14-13-15-21z" fill="var(--trophy-highlight)"/>
    <rect x="22" y="7" width="56" height="6" rx="3" fill="var(--trophy-highlight)"/>
    <path d="m50 19 3.2 6.6 7.3 1-5.2 5.1 1.2 7.2-6.5-3.4-6.5 3.4 1.2-7.2-5.2-5.1 7.3-1z" fill="var(--trophy-engraving)"/>
    <rect x="36" y="69" width="28" height="6" rx="2" fill="var(--trophy-highlight)"/>
    <rect x="31" y="75" width="38" height="6" rx="2" fill="var(--trophy-shade)"/>
  </svg>;
}

function Confetti() {
  return <div className="award-confetti" aria-hidden="true">
    {Array.from({length:36}, (_, i) => {
      const direction = i % 2 === 0 ? 1 : -1;
      const style = {
        left: direction === 1 ? '3%' : '97%',
        '--travel': direction * (12 + (i * 17) % 49) + 'cqw',
        '--lift': -(16 + (i * 13) % 38) + 'cqh',
        '--spin': direction * (110 + (i * 47) % 360) + 'deg',
        '--delay': (i * 23) % 200 + 'ms',
      } as CSSProperties;
      return <i key={i} style={style}/>;
    })}
  </div>;
}

export function ActivityResults({rows, progress, teamId, children}: ResultProps) {
  const headingId = useId();
  const own = rows.find(row => row.teamId === teamId);
  const unanimousZero = rows.length > 0 && rows.every(row => row.correctCount === 0);
  const podium = places
    .map(place => ({...place, teams: rows.filter(row => row.rank === place.rank)}))
    .filter(place => place.teams.length > 0);
  const [reduced, setReduced] = useState(() => typeof window === 'undefined' || window.matchMedia(motionQuery).matches);
  const [skipped, setSkipped] = useState(() => typeof window !== 'undefined' && resultAnchors.includes(window.location.hash));
  const [step, setStep] = useState(0);
  const final = reduced || skipped || unanimousZero || step >= podium.length - 1;
  const spotlight = final ? undefined : podium[podium.length - step - 1];
  const celebrating = final && !reduced && !skipped && !unanimousZero && podium.length > 0;

  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    function sync() { setReduced(media.matches); if (media.matches) setSkipped(true); }
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (final) return;
    const timer = window.setTimeout(() => setStep(value => value + 1), revealInterval);
    return () => window.clearTimeout(timer);
  }, [final, step]);

  return (<>
    <section className="awards-stage" aria-labelledby={headingId} data-celebrating={celebrating}>
      {celebrating && <Confetti/>}
      <div className="awards-intro">
        <p className="awards-summary">
          已定案 {progress.completedGroups} 題組<span aria-hidden="true">／</span>共 {progress.totalQuestions} 小題
        </p>
        <h2 id={headingId}>活動結算</h2>
        {final && rows.length > 0 && (
          <p className="awards-message">{unanimousZero
            ? '這次各組都尚未得分。挑一道題，一起找出解法吧！'
            : '給上榜的組別，也給一起思考的全班同學一個掌聲！'}</p>
        )}
      </div>
      <p className="sr-only" role="status" aria-atomic="true">{unanimousZero || !podium.length ? '' :
        (spotlight ?? podium[0]).label + '，' + (spotlight ?? podium[0]).teams.map(team => team.teamName).join('、')}</p>
      {podium.length > 0 ? (
        <ol className="awards-podium" data-places={spotlight ? 1 : podium.length} data-spotlight={!!spotlight} aria-label="前三名組別">
          {(spotlight ? [spotlight] : podium).map(({rank, label, medal, teams}) => (
            <li key={rank} className={`award-place award-${medal}`}>
              {rank === 1 && !unanimousZero ? <div className="award-cup"><Trophy/></div> :
                <div className="award-medal" aria-hidden="true"><span>{rank}</span></div>}
              <div className="award-place-body">
                <h3>{teams.length > 1 ? '並列' : ''}{label}</h3>
                <ul className="award-teams">
                  {teams.map(team => (
                    <li className="award-team" key={team.teamId}>
                      <strong>{team.teamName}</strong>
                      {team.teamId === teamId && <small>（本組）</small>}
                      {team.retired && <small>（已刪除）</small>}
                    </li>
                  ))}
                </ul>
                <p className="award-score">總積分 <b>{teams[0].points}</b> 分</p>
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="awards-message">這場活動已結束，目前沒有組別可列入排名。</p>}
      {!reduced && !unanimousZero && podium.length > 1 && <div className="award-controls">
        <button type="button" onClick={() => {
          if (final) {setStep(0); setSkipped(false);}
          else setSkipped(true);
        }}>{final ? '重播頒獎' : '跳過頒獎'}</button>
      </div>}
      {final && own && (
        <p className="award-own-result">
          <strong>{own.teamName}</strong>
          <span>本組第 {own.rank} 名，答對 {own.correctCount}／{progress.totalQuestions} 小題，累計 {own.points} 分。</span>
          <span>{own.correctCount > 0
            ? '選一道最有把握的題目，把你們的解法說給同學聽吧。'
            : '一起回顧題目，把今天的討論變成下一次的答案。'}</span>
        </p>
      )}
    </section>
    {final && children}
  </>);
}
