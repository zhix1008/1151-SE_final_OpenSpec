export type ClassroomQuestion={id:string;label:string;prompt:string};

export function QuestionText({prompt,id}:{prompt?:string;id?:string}){
 return <p className="question-text" id={id}>{prompt?.trim()||'此小題未提供題目文字'}</p>;
}

export function RoundPrompts({questions}: {questions: ClassroomQuestion[]}) {
 return <section className="round-prompts" data-single={questions.length === 1} aria-label="本題組題目">
   <h3>本題組題目</h3>
   {questions.map(q => <div key={q.id} className="round-prompt">
     <span className="league-q-label">小題 {q.label}</span><QuestionText prompt={q.prompt}/>
   </div>)}
 </section>;
}
