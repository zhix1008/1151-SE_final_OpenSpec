import { QuestionText } from './question-text';
import { Icon } from './ui';

const sources = {
  student: '學生答案', teacher_correction: '教師補正',
  teacher_no_winner: '教師提供答案（無組別答對）', unanswered: '未補答（無組別答對）',
};
type FinalAnswer = {
  round_id: string; question_id: string; label: string; question_label: string;
  prompt?: string; answer: string | null; source: keyof typeof sources; winning_team?: string;
};

export function FinalAnswers({ results = [], showPrompts = true, id }: {
  results?: FinalAnswer[]; showPrompts?: boolean; id?: string;
}) {
  const rounds = new Map<string, FinalAnswer[]>();
  for (const result of results) {
    const group = rounds.get(result.round_id);
    if (group) group.push(result);
    else rounds.set(result.round_id, [result]);
  }
  return <section className="card final-answers" id={id} aria-label="已定案答案">
    <header className="answerbook-heading">
      <h3><Icon name="check"/>已定案答案</h3>
      <span>{rounds.size} 題組 · {results.length} 小題</span>
    </header>
    {results.length ? <div className="answerbook-groups">{Array.from(rounds.values()).reverse().map(group =>
      <section key={group[0].round_id} className="answerbook-group">
        <header><h4>題組 {group[0].label}</h4>
          <small>{group[0].winning_team ? '得標組：' + group[0].winning_team : '無組別得標'}</small>
        </header>
        {group.map(result => <article key={result.question_id} className="answerbook-entry" data-source={result.source}>
          <div className="answerbook-prompt"><small>小題 {result.question_label}</small>
            {showPrompts && <QuestionText prompt={result.prompt}/>}
          </div>
          <div className="answerbook-value">
            <small>{sources[result.source]}</small>
            <p className="answer">{result.source === 'unanswered' ? '（留白）' : result.answer}</p>
          </div>
        </article>)}
      </section>)}</div> : <div className="answerbook-empty"><Icon name="clock"/><div><strong>目前尚無已定案答案</strong><p>老師定案後，可在這裡對照題目與答案。</p></div></div>}
  </section>;
}
