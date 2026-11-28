import { type Page } from '@playwright/test';

export async function teacherIdentity(page:Page){
 const tab=await page.evaluate(()=>sessionStorage.getItem('quiz-teacher-tab'));
 if(!tab)throw new Error('Teacher window has not signed in');
 const response=await page.request.get('/api/me',{headers:{'X-Quiz-View':'teacher','X-Quiz-Teacher-Tab':tab}});
 if(!response.ok())throw new Error('Teacher identity request failed: '+response.status());
 return response.json();
}

export async function enterTeacher(page:Page){
 await page.goto('/');
 await page.getByRole('tab',{name:'我是老師'}).click();
 await page.getByLabel('老師帳號',{exact:true}).fill('teacher');
 await page.getByLabel('老師密碼').fill(process.env.TEACHER_PASSWORD!);
 await page.getByRole('button',{name:'登入老師端'}).click();
}

export async function createRoom(page: Page, title: string) {
 await page.getByRole('button', {name: '建立新教室', exact: true}).click();
 const dialog = page.getByRole('dialog', {name: '建立教室'});
 await dialog.getByLabel('活動名稱').fill(title);
 await dialog.getByRole('button', {name: '建立教室', exact: true}).click();
}
