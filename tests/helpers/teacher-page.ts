import { type Page } from '@playwright/test';

export async function enterTeacher(page:Page){
 await page.goto('/');
 await page.getByRole('link',{name:/我是老師/}).click();
 await page.getByLabel('老師帳號',{exact:true}).fill('teacher');
 await page.getByLabel('老師密碼').fill(process.env.TEACHER_PASSWORD!);
 await page.getByRole('button',{name:'登入老師端'}).click();
}
