import request from 'supertest';

export async function loginTeacher(agent:ReturnType<typeof request.agent>){
 await agent.post('/api/teacher/login').set('Origin','http://localhost:5173').send({username:'teacher',password:process.env.TEACHER_PASSWORD}).expect(200);
}
export async function createTeacherSession(agent:ReturnType<typeof request.agent>,title:string){
 await loginTeacher(agent);
 return agent.post('/api/sessions').set('Origin','http://localhost:5173').send({title}).expect(201);
}
