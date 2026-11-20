type Progress={currentGroup:number;totalGroups:number;questionStart:number;questionEnd:number;totalQuestions:number;completedGroups:number};
type Standing={teamId:string;teamName:string;correctCount:number;rank:number;retired:boolean};
export function QuestionProgress({progress}:{progress:Progress}){
 if(!progress?.currentGroup)return null;
 return <div className="question-progress" aria-label="作答進度">
  <strong>題組 {progress.currentGroup}／{progress.totalGroups}</strong>
  <span>小題 {progress.questionStart===progress.questionEnd?progress.questionStart:progress.questionStart+'–'+progress.questionEnd}／{progress.totalQuestions}</span>
 </div>;
}
export function Leaderboard({rows,progress,teamId}:{rows:Standing[];progress:Progress;teamId?:string}){
 const own=rows.find(row=>row.teamId===teamId);
 return <section className="card leaderboard" aria-label="組別排名"><h3>組別排名</h3>
  <p>累計答對小題數，同分並列名次。只計入已定案的有效作答，教師補答不加分。</p>
  <p aria-live="polite">已定案 {progress.completedGroups}／{progress.totalGroups} 題組{own?` · 本組第 ${own.rank} 名，答對 ${own.correctCount} 小題`:''}</p>
  {!rows.length?<p>尚未建立組別。</p>:<table><thead><tr><th scope="col">名次</th><th scope="col">組別</th><th scope="col">累計答對小題</th></tr></thead>
   <tbody>{rows.map(row=><tr key={row.teamId} className={row.teamId===teamId?'own-team':''}>
    <td>{row.rank}</td><th scope="row">{row.teamName}{row.teamId===teamId&&<small>（本組）</small>}{row.retired&&<small>（已刪除）</small>}</th><td>{row.correctCount}</td>
   </tr>)}</tbody></table>}
 </section>;
}
