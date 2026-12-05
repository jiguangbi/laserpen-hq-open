import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Cloudflare} from '../cloudflare.mjs';
test('snapshot bucket is preserved during version upload and rollback',async()=>{
 const binding={type:'r2_bucket',name:'SCREEN_SNAPSHOTS',bucket_name:'laserpen-screen-snapshots'};
 let calls=0;const cf=new Cloudflare('isolated-test',{account:'qa',panel:'panel'},{fetcher:async(url,init)=>{calls++;const metadata=JSON.parse(init.body.get('metadata'));assert.deepEqual(metadata.bindings,[binding]);return Response.json({success:true,result:{id:'v2'}});}});
 const saved={name:'panel',settings:{compatibility_date:'2026-11-04',bindings:[binding]},main:'worker.js',modules:[{name:'worker.js',type:'application/javascript+module',bytes:new TextEncoder().encode('export default {}')}]};
 assert.equal(await cf.publish(saved,{}),'v2');assert.equal(await cf.publish(saved,{},saved.modules,saved.main),'v2');assert.equal(calls,2);
 for(const other of [{...binding,bucket_name:'laserpen-source-mirror'},{...binding,name:'OTHER'}])await assert.rejects(cf.publish({...saved,settings:{...saved.settings,bindings:[other]}},{}),/unexpected_snapshot_bucket/);
 assert.equal(calls,2);
});
