import {test,expect} from '@playwright/test';
import {createRoom, enterTeacher} from '../helpers/teacher-page.js';

test('AI 預覽可修改採用，保留老師答案與不確定題目，儲存後重新載入仍保留',async({page})=>{
 await page.route('**/api/sessions/*/ai-settings',route=>route.fulfill({json:{configured:true,model:'test-model',batchSize:20}}));
 await page.route('**/api/sessions/*/ai-answers',route=>{
  const body=route.request().postDataJSON();expect(body.questions).toHaveLength(2);
  expect(body.context).toBe('自然科');
  return route.fulfill({json:{model:'test-model',suggestions:body.questions.map((q:any,i:number)=>({questionId:q.id,primaryAnswer:i?null:'H2O',accepted:i?[]:['水'],note:i?'缺少圖片，請老師核對':'請核對化學式'}))}});
 });
 await enterTeacher(page);await createRoom(page,'AI 預覽教室');
 await page.getByLabel('選擇學習單').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('1 + 1 = ___。\n水的化學式 ___。\n圖中的構造是 ___。')});
 await page.getByText('用 AI 建議標準答案（選用）',{exact:true}).click();
 const keys=page.getByLabel('主要標準答案（可留空）');await expect(keys).toHaveCount(3);await keys.nth(0).fill('2');
 await page.getByLabel('補充教學背景（選填）').fill('自然科');await page.getByRole('button',{name:'AI 產生未填答案',exact:true}).click();
 await expect(page.getByLabel('AI 建議答案 1',{exact:true})).toHaveValue('H2O');await expect(keys.nth(1)).toHaveValue('');
 await page.getByLabel('AI 建議答案 1',{exact:true}).fill('H₂O');await page.getByLabel('AI 可接受寫法 1（每行一個）').fill('H2O');
 await page.getByRole('button',{name:'採用建議到答案欄'}).click();
 await expect(keys.nth(0)).toHaveValue('2');await expect(keys.nth(1)).toHaveValue('H₂O');await expect(keys.nth(2)).toHaveValue('');
 await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await expect(page.getByText('設定已儲存，預覽已確認。')).toBeVisible();
 await page.reload();await expect(keys.nth(1)).toHaveValue('H₂O');await expect(page.getByLabel('其他可接受寫法（每行一個）').nth(1)).toHaveValue('H2O');
});

test('未設定模型金鑰時顯示設定提示，不能呼叫 AI',async({page})=>{
 await page.route('**/api/sessions/*/ai-settings',route=>route.fulfill({json:{configured:false,model:'test-model',batchSize:20}}));
 await enterTeacher(page);await createRoom(page,'未設定 AI');
 await page.getByLabel('選擇學習單').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('填空 ___')});
 await page.getByText('用 AI 建議標準答案（選用）',{exact:true}).click();
 await expect(page.getByRole('button',{name:'AI 產生未填答案'})).toBeDisabled();await expect(page.getByText(/尚未啟用：請在根目錄/)).toBeVisible();
});
test('API 額度不足會顯示明確提示，保留原有答案並可繼續手動儲存',async({page})=>{
 await page.route('**/api/sessions/*/ai-settings',route=>route.fulfill({json:{configured:true,model:'test-model',batchSize:20}}));
 await page.route('**/api/sessions/*/ai-answers',route=>route.fulfill({status:503,json:{code:'AI_QUOTA_EXHAUSTED',message:'OpenAI API 額度不足，請檢查此金鑰所屬專案的餘額、帳單及用量上限；恢復額度後再產生答案'}}));
 await enterTeacher(page);await createRoom(page,'API 額度不足測試');
 await page.getByLabel('選擇學習單').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('第一題 ___\n第二題 ___')});
 await page.getByText('用 AI 建議標準答案（選用）',{exact:true}).click();
 const keys=page.getByLabel('主要標準答案（可留空）');await expect(keys).toHaveCount(2);await keys.nth(0).fill('老師原答案');
 await page.getByRole('button',{name:'AI 產生未填答案',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('OpenAI API 額度不足');
 await expect(keys.nth(0)).toHaveValue('老師原答案');await expect(keys.nth(1)).toHaveValue('');
 await expect(page.getByRole('button',{name:'採用建議到答案欄'})).toHaveCount(0);
 await keys.nth(1).fill('老師手動補答');await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();
 await expect(page.getByText('設定已儲存，預覽已確認。')).toBeVisible();await page.reload();
 await expect(keys.nth(0)).toHaveValue('老師原答案');await expect(keys.nth(1)).toHaveValue('老師手動補答');
});
