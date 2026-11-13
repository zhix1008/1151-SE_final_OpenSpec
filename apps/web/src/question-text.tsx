export type ClassroomQuestion={id:string;label:string;prompt:string};

export function QuestionText({prompt,id}:{prompt?:string;id?:string}){
 return <p className="question-text" id={id}>{prompt?.trim()||'此小題未提供題目文字'}</p>;
}
