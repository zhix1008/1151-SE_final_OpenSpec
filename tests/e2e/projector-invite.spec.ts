import {test,expect} from '@playwright/test';
import {enterTeacher,createRoom} from '../helpers/teacher-page.js';

test('投影組碼展開收合不重疊，複製與撤銷仍正常',async({page})=>{
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await enterTeacher(page);await createRoom(page,'投影加入碼驗收');
 await page.getByRole('tab',{name:'2. 分組與名單',exact:true}).click();
 await page.getByRole('button',{name:'產生投影加入碼'}).click();
 const panel=page.getByRole('region',{name:'投影加入碼',exact:true}),number=panel.locator('code');
 const code=await number.innerText();expect(code).toMatch(/^\d{6}$/);
 const joined=await page.request.post('/api/join',{headers:{Origin:'http://127.0.0.1:3100','X-Quiz-View':'projector'},data:{code}});expect(joined.status()).toBe(200);
 await panel.getByRole('button',{name:'複製',exact:true}).click();await expect(panel.getByRole('button',{name:'已複製',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(code);
 for(const width of [1280,390,320]){
  await page.setViewportSize({width,height:900});await panel.scrollIntoViewIfNeeded();
  const title=await panel.locator('strong').boundingBox(),close=await panel.getByRole('button',{name:'收起加入碼'}).boundingBox(),digits=await number.boundingBox(),copy=await panel.getByRole('button',{name:'已複製'}).boundingBox(),revoke=await panel.getByRole('button',{name:'撤銷此加入碼'}).boundingBox();
  expect(title!.x+title!.width).toBeLessThanOrEqual(close!.x);expect(digits!.y).toBeGreaterThanOrEqual(close!.y+close!.height);
  expect(digits!.x+digits!.width).toBeLessThanOrEqual(copy!.x);expect(copy!.x+copy!.width).toBeLessThanOrEqual(width-16);expect(revoke!.y).toBeGreaterThanOrEqual(copy!.y+copy!.height);
  expect(await number.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(24);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await panel.screenshot({path:'.local/projector-expanded-mobile.png'});
 await panel.getByRole('button',{name:'收起加入碼'}).click();await expect(number).toBeHidden();
 const reveal=panel.getByRole('button',{name:'顯示加入碼',expanded:false});
 await expect(panel.getByText('供投影裝置輸入並開啟教室畫面')).toBeVisible();
 const title=await panel.locator('.projector-invite-title').boundingBox(),show=await reveal.boundingBox();expect(title!.x+title!.width).toBeLessThanOrEqual(show!.x);
 await panel.screenshot({path:'.local/projector-collapsed-mobile.png'});
 await reveal.click();await expect(number).toHaveText(code);
 await page.setViewportSize({width:1280,height:900});await panel.screenshot({path:'.local/projector-expanded-desktop.png'});
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('Clipboard unavailable'))}}));
 await panel.getByRole('button',{name:'複製',exact:true}).click();await expect(panel.getByLabel('手動複製投影加入碼')).toHaveValue(code);
 await page.evaluate(()=>Reflect.deleteProperty(navigator,'clipboard'));
 await page.getByRole('button',{name:'我的教室',exact:true}).click();
 const room=page.getByRole('article').filter({has:page.getByRole('heading',{name:'投影加入碼驗收',exact:true})});
 for(const layout of ['網格','清單']){
   await page.getByRole('button',{name:layout,exact:true}).click();
   await expect(room.locator('.room-title-code code')).toHaveText(code);
   await page.evaluate(()=>navigator.clipboard.writeText(''));
   await room.getByRole('button',{name:'複製投影碼 '+code}).click();
   await expect(room.getByRole('status')).toHaveText('已複製');
   expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(code);
   await expect(room.locator('code')).toBeVisible();
 }
 await page.getByRole('button',{name:'返回教室',exact:true}).click();
 await panel.getByRole('button',{name:'撤銷此加入碼'}).click();await expect(panel).toHaveCount(0);
 const revoked=await page.request.post('/api/join',{headers:{Origin:'http://127.0.0.1:3100','X-Quiz-View':'projector'},data:{code}});expect(revoked.status()).toBe(401);
 await page.getByRole('button',{name:'我的教室',exact:true}).click();
 await expect(room.locator('.room-title-code')).toHaveText('投影加入碼驗收');
});
