import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port=18787;
const data=mkdtempSync(join(tmpdir(),'resellledger-'));
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DATA_DIR:data},stdio:['ignore','pipe','inherit']});
const base='http://127.0.0.1:'+port;
async function get(path) {
  const response=await fetch(base+path);
  assert.equal(response.status,200,path);
  return response.text();
}
async function post(path,fields,expected=303) {
  const body=fields instanceof FormData?fields:new URLSearchParams(fields);
  const result=await fetch(base+path,{method:'POST',body,redirect:'manual'});
  assert.equal(result.status,expected,path+' '+await result.text());
  return result.headers.get('location');
}
try {
  await new Promise((resolve,reject)=>{
    child.stdout.once('data',resolve);
    child.once('exit',()=>reject(new Error('Server exited')));
    child.once('error',reject);
  });
  assert.match(await get('/'),/<h1>工作台<\/h1>/);
  assert.match(await get('/orders'),/平台直发/);
  const product=new FormData();
  product.set('sku','A1');
  product.set('name','测试商品');
  product.set('image',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kvtkAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'test.png');
  await post('/inventory',product);
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format();
  const month=day.slice(0,7);
  const exportSale='/export?month='+month+'&type=sale';
  await post('/purchases',{day,source:'来源',freight:'10',product:'1',qty:'2',price:'100',allocation:''});
  assert.match(await get('/purchases'),/href="\/purchases\/1\/edit"/);
  assert.match(await get('/purchases/1/edit'),/value="100\.00"/);
  const correctedPurchase={day,source:'修正货源',freight:'15',product:'1',qty:'3',price:'120',allocation:''};
  assert.equal(await post('/purchases/1/edit',correctedPurchase),'/purchases');
  assert.match(await get('/inventory'),/<td>3<\/td><td>0<\/td><td>0<\/td>/);
  assert.match(await get('/reports?month='+month),/¥375\.00/);
  assert.match(await get('/orders'),/卖家运费（包邮）/);
  const sale=await post('/orders',{day,number:'SALE-1',type:'sale',lot:'1',qty:'1',confirm:'on',amount:'180',fee:'2',freight:'10',carrier:'中通快递',tracking:'73738717039314'});
  assert.match(await get(sale),/value="中通快递" selected/);
  assert.match(await get(sale),/name="tracking" value="73738717039314"/);
  assert.doesNotMatch(await get(sale),/物流轨迹|刷新物流/);
  await post(sale+'/tracking',{},404);
  assert.match(await get('/orders'),/中通快递<\/td><td>73738717039314/);
  const test=await post('/orders',{day,number:'TEST-1',type:'test',lot:'1',qty:'1',confirm:'on',amount:'180',freight:'8'});
  assert.match(await get(sale),/name="freight" value="10\.00"/);
  assert.match(await get(test),/name="freight" value="8\.00"/);
  const cancel=await post('/orders',{day,number:'TEST-2',type:'test',lot:'1',qty:'1',confirm:'on'});
  assert.match(await get('/inventory'),/<td>2<\/td><td>1<\/td><td>0<\/td>/);
  const reserved=await post('/orders',{day,number:'RESERVED',type:'sale',lot:'1',qty:'2',confirm:'on'});
  await post('/orders',{day,number:'FAIL-1',type:'sale',lot:'1',qty:'1',confirm:'on'},400);
  await post(reserved+'/cancel',{});
  await post(cancel+'/cancel',{});
  for(const path of [sale,test]) {
    const shipping={day,carrier:'快递',tracking:'123',payer:'seller'};
    if(path===test) shipping.freight='10';
    await post(path+'/shipping',shipping);
    await post(path+'/complete',{day});
  }
  assert.doesNotMatch(await get('/orders'),/FAIL-1/);
  const commercial=await get(exportSale);
  assert.match(await get('/purchases/1/edit'),/已关联订单/);
  await post('/purchases/1/edit',{...correctedPurchase,source:'不应写入',qty:'4'},400);
  assert.doesNotMatch(await get('/purchases'),/不应写入/);
  const reportForm=new FormData();
  for(const [key,value] of Object.entries({...correctedPurchase,note:'已核对'})) reportForm.set(key,value);
  reportForm.set('report_image',product.get('image'));
  reportForm.set('product_image',product.get('image'));
  reportForm.append('product_image',product.get('image'));
  await post('/purchases/1/edit',reportForm);
  const reportImage=(await get('/purchases/1/edit')).match(/href="(\/image-preview\/[^"]+)">查看已上传报告/)[1];
  const preview=await get(reportImage);
  assert.match(preview,/<body class="image-preview">/);
  const original=preview.match(/<img src="(\/images\/[^"]+)"/)[1];
  assert.equal((await fetch(base+original)).headers.get('content-type'),'image/png');
  assert.equal((await get('/purchases/1/edit')).match(/alt="查看商品原图"/g).length,2);
  await post('/purchases/1/edit',{...correctedPurchase,note:'已核对'});
  assert.ok((await get('/purchases/1/edit')).includes(reportImage));
  assert.match(await get('/purchases'),/已核对/);
  assert.ok(commercial.includes('"SALE-1","'+day+'","成交","180","0","125","10","2","43"'));
  assert.doesNotMatch(commercial,/TEST-/);
  assert.ok((await get('/export?month='+month+'&type=test')).includes('"TEST-1","'+day+'","刷单","180","1","10"'));
  await post(sale+'/add',{day,line:'1',qty:'0',refund:'15'});
  await post(sale+'/refund',{return_id:'1'});
  assert.match(await get(exportSale),/"退款","0","15","0","0","0","-15"/);
  await post(sale+'/add',{day,line:'1',qty:'1',refund:'165',freight:'8'});
  await post(sale+'/receive',{return_id:'2'});
  assert.match(await get('/inventory'),/<td>2<\/td><td>0<\/td><td>1<\/td>/);
  await post(sale+'/inspect',{return_id:'2',good:'1',result:'完好'});
  assert.match(await get('/inventory'),/<td>3<\/td><td>0<\/td><td>0<\/td>/);
  const beforeEdit=await get('/inventory');
  const image=beforeEdit.match(/\/images\/[a-f0-9-]+\.png/)[0];
  assert.match(beforeEdit,/href="\/inventory\/1\/edit"/);
  assert.match(await get('/inventory/1/edit'),/value="A1"/);
  assert.equal(await post('/inventory/1/edit',{sku:'A2',name:'更新商品',location:'货架 B'}),'/inventory');
  const edited=await get('/inventory');
  assert.ok(edited.includes(image));
  assert.match(edited,/更新商品.*A2.*<td>3<\/td><td>0<\/td><td>0<\/td>.*货架 B/);
  assert.match(await get(sale),/更新商品/);
  assert.equal(await post('/inventory/1/edit',{sku:'A2',name:'更新商品',location:'货架 B',remove_image:'on'}),'/inventory');
  assert.ok(!(await get('/inventory')).includes(image));
  assert.match(await get(exportSale),/"退货入库","0","0","-125","0","0","125"/);
  await post(test+'/type',{type:'sale'},400);
  await post(test+'/shipping',{day,carrier:'快递',tracking:'456',freight:'12',payer:'seller'});
  assert.match(await get('/audit'),/456/);
  for(const path of ['/','/purchases','/orders/1','/after-sales','/reports?month='+month]) await get(path);
  const direct=await post('/orders',{day,number:'DIRECT-1',type:'sale',fulfillment:'direct',platform:'京东',
    supplier_number:'JD-123',direct_name:'平台商品',direct_qty:'2',direct_cost:'180',amount:'229',confirm:'on'});
  assert.match(await get(direct),/京东直发 · 采购单号 JD-123/);
  await post(direct+'/shipping',{day,carrier:'京东快递',tracking:'JD10001',payer:'seller'});
  await post(direct+'/complete',{day});
  assert.ok((await get(exportSale)).includes('"DIRECT-1","'+day+'","成交","229","0","180","0","0","49"'));
  assert.match(await get('/inventory'),/<td>3<\/td><td>0<\/td><td>0<\/td>/);
  const directLine=(await get(direct)).match(/name="line" required><option value="(\d+)"/)[1];
  await post(direct+'/add',{day,line:directLine,qty:'0',refund:'10'});
  assert.match(await get('/after-sales'),/平台商品/);
  console.log('HTTP acceptance passed');
} finally {
  child.kill();
}
