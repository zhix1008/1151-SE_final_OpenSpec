import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import ExcelJS from 'exceljs';
import {enterTeacher} from '../helpers/teacher-page.js';
test('下載 Excel 分組範本、預覽匯入、管理組碼並讓名單學生加入',async({page,browser})=>{
 test.setTimeout(60000);
 const context=await browser.newContext();
 try{
  await enterTeacher(page);await page.getByLabel('活動名稱').fill('Excel 名單教室');await page.getByRole('button',{name:'建立教室'}).click();
  await page.getByText('Excel 批次匯入分組',{exact:true}).click();
  const download=page.waitForEvent('download');await page.getByRole('link',{name:'下載分組 Excel 範本'}).click();
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await readFile((await (await download).path())!) as any);
  expect(workbook.getWorksheet('填寫說明')).toBeDefined();
  const sheet=workbook.getWorksheet('分組名單')!;expect(sheet.getCell('A1').value).toBe('組別名稱');expect(sheet.getCell('B1').value).toBe('學生姓名');
  const roster=[['甲組','01 小明'],['甲組','02 小華'],['乙組','03 小美'],['甲組','01 小明']];
  roster.forEach((row,index)=>{sheet.getRow(index+2).values=row;});
  const file={name:'班級分組.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await workbook.xlsx.writeBuffer())};
  await page.getByLabel('選擇分組 Excel').setInputFiles(file);
  const preview=page.getByRole('region',{name:'分組匯入預覽'});
  await expect(preview).toContainText('將新增 2 組、3 位學生；略過 1 筆重複學生。');
  await page.getByRole('button',{name:'取消預覽'}).click();await expect(page.getByText('尚未建立組別',{exact:true})).toBeVisible();
  await page.getByLabel('選擇分組 Excel').setInputFiles(file);await page.getByRole('button',{name:'確認匯入分組'}).click();
  await expect(page.getByText('匯入完成：新增 2 組、3 位學生，略過 1 筆重複學生。')).toBeVisible();
  await page.getByRole('button',{name:'開啟分組管理'}).click();
  const management=page.getByRole('region',{name:'分組管理'}),group=management.getByRole('article').filter({has:page.getByRole('heading',{name:'甲組',exact:true})});
  await expect(group.getByText('2 位學生')).toBeVisible();await expect(group.getByText('01 小明',{exact:true})).toBeVisible();
  await group.getByRole('button',{name:'顯示加入碼'}).click();const code=await group.locator('code').innerText();expect(code).toMatch(/^\d{6}$/);
  const student=await context.newPage();await student.goto('/student');await student.getByLabel('組別加入碼').fill(code);await student.getByLabel('你的名稱').fill('01 小明');await student.getByRole('button',{name:'加入課堂'}).click();
  await expect(student.getByText('我的組別：甲組')).toBeVisible();await page.reload();await expect(group.getByText('2 位學生')).toBeVisible();
  await management.getByText('Excel 批次匯入分組',{exact:true}).click();await management.getByLabel('選擇分組 Excel').setInputFiles(file);
  await expect(management.getByRole('region',{name:'分組匯入預覽'})).toContainText('將新增 0 組、0 位學生；略過 4 筆重複學生。');
  await management.getByRole('button',{name:'確認匯入分組'}).click();await expect(management.getByText('匯入完成：新增 0 組、0 位學生，略過 4 筆重複學生。')).toBeVisible();
  await expect(group.getByText('2 位學生')).toBeVisible();
 }finally{await context.close();}
});
