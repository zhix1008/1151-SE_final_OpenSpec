import {it,expect} from 'vitest';
import {uploadFilename} from '../../apps/server/src/imports/filename.js';

it('還原上傳中文檔名，同時保留正常 Unicode、ASCII 與 Latin-1 名稱',()=>{
 for(const name of ['guided notes_單題_範例.xlsx','學習單_📝.txt']){
  expect(uploadFilename(Buffer.from(name,'utf8').toString('latin1'))).toBe(name);
  expect(uploadFilename(name)).toBe(name);
 }
 for(const name of ['notes.md','café.xlsx'])expect(uploadFilename(name)).toBe(name);
});
