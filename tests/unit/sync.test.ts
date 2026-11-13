import { it,expect } from 'vitest';
import { acceptSnapshot } from '../../apps/web/src/api.js';
it('重複與過期快照不倒退，缺口後接受較新完整快照',()=>{
 const current={viewVersion:3,submission:{id:'locked'}};
 expect(acceptSnapshot(current,{viewVersion:2,submission:null})).toBe(current);
 expect(acceptSnapshot(current,current)).toEqual(current);
 expect(acceptSnapshot(current,{viewVersion:7,submission:{id:'locked'}}).viewVersion).toBe(7);
});
