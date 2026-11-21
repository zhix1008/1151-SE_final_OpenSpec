import { type Page } from '@playwright/test';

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
