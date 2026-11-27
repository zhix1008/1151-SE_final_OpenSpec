import {test,expect} from '@playwright/test';
import {enterTeacher,createRoom} from '../helpers/teacher-page.js';

test('共用配色、緊湊側欄控制、分組摘要與 AI 面板在桌面手機一致',async({page})=>{
 test.setTimeout(60000);
 await page.route('**/api/sessions/*/ai-settings',route=>route.fulfill({json:{configured:false,model:'test-model',batchSize:20}}));
 await page.setViewportSize({width:1600,height:1000});await enterTeacher(page);await createRoom(page,'設計系統驗收');
 await expect(page.locator('html')).toHaveCSS('background-color','rgb(252, 245, 230)');
 await expect(page.locator('.workspace-menu')).toHaveCSS('background-color','rgb(252, 245, 230)');
 const active=page.getByRole('navigation',{name:'教室導覽'}).getByRole('button',{name:'目前教室',exact:true});
 await expect(active).toHaveCSS('background-color','rgb(245, 244, 255)');await expect(active).toHaveCSS('color','rgb(37, 35, 99)');
 expect(await active.evaluate(e=>getComputedStyle(e).boxShadow)).toContain('inset');
 const toggle=page.getByRole('button',{name:'收合選單',exact:true});
 expect((await toggle.boundingBox())!.width).toBeLessThanOrEqual(44);await expect(toggle).toHaveCSS('border-top-width','1px');await expect(toggle).toHaveCSS('border-top-color','rgb(222, 216, 205)');
 const nav=page.getByRole('navigation',{name:'教室導覽'});
 await expect(nav.getByRole('button')).toHaveText(['目前教室','我的教室','分組管理','帳號設定']);
 const heights=await nav.getByRole('button').evaluateAll(items=>items.map(item=>item.getBoundingClientRect().height));
 expect(Math.max(...heights)-Math.min(...heights)).toBeLessThan(1);
 const badge=page.locator('.current-room-badge');await expect(badge).toHaveText('目前教室');await expect(badge).toHaveCSS('background-color','rgb(245, 244, 255)');
 expect((await badge.boundingBox())!.x).toBeLessThan((await page.getByRole('heading',{name:'設計系統驗收',exact:true}).boundingBox())!.x);
 expect((await page.locator('.workspace-content').boundingBox())!.width).toBeLessThanOrEqual(1024);
 const card=page.locator('.prep-station').first();await expect(card).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(card).toHaveCSS('background-image','none');await expect(card).toHaveCSS('border-top-width','1px');
 await expect(page.locator('.prep-activation')).toHaveCSS('border-left-width','1px');
 await expect(page.locator('.prep-step').first()).toHaveCSS('background-color','rgb(51, 51, 132)');
 await expect(page.locator('.prep-file-upload')).toHaveCSS('border-top-style','dashed');await expect(page.locator('.prep-file-upload')).toHaveCSS('background-color','rgb(252, 245, 230)');
 await page.getByRole('tab',{name:'2. 分組與名單',exact:true}).click();
 await expect(page.getByLabel('選擇學習單')).toBeHidden();
 await expect(page.locator('.prep-metrics dd')).toHaveText(['0','0']);
 await page.getByRole('tab',{name:'2. 分組與名單'}).press('ArrowLeft');
 await expect(page.getByRole('tab',{name:'1. 匯入學習單',selected:true})).toBeFocused();
 await page.getByLabel('選擇學習單').setInputFiles({name:'theme.txt',mimeType:'text/plain',buffer:Buffer.from('水的化學式 ___。')});
 await page.getByText('用 AI 建議標準答案（選用）',{exact:true}).click();
 await expect(page.getByRole('region',{name:'AI 標準答案'})).toHaveCSS('background-color','rgb(255, 255, 255)');
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'.local/theme-prep-desktop.png',fullPage:true,animations:'disabled'});
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByRole('button',{name:'展開選單',exact:true})).toBeVisible();
 }
 await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'.local/theme-prep-mobile.png',fullPage:true,animations:'disabled'});
});
