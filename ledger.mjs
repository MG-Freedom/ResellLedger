import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const data = process.env.DATA_DIR ?? 'data';
mkdirSync(data, {recursive:true});
export const db = new DatabaseSync(join(data, 'ledger.sqlite'));
db.exec(`
PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, sku TEXT UNIQUE NOT NULL, name TEXT NOT NULL, model TEXT, grade TEXT, flaws TEXT, location TEXT, image TEXT);
CREATE TABLE IF NOT EXISTS official_products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, sale_price INTEGER NOT NULL, supplier_price INTEGER NOT NULL, url TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auction_templates(id INTEGER PRIMARY KEY, name TEXT NOT NULL, settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, day TEXT, source TEXT, freight INTEGER, extra INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS purchase_reports(purchase_id INTEGER PRIMARY KEY REFERENCES purchases, image TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS purchase_images(purchase_id INTEGER PRIMARY KEY REFERENCES purchases, image TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS purchase_photos(purchase_id INTEGER NOT NULL REFERENCES purchases, image TEXT NOT NULL, UNIQUE(purchase_id,image));
INSERT OR IGNORE INTO purchase_photos(purchase_id,image) SELECT purchase_id,image FROM purchase_images;
CREATE TABLE IF NOT EXISTS lots(id INTEGER PRIMARY KEY, purchase INTEGER REFERENCES purchases, product INTEGER REFERENCES products, qty INTEGER, price INTEGER, allocation INTEGER, available INTEGER, held INTEGER DEFAULT 0, inspection INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, day TEXT, buyer TEXT, type TEXT, amount INTEGER, buyer_freight INTEGER, fee INTEGER, extra INTEGER, note TEXT, status TEXT DEFAULT 'draft', completed TEXT, shipped TEXT, carrier TEXT, tracking TEXT, freight INTEGER DEFAULT 0, payer TEXT DEFAULT 'seller', subsidy INTEGER DEFAULT 0, shipping_note TEXT);
CREATE TABLE IF NOT EXISTS lines(id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders, lot INTEGER REFERENCES lots, qty INTEGER, cost INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS direct_shipments(order_id INTEGER PRIMARY KEY REFERENCES orders, platform TEXT NOT NULL, supplier_number TEXT, product_name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_deadlines(order_id INTEGER PRIMARY KEY REFERENCES orders, due TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS returns(id INTEGER PRIMARY KEY, line INTEGER REFERENCES lines, day TEXT, refund INTEGER, freight INTEGER, qty INTEGER, status TEXT, note TEXT, result TEXT, recovered INTEGER DEFAULT 0, inspected TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, entity TEXT, ref INTEGER, change TEXT);
CREATE TABLE IF NOT EXISTS stock_movements(id INTEGER PRIMARY KEY, lot INTEGER REFERENCES lots, day TEXT, quantity INTEGER);
CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY CHECK(id=1), password TEXT NOT NULL);
`);
export const all = (sql,...args) => db.prepare(sql).all(...args);
export const one = (sql,...args) => db.prepare(sql).get(...args);
export const run = (sql,...args) => db.prepare(sql).run(...args);
export function transaction(action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch(error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:process.env.TZ ?? 'Asia/Shanghai'}).format();
export const audit = (entity,ref,change) => run('INSERT INTO audit(entity,ref,change) VALUES (?,?,?)',entity,ref,change);
export function check(condition,message) { if (!condition) throw new Error(message); }
export function integer(value,minimum=0) {
  check(/^\d+$/.test(String(value)) && Number(value)>=minimum && Number(value)<=1000000,'请输入有效数量');
  return Number(value);
}
export function money(value='') {
  const input = String(value || '0');
  check(/^\d{1,8}(\.\d{1,2})?$/.test(input),'金额须为非负数，最多两位小数');
  return Math.round(Number(input)*100);
}
export function saveAuctionTemplate(form,id) {
  const name=form.get('template_name')?.trim();
  check(name&&name.length<=100,'请输入模板名称，最多 100 个字');
  const names=form.getAll('auction_product');
  const quantities=form.getAll('auction_qty');
  const prices=form.getAll('auction_sale');
  const retailPrices=form.getAll('auction_retail');
  check(names.length&&[quantities,prices,retailPrices].every(values=>values.length===names.length),'商品明细不完整');
  const optionalAmount=value=>value===''?null:money(value);
  const settings=JSON.stringify({
    bid:optionalAmount(form.get('auction_bid')),
    extra:optionalAmount(form.get('auction_extra')),
    shipping:optionalAmount(form.get('auction_shipping')),
    rate:optionalAmount(form.get('auction_rate')),
    lines:names.map((product,index)=>[
      product.trim(),quantities[index]===''?'':integer(quantities[index],1),optionalAmount(prices[index]),optionalAmount(retailPrices[index])
    ])
  });
  check(form.get('auction_rate')===''||money(form.get('auction_rate'))<=10000,'平台费率不能超过 100%');
  if(id) {
    check(run('UPDATE auction_templates SET name=?,settings=? WHERE id=?',name,settings,id).changes,'拍卖模板不存在');
    return id;
  }
  return Number(run('INSERT INTO auction_templates(name,settings) VALUES (?,?)',name,settings).lastInsertRowid);
}
export function saveOfficialProducts(form,id) {
  const keys=['variant','sale_price','supplier_price','url'];
  const columns=keys.map(key=>form.getAll(key));
  const ids=form.getAll('variant_id');
  check(ids.length&&columns.every(values=>values.length===ids.length),'规格明细不完整');
  const selected=id?one('SELECT name FROM official_products WHERE id=?',id):null;
  check(!id||selected,'直发商品不存在');
  const existing=selected?all('SELECT id FROM official_products WHERE name=?',selected.name):[];
  const submitted=ids.filter(Boolean).map(Number);
  check(submitted.length===existing.length&&existing.every(item=>submitted.includes(item.id)),'规格已变更，请重新打开编辑页面');
  ids.forEach((variantId,index)=>{
    const variant=new URLSearchParams({name:required(form.get('name'))});
    keys.forEach((key,column)=>variant.set(key,columns[column][index]));
    saveOfficialProduct(variant,variantId?Number(variantId):undefined);
  });
}
function saveOfficialProduct(form,id) {
  const name=required(form.get('name'));
  const variant=form.get('variant')?.trim()??'';
  const sale=money(required(form.get('sale_price')));
  const supplier=money(required(form.get('supplier_price')));
  let url;
  try { url=new URL(required(form.get('url'))); }
  catch { throw new Error('请输入有效的官网链接'); }
  check(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'请输入有效的官网链接');
  const fields=[name,variant,sale,supplier,url.href];
  if(id) {
    check(run('UPDATE official_products SET name=?,variant=?,sale_price=?,supplier_price=?,url=? WHERE id=?',...fields,id).changes,'直发商品不存在');
  } else {
    id=Number(run('INSERT INTO official_products(name,variant,sale_price,supplier_price,url) VALUES (?,?,?,?,?)',...fields).lastInsertRowid);
  }
  audit('官网直发商品',id,'保存 '+name);
}
export function date(value) {
  const parsed = new Date(value);
  check(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(+parsed) && parsed.toISOString().slice(0,10)===value,'请选择有效日期');
  return value;
}
export function required(value) {
  check(value?.trim(),'请填写必填信息');
  return value.trim();
}
export const directPlatforms=['京东','淘宝','其他平台'];
export const beijingMinute=(now=Date.now())=>new Date(now+8*60*60*1000).toISOString().slice(0,16);
const autoCompleteTime="strftime('%Y-%m-%dT%H:%M',o.day||'T'||COALESCE(o.ordered_time,'23:59'),'+5 days','+10 minutes')";
export const listOrders=()=>all(`SELECT o.*,d.platform,${autoCompleteTime} AS auto_complete_at FROM orders o
  LEFT JOIN direct_shipments d ON d.order_id=o.id ORDER BY o.day DESC, o.ordered_time DESC, o.id DESC`);
export const order = id => one(`SELECT o.*,d.platform,d.supplier_number,${autoCompleteTime} AS auto_complete_at FROM orders o
  LEFT JOIN direct_shipments d ON d.order_id=o.id WHERE o.id=?`,id);
export const lines = id => all('SELECT l.*,COALESCE(p.name,d.product_name) AS name,p.sku,i.warranty,b.purchase,b.qty AS batch_qty,b.price,b.allocation FROM lines l LEFT JOIN lots b ON b.id=l.lot LEFT JOIN purchases i ON i.id=b.purchase LEFT JOIN products p ON p.id=b.product LEFT JOIN direct_shipments d ON d.order_id=l.order_id WHERE l.order_id=? ORDER BY l.id',id);
export const returns = id => all('SELECT r.*,COALESCE(p.name,d.product_name) AS name FROM returns r JOIN lines l ON l.id=r.line LEFT JOIN lots b ON b.id=l.lot LEFT JOIN products p ON p.id=b.product LEFT JOIN direct_shipments d ON d.order_id=l.order_id WHERE l.order_id=? ORDER BY r.id DESC',id);
export const shipmentCost=(line,batch)=>line.qty*batch.price+Math.round(line.qty*batch.allocation/batch.batch_qty);
export function batchIssue(batch) {
  return [batch.return_status==='repair'?'需要维修':'',batch.functional_issue?.trim()].filter(Boolean).join(' · ');
}
function checkSaleBatch(lot) {
  const batch=one('SELECT p.return_status,p.functional_issue FROM lots b JOIN purchases p ON p.id=b.purchase WHERE b.id=?',lot);
  check(batch,'商品批次不存在');
  check(!['pending','returned'].includes(batch.return_status),'批次 '+lot+' 已登记进货退货，请更换商品批次');
  const issue=batchIssue(batch);
  check(!issue,'批次 '+lot+' '+issue+'，请更换商品批次');
}
function stock(lot,available,held,inspection,reason,day=today()) {
  const result = run('UPDATE lots SET available=available+?,held=held+?,inspection=inspection+? WHERE id=? AND available+?>=0 AND held+?>=0 AND inspection+?>=0',available,held,inspection,lot,available,held,inspection);
  check(result.changes,'库存不足或状态已经变更');
  const quantity=available+held+inspection;
  if(quantity) run('INSERT INTO stock_movements(lot,day,quantity) VALUES (?,?,?)',lot,day,quantity);
  audit('批次',lot,reason+'，可售 '+available+'，占用 '+held+'，待检查 '+inspection);
}
export const purchaseRecord=id=>one(`SELECT p.*,r.image AS report_image FROM purchases p
  LEFT JOIN purchase_reports r ON r.purchase_id=p.id WHERE p.id=?`,id);
export const purchasePhotos=id=>all('SELECT image FROM purchase_photos WHERE purchase_id=? ORDER BY rowid',id);
export const purchaseLots=id=>all(`SELECT b.*,EXISTS(SELECT 1 FROM lines l WHERE l.lot=b.id) AS linked,
  (SELECT COUNT(*) FROM returns r JOIN lines l ON l.id=r.line
    WHERE l.lot=b.id AND r.qty>0 AND r.status IN ('inspection','closed')) AS customer_returns,
  (SELECT COUNT(*) FROM returns r JOIN lines l ON l.id=r.line
    WHERE l.lot=b.id AND r.qty>0 AND r.status='open') AS pending_customer_returns
  FROM lots b WHERE b.purchase=? ORDER BY b.id`,id);
export const purchaseReturnStatuses=new Map([['none','未登记退货'],['pending','退货处理中'],['returned','已退货'],['repair','需要维修']]);
export function deleteProduct(id) {
  const product=one('SELECT name FROM products WHERE id=?',id);
  check(product,'商品不存在');
  check(!one('SELECT 1 FROM lots WHERE product=? LIMIT 1',id),'已有进货记录的商品不能删除');
  run('DELETE FROM products WHERE id=?',id);
  audit('商品',id,'删除商品 '+product.name);
}
export function deletePurchase(id) {
  check(purchaseRecord(id),'进货单不存在');
  check(!purchaseLots(id).some(batch=>batch.linked),'已关联订单的进货单不能删除');
  run('DELETE FROM stock_movements WHERE lot IN (SELECT id FROM lots WHERE purchase=?)',id);
  run('DELETE FROM lots WHERE purchase=?',id);
  run('DELETE FROM purchase_photos WHERE purchase_id=?',id);
  run('DELETE FROM purchase_images WHERE purchase_id=?',id);
  run('DELETE FROM purchase_reports WHERE purchase_id=?',id);
  run('DELETE FROM purchases WHERE id=?',id);
  audit('进货单',id,'删除进货单并撤销入库');
}
const purchaseSerialKey=note=>(note??'').trim().replace(/^SN\s*(?:码)?\s*[:：]\s*/i,'').toUpperCase();

export function purchase(form,editId) {
  const existing=editId===undefined?null:purchaseRecord(editId);
  check(editId===undefined||existing,'进货单不存在');
  const batches=existing?purchaseLots(editId):[];
  const ids = form.getAll('product');
  check(ids.length>0 && ids.length<=100,'请填写进货明细');
  const quantities = form.getAll('qty').map(value=>integer(value,1));
  const prices = form.getAll('price').map(money);
  const batchFlaws=form.getAll('batch_flaws');
  const salePrices=form.getAll('sale_price');
  const freight = money(form.get('freight'));
  const extra = form.has('extra')?money(form.get('extra')):existing?.extra??0;
  const overrides = form.has('allocation')?form.getAll('allocation'):ids.map((_,i)=>{
    const batch=batches[i];
    return batch&&(batch.linked||freight+extra===existing.freight+existing.extra)
      ?(batch.allocation/100).toFixed(2):'';
  });
  const day=date(form.get('day'));
  const enteredSource=required(form.get('source'));
  const source=enteredSource==='拍拍二手自营'?'拍拍二手':enteredSource;
  const note=form.get('note')?.trim()??existing?.note??'';
  const serial=purchaseSerialKey(note);
  if(serial&&serial!==purchaseSerialKey(existing?.note)) {
    const duplicate=all("SELECT id,note FROM purchases WHERE id<>? AND note IS NOT NULL ORDER BY id",editId??0)
      .find(record=>purchaseSerialKey(record.note)===serial);
    check(!duplicate,`SN 码已存在（进货单 #${duplicate?.id}），不能重复入库`);
  }
  const issue=form.has('functional_issue')?form.get('functional_issue').trim():existing?.functional_issue??'';
  const warranty=form.has('warranty')?form.get('warranty').trim():existing?.warranty??'';
  const returnStatus=form.get('return_status')??existing?.return_status??'none';
  check(purchaseReturnStatuses.has(returnStatus),'请选择有效的进货退货状态');
  check(quantities.length===ids.length && prices.length===ids.length && overrides.length===ids.length,'进货明细不完整');
  check(!batchFlaws.length||batchFlaws.length===ids.length,'瑕疵描述与进货明细不匹配');
  check(!salePrices.length||salePrices.length===ids.length,'出售价格与进货明细不匹配');
  if(existing) {
    check(ids.length===batches.length,'请按原批次修改进货明细');
    check(!batches.some(b=>b.linked)||day===existing.day,'关联订单后不能修改进货日期');
  }
  const weights = quantities.map((qty,i)=>qty*prices[i]);
  const fixed = overrides.reduce((sum,value)=>sum+(value===''?0:money(value)),0);
  const automatic = ids.map((_,i)=>i).filter(i=>overrides[i]==='');
  const totalWeight = automatic.reduce((sum,i)=>sum+weights[i],0);
  check(fixed<=freight+extra && (automatic.length || fixed===freight+extra),
    form.has('allocation')?'手动分摊合计须匹配运费和其他费用':'运费调整与已关联订单的批次成本冲突');
  let assigned=0;
  let weight=0;
  const id=editId??Number(run('INSERT INTO purchases(day,source,freight,extra,note,functional_issue,return_status,warranty) VALUES (?,?,?,?,?,?,?,?)',day,source,freight,extra,note,issue,returnStatus,warranty).lastInsertRowid);
  if(existing) run('UPDATE purchases SET day=?,source=?,freight=?,extra=?,note=?,functional_issue=?,return_status=?,warranty=? WHERE id=?',day,source,freight,extra,note,issue,returnStatus,warranty,id);
  ids.forEach((product,i)=>{
    let allocation;
    if(overrides[i]==='') {
      weight+=totalWeight?weights[i]:1;
      const target=Math.round((freight+extra-fixed)*(weight/(totalWeight||automatic.length)));
      allocation=target-assigned;
      assigned=target;
    } else allocation=money(overrides[i]);
    const productId=integer(product,1);
    const qty=quantities[i];
    const price=prices[i];
    const batch=batches[i];
    const salePrice=salePrices.length?(salePrices[i].trim()?money(salePrices[i].trim()):null):batch?.sale_price??null;
    if(!batch) {
      const lot=Number(run('INSERT INTO lots(purchase,product,qty,price,allocation,available,flaws,sale_price) VALUES (?,?,?,?,?,?,?,?)',id,productId,qty,price,allocation,0,batchFlaws[i]?.trim()??'',salePrice).lastInsertRowid);
      stock(lot,qty,0,0,'进货单 #'+id,day);
      return;
    }
    const flaws=batchFlaws[i]?.trim()??batch.flaws;
    if(batch.product===productId && batch.qty===qty && batch.price===price && batch.allocation===allocation && existing.day===day) {
      if(flaws!==batch.flaws||salePrice!==batch.sale_price) {
        run('UPDATE lots SET flaws=?,sale_price=? WHERE id=?',flaws,salePrice,batch.id);
      }
      return;
    }
    check(!batch.linked,'已关联订单的批次不能修改商品、数量、单价或分摊');
    run('UPDATE lots SET product=?,qty=?,price=?,allocation=?,flaws=?,sale_price=? WHERE id=?',productId,qty,price,allocation,flaws,salePrice,batch.id);
    stock(batch.id,qty-batch.qty,0,0,'修改进货单 #'+id,day);
    run('DELETE FROM stock_movements WHERE lot=?',batch.id);
    run('INSERT INTO stock_movements(lot,day,quantity) VALUES (?,?,?)',batch.id,day,qty);
  });
  if(existing) audit('进货单',id,'修改进货单');
  return id;
}
function kind(type) {
  check(['sale','test'].includes(type),'无效订单类型');
  return type;
}
function saveOrderFees(id,form) {
  const rates={base:6,shop:10,worry:10,fast:15};
  const fees=form.has('fee_options')||form.has('fee_item')?form.getAll('fee_item'):['base','shop'];
  check(fees.every(key=>Object.hasOwn(rates,key))&&new Set(fees).size===fees.length,'服务费选项无效');
  check(!(fees.includes('worry')&&fees.includes('fast')),'两种无忧卖服务只能选择一种');
  run('UPDATE orders SET fee_items=?,fee_permille=? WHERE id=?',fees.join(','),fees.reduce((sum,key)=>sum+rates[key],0),id);
  run(`UPDATE orders SET fee=${platformFeeSql} WHERE id=? AND completed IS NOT NULL`,id);
}
export function createOrder(form) {
  const [day,time]=orderDateTime(form.get('day'));
  const fulfillment=form.get('fulfillment')??'stock';
  check(['stock','direct'].includes(fulfillment),'请选择有效的发货方式');
  const direct=fulfillment==='direct';
  const lots=form.getAll('lot');
  const quantities=form.getAll('qty');
  if(!direct) check(lots.length>0 && lots.length<=100 && new Set(lots).size===lots.length,'请选择不同批次的订单明细');
  const id=Number(run('INSERT INTO orders(number,day,buyer,type,amount,buyer_freight,fee,extra,note,freight,carrier,tracking,ordered_time,sn_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    required(form.get('number')),day,form.get('buyer'),kind(form.get('type')),money(form.get('amount')),money(form.get('buyer_freight')),0,money(form.get('extra')),form.get('note'),money(form.get('freight')),form.get('carrier')?.trim()||null,form.get('tracking')?.trim()||null,time,form.get('sn_note')?.trim()||null).lastInsertRowid);
  saveOrderFees(id,form);
  if(direct) {
    const platform=form.get('platform');
    check(directPlatforms.includes(platform),'请选择采购平台');
    run('INSERT INTO direct_shipments VALUES (?,?,?,?)',id,platform,form.get('supplier_number')?.trim()||null,required(form.get('direct_name')));
    const cost=money(required(form.get('direct_cost')));
    run('INSERT INTO lines(order_id,qty,cost) VALUES (?,?,?)',id,integer(form.get('direct_qty'),1),cost);
  } else {
    lots.forEach((lot,i)=>{
      checkSaleBatch(integer(lot,1));
      run('INSERT INTO lines(order_id,lot,qty) VALUES (?,?,?)',id,integer(lot,1),integer(quantities[i],1));
    });
  }
  if(form.get('confirm')) changeOrder(id,'confirm',form);
  return id;
}
function orderDateTime(value,message='请选择有效的下单时间') {
  check(/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value??''),message);
  return [date(value.slice(0,10)),value.slice(11)||null];
}
function orderedBeforeShipping(day,time,shipped,shippedTime) {
  return day<shipped || (day===shipped && (!time||!shippedTime||time<=shippedTime));
}
const platformFeeSql='ROUND((COALESCE(amount,0)+COALESCE(buyer_freight,0))*fee_permille/1000.0)';
export function projectedPurchaseProfit({sale_price,price,qty,allocation}) {
  if(sale_price==null) return null;
  return (sale_price-price-Math.round(sale_price*26/1000)-1000)*qty-allocation;
}
function markCompleted(id,day,message) {
  run(`UPDATE orders SET completed=?,fee=${platformFeeSql},status=CASE WHEN status='shipped' THEN 'completed' ELSE status END WHERE id=?`,day,id);
  audit('订单',id,message);
  run('DELETE FROM order_deadlines WHERE order_id=?',id);
}
export function changeOrder(id,action,form) {
  const item=order(id);
  check(item,'订单不存在');
  const usesStock=!item.platform && item.type==='sale';
  const updateStatus=status=>run('UPDATE orders SET status=? WHERE id=?',status,id);
  if(action==='replace') {
    check(!item.platform&&item.status!=='cancelled','此订单不能更换库存批次');
    const detail=lines(id);
    const line=detail.find(entry=>entry.id===integer(form.get('line'),1));
    check(line?.lot,'请选择此订单的商品');
    const lot=integer(form.get('lot'),1);
    if(lot===line.lot) return;
    check(!detail.some(entry=>entry.lot===lot),'该批次已在同一订单中使用');
    check(!returns(id).some(entry=>entry.line===line.id&&entry.qty>0),'已有实物退货记录的商品不能更换批次');
    const batch=one('SELECT b.*,b.qty AS batch_qty,p.day FROM lots b JOIN purchases p ON p.id=b.purchase WHERE b.id=?',lot);
    check(batch,'商品批次不存在');
    checkSaleBatch(lot);
    let cost=0;
    const reason='更换订单商品 '+item.number;
    if(usesStock&&item.shipped) {
      check(batch.day<=item.shipped,'新批次的进货日期不能晚于发货日期');
      stock(line.lot,line.qty,0,0,reason,item.shipped);
      stock(lot,-line.qty,0,0,reason,item.shipped);
      cost=shipmentCost(line,batch);
    } else if(usesStock&&item.status==='pending') {
      stock(line.lot,line.qty,-line.qty,0,reason);
      stock(lot,-line.qty,line.qty,0,reason);
    }
    run('UPDATE lines SET lot=?,cost=? WHERE id=?',lot,cost,line.id);
    audit('订单',id,'更换商品批次 #'+line.lot+' → #'+lot);
  } else if(action==='direct-name') {
    check(item.platform,'仅直发订单可以修改直发商品名称');
    const name=required(form.get('direct_name'));
    run('UPDATE direct_shipments SET product_name=? WHERE order_id=?',name,id);
    audit('订单',id,'修改直发商品名称为 '+name);
  } else if(action==='amount') {
    check(['draft','pending','shipped'].includes(item.status)&&!item.completed,'仅未成交订单可修改成交金额');
    const value=money(required(form.get('amount')));
    check(value>=0,'成交金额不能小于零');
    run('UPDATE orders SET amount=? WHERE id=?',value,id);
    audit('订单',id,'修改成交金额 '+(item.amount/100).toFixed(2)+' → '+(value/100).toFixed(2));
  } else if(action==='buyer-freight') {
    check(['draft','pending','shipped'].includes(item.status)&&!item.completed,'仅未成交订单可修改买家运费');
    const freight=money(required(form.get('buyer_freight')));
    check(freight>=0,'买家运费不能小于零');
    run('UPDATE orders SET buyer_freight=? WHERE id=?',freight,id);
    audit('订单',id,'修改买家另付运费');
  } else if(action==='fees') {
    check(item.status!=='cancelled','已取消订单不能修改服务费');
    saveOrderFees(id,form);
    audit('订单',id,'更新平台服务费');
  } else if(action==='sn') {
    run('UPDATE orders SET sn_note=? WHERE id=?',form.get('sn_note')?.trim()||null,id);
    audit('订单',id,'修改 SN 码备注');
  } else if(action==='ordered') {
    const [day,time]=orderDateTime(form.get('day'));
    check(time,'请填写下单时分');
    check(!item.shipped||orderedBeforeShipping(day,time,item.shipped,item.shipped_time),'下单时间不能晚于发货时间');
    run('UPDATE orders SET day=?,ordered_time=? WHERE id=?',day,time,id);
    audit('订单',id,'修改下单时间 '+[item.day,item.ordered_time].filter(Boolean).join(' ')+' → '+day+' '+time);
  } else if(action==='confirm') {
    check(item.status==='draft','只有待确认订单可以确认');
    if(usesStock) for(const line of lines(id)) {
      checkSaleBatch(line.lot);
      stock(line.lot,-line.qty,line.qty,0,'确认订单 '+item.number);
    }
    updateStatus('pending');
  } else if(action==='cancel') {
    check(['draft','pending'].includes(item.status),'只有未发货订单可以取消');
    if(item.status==='pending' && usesStock) for(const line of lines(id)) stock(line.lot,line.qty,-line.qty,0,'取消订单 '+item.number);
    updateStatus('cancelled');
  } else if(action==='delete') {
    check(item.status==='cancelled','只有已取消订单可以删除');
    run('DELETE FROM order_deadlines WHERE order_id=?',id);
    run('DELETE FROM direct_shipments WHERE order_id=?',id);
    run('DELETE FROM lines WHERE order_id=?',id);
    run('DELETE FROM orders WHERE id=?',id);
    audit('订单',id,'删除已取消订单 '+item.number);
  } else if(action==='shipping') {
    const fromList=form.get('from_list')==='1';
    if(fromList) check(item.status==='pending','只有待发货订单可以从列表发货');
    check(item.status==='pending'||item.shipped,'订单尚不能登记发货');
    const [day,enteredTime]=orderDateTime(fromList?beijingMinute():form.get('day'),'请选择有效的发货时间');
    const time=enteredTime??item.shipped_time;
    check(orderedBeforeShipping(item.day,item.ordered_time,day,time) && (!item.completed||day<=item.completed),'发货时间须在下单后、成交前');
    const payer=fromList?item.payer:form.get('payer');
    check(['seller','buyer','platform'].includes(payer),'请选择运费承担方');
    const freight=!fromList&&form.has('freight')?money(form.get('freight')):item.freight;
    const carrier=fromList?item.carrier:required(form.get('carrier'));
    const tracking=required(fromList?item.tracking:form.get('tracking'));
    if(!fromList) {
      const carriers=form.getAll('carrier'), numbers=form.getAll('tracking');
      check(carriers.length===numbers.length,'请补全每个快递的公司和单号');
      const extras=carriers.slice(1).map((name,index)=>({carrier:required(name),tracking:required(numbers[index+1])}));
      run('UPDATE orders SET extra_packages=? WHERE id=?',JSON.stringify(extras),id);
    }
    const values=[day,carrier,tracking,freight,payer,fromList?item.subsidy:money(form.get('subsidy')),fromList?item.shipping_note:form.get('note')];
    if(item.status==='pending') {
      if(usesStock) for(const line of lines(id)) {
        checkSaleBatch(line.lot);
        stock(line.lot,0,-line.qty,0,'发货 '+item.number,day);
        const cost=shipmentCost(line,line);
        run('UPDATE lines SET cost=? WHERE id=?',cost,line.id);
      }
      updateStatus('shipped');
    }
    if(usesStock && item.shipped && item.shipped!==day) {
      for(const line of lines(id)) {
        run('INSERT INTO stock_movements(lot,day,quantity) VALUES (?,?,?),(?,?,?)',line.lot,item.shipped,line.qty,line.lot,day,-line.qty);
      }
    }
    run('UPDATE orders SET shipped=?,carrier=?,tracking=?,freight=?,payer=?,subsidy=?,shipping_note=?,shipped_time=? WHERE id=?',...values,time,id);
    if(item.shipped!==day || item.shipped_time!==time) run('DELETE FROM order_deadlines WHERE order_id=?',id);
    if(item.shipped_time!==time) audit('订单',id,'发货时间 '+day+' '+time);
    audit('订单',id,'物流 '+JSON.stringify([item.shipped,item.carrier,item.tracking,item.freight,item.payer,item.subsidy,item.shipping_note])+' → '+JSON.stringify(values));
  } else if(action==='complete') {
    check(item.shipped && !item.completed,'只有已发货且未完成的订单可以确认成交');
    const day=date(form.get('day'));
    check(day>=item.shipped,'成交日期不得早于发货');
    markCompleted(id,day,'确认成交 '+day);
  } else if(action==='type') {
    check(item.status!=='cancelled','已取消订单不能修改类型');
    const type=kind(form.get('type'));
    if(item.type===type) return;
    const reason=item.shipped?required(form.get('reason')):form.get('reason');
    const direction=type==='sale'?-1:1;
    if(type==='sale'&&!item.platform) for(const line of lines(id)) checkSaleBatch(line.lot);
    if(!item.platform && item.shipped) {
      check(!returns(id).some(r=>r.qty>0),'已有实物退货记录的订单不能修改类型');
      for(const line of lines(id)) {
        stock(line.lot,direction*line.qty,0,0,'变更订单类型 '+item.number,item.shipped);
        const cost=type==='sale'?shipmentCost(line,line):0;
        run('UPDATE lines SET cost=? WHERE id=?',cost,line.id);
      }
    } else if(!item.platform && item.status==='pending') {
      for(const line of lines(id)) stock(line.lot,direction*line.qty,-direction*line.qty,0,'变更订单类型 '+item.number);
    }
    run('UPDATE orders SET type=? WHERE id=?',type,id);
    audit('订单',id,'类型 '+item.type+' → '+type+' '+(reason??''));
  } else throw new Error('未知操作');
}
export function completeDueOrders(now=Date.now()) {
  const currentMinute=beijingMinute(now);
  transaction(()=>{
    const due=all(`SELECT o.id,o.shipped,${autoCompleteTime} AS due FROM orders o
      WHERE o.status='shipped' AND o.completed IS NULL AND ${autoCompleteTime}<=?
      AND o.shipped||'T'||COALESCE(o.shipped_time,'00:00')<=? ORDER BY due,o.id`,currentMinute,currentMinute);
    for(const item of due) {
      const dueDay=item.due.slice(0,10);
      const completedDay=item.shipped>dueDay?item.shipped:dueDay;
      markCompleted(item.id,completedDay,'到期自动确认成交 '+item.due);
    }
  });
}
function refreshAfterSales(id) {
  const list=returns(id);
  const status=list.some(r=>r.status==='inspection')?'inspection':list.some(r=>r.status==='open')?'refund_open':'refunded';
  run('UPDATE orders SET status=? WHERE id=?',status,id);
}
export function afterSales(id,action,form) {
  const item=order(id);
  check(item?.shipped,'只有已发货订单才能登记售后');
  if(action==='add') {
    const line=lines(id).find(line=>line.id===integer(form.get('line'),1));
    check(line,'请选择订单中的商品');
    const qty=integer(form.get('qty'));
    check((item.type==='sale'&&!item.platform)||qty===0,'平台直发和刷单仅支持退款记录');
    const previous=returns(id);
    const reserved=previous.filter(r=>r.line===line.id).reduce((sum,r)=>sum+r.qty,0);
    check(qty+reserved<=line.qty,'退货数量超出已发货数量');
    const refund=money(form.get('refund'));
    check(previous.reduce((sum,r)=>sum+r.refund,0)+refund<=item.amount+item.buyer_freight,'累计退款超出订单收款');
    const day=date(form.get('day'));
    check(day>=item.shipped,'退款日期不得早于发货');
    run('INSERT INTO returns(line,day,refund,freight,qty,status,note) VALUES (?,?,?,?,?,?,?)',line.id,day,refund,money(form.get('freight')),qty,'open',form.get('note'));
  } else {
    const r=returns(id).find(r=>r.id===integer(form.get('return_id'),1));
    check(r,'售后单不存在');
    if(action==='compensation') {
      check(item.type==='sale','仅普通销售支持退货补偿');
      const paid=money(form.get('compensation'));
      run('UPDATE returns SET compensation=? WHERE id=?',paid,r.id);
      audit('订单',id,'售后 #'+r.id+' 买家转账补偿更新为 '+(paid/100).toFixed(2)+' 元');
      return;
    }
    const line=lines(id).find(line=>line.id===r.line);
    if(action==='receive') {
      check(item.type==='sale','刷单售后仅支持退款记录');
      const supplement=r.status==='closed'&&r.qty===0&&!item.platform;
      check((r.status==='open'&&r.qty>0)||supplement,'该售后不能登记收货');
      const qty=supplement?integer(form.get('received_qty'),1):r.qty;
      const reserved=returns(id).filter(entry=>entry.line===r.line&&entry.id!==r.id)
        .reduce((sum,entry)=>sum+entry.qty,0);
      check(qty+reserved<=line.qty,'退货数量超出已发货数量');
      stock(line.lot,0,0,qty,'售后 #'+r.id+' 收货');
      run("UPDATE returns SET status='inspection',qty=? WHERE id=?",qty,r.id);
    } else if(action==='inspect') {
      check(item.type==='sale','刷单售后仅支持退款记录');
      check(r.status==='inspection','请先登记收货');
      const good=integer(form.get('good'));
      check(good<=r.qty,'恢复可售数量不能超过退回数量');
      stock(line.lot,good,0,-r.qty,'售后 #'+r.id+' 检查，损耗 '+(r.qty-good));
      const prior=returns(id).filter(entry=>entry.line===line.id && entry.status==='closed' && entry.result!==null).reduce((sum,entry)=>sum+Number(entry.result.split('件')[0]),0);
      const recovered=Math.round((prior+good)*line.cost/line.qty)-Math.round(prior*line.cost/line.qty);
      run("UPDATE returns SET status='closed',result=?,recovered=?,inspected=? WHERE id=?",good+'件可售，'+(r.qty-good)+'件损耗。'+required(form.get('result')),recovered,today(),r.id);
    } else if(action==='refund') {
      check(r.status==='open'&&r.qty===0,'该售后需完成收货检查');
      run("UPDATE returns SET status='closed' WHERE id=?",r.id);
    } else throw new Error('未知售后操作');
  }
  refreshAfterSales(id);
}

export function testShippingCost(month) {
  return one(`SELECT COALESCE(SUM(freight),0) AS total FROM orders
    WHERE type='test' AND shipped LIKE ? AND payer<>'buyer'`,month+'-%').total;
}

export const reportPeriods=[['today','今日'],['yesterday','昨日'],['week','本周'],['last-week','上周'],['month','本月'],['last-month','上月'],['year','本年'],['last-year','上年'],['all','全部'],['custom','自定义']];
export function reportRange(params) {
  const current=today();
  const [year,month,day]=current.split('-').map(Number);
  const iso=(y,m,d)=>new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);
  const legacyMonth=params.get('month');
  if(!params.has('period')&&legacyMonth!==null) {
    check(/^\d{4}-(0[1-9]|1[0-2])$/.test(legacyMonth),'筛选条件无效');
    const [y,m]=legacyMonth.split('-').map(Number);
    return {period:'custom',start:legacyMonth+'-01',end:iso(y,m+1,0)};
  }
  const period=params.get('period')??'month';
  const monday=day-(new Date(current).getUTCDay()+6)%7;
  const ranges={
    today:[current,current],yesterday:[iso(year,month,day-1),iso(year,month,day-1)],
    week:[iso(year,month,monday),iso(year,month,monday+6)],
    'last-week':[iso(year,month,monday-7),iso(year,month,monday-1)],
    month:[iso(year,month,1),iso(year,month+1,0)],
    'last-month':[iso(year,month-1,1),iso(year,month,0)],
    year:[iso(year,1,1),iso(year,12,31)],
    'last-year':[iso(year-1,1,1),iso(year-1,12,31)],all:['','']
  };
  check(reportPeriods.some(([key])=>key===period),'筛选条件无效');
  const [start,end]=period==='custom'?[date(params.get('start')),date(params.get('end'))]:ranges[period];
  check(start<=end,'开始日期不能晚于结束日期');
  return {period,start,end};
}
export function report(range,type) {
  const entries=[];
  const matches=day=>day&&(!range.start||day>=range.start)&&(!range.end||day<=range.end);
  const add=(o,day,label,values)=>entries.push({number:o.number,id:o.id,day,label,...values});
  for(const o of all("SELECT * FROM orders WHERE type=? OR (?='all' AND type IN ('sale','test')) ORDER BY id DESC",type,type)) {
    if(type==='all'&&o.type==='test') {
      if(matches(o.shipped)&&o.payer!=='buyer'&&o.freight) {
        add(o,o.shipped,'刷单快递成本',{shipping:o.freight,profit:-o.freight});
      }
      if(matches(o.completed)) {
        add(o,o.completed,'刷单成交',{sales:o.amount+o.buyer_freight,fee:o.fee,profit:-o.fee});
      }
      continue;
    }
    const detail=lines(o.id);
    if(type==='test') {
      if(matches(o.day)&&o.status!=='cancelled') add(o,o.day,'刷单',{sales:o.amount,qty:detail.reduce((sum,l)=>sum+l.qty,0),shipping:o.freight});
      if(matches(o.completed)&&o.fee) add(o,o.completed,'刷单服务费',{fee:o.fee});
      continue;
    }
    if(!o.completed) {
      if(o.status==='refunded') {
        const refunds=returns(o.id).filter(r=>r.status==='closed');
        const day=refunds.reduce((latest,r)=>r.day>latest?r.day:latest,'');
        if(matches(day)) {
          const shipping=o.payer==='buyer'?0:o.freight;
          const profit=o.amount+o.buyer_freight-shipping-refunds.reduce((total,r)=>total+r.refund+r.freight-r.compensation,0);
          add(o,day,'未成交退款净留',{profit});
        }
      }
      continue;
    }
    const cost=detail.reduce((sum,l)=>sum+l.cost,0);
    const shipping=o.payer==='buyer'?0:o.freight;
    const sales=o.amount+o.buyer_freight;
    if(matches(o.completed)) add(o,o.completed,'成交',{sales,cost,shipping,fee:o.fee,profit:sales+o.subsidy-cost-shipping-o.fee-o.extra});
    for(const r of returns(o.id).filter(r=>r.status==='closed')) {
      const effective=r.day<o.completed?o.completed:r.day;
      if(matches(effective)) add(o,effective,'退款',{refund:r.refund,shipping:r.freight,profit:-r.refund-r.freight});
      if(r.compensation && matches(effective)) add(o,effective,'买家退货补偿',{profit:r.compensation});
      if(r.recovered && matches(r.inspected<o.completed?o.completed:r.inspected)) add(o,r.inspected<o.completed?o.completed:r.inspected,'退货入库',{cost:-r.recovered,profit:r.recovered});
    }
  }
  return entries.sort((a,b)=>b.day.localeCompare(a.day)||b.id-a.id);
}
export const inventoryValue=()=>one('SELECT COALESCE(SUM(ROUND((available+held+inspection)*(price+1.0*allocation/qty))),0) AS total FROM lots').total;
export function inventoryAt(day) {
  return one(`SELECT COALESCE(SUM(ROUND(balance.quantity*(b.price+1.0*b.allocation/b.qty))),0) AS total
    FROM lots b JOIN (SELECT lot,SUM(quantity) AS quantity FROM stock_movements WHERE day<=? GROUP BY lot) balance ON b.id=balance.lot`,day).total;
}

transaction(()=>{
  if(!all('PRAGMA table_info(orders)').some(column=>column.name==='shipped_time')) {
    db.exec('ALTER TABLE orders ADD COLUMN shipped_time TEXT');
  }
  if(!all('PRAGMA table_info(returns)').some(column=>column.name==='compensation')) {
    db.exec('ALTER TABLE returns ADD COLUMN compensation INTEGER NOT NULL DEFAULT 0');
  }
  if(!all('PRAGMA table_info(orders)').some(column=>column.name==='sn_note')) {
    db.exec('ALTER TABLE orders ADD COLUMN sn_note TEXT');
  }
  if(!all('PRAGMA table_info(orders)').some(column=>column.name==='ordered_time')) {
    db.exec('ALTER TABLE orders ADD COLUMN ordered_time TEXT');
  }
  if(!all('PRAGMA table_info(purchases)').some(column=>column.name==='functional_issue')) {
    db.exec("ALTER TABLE purchases ADD COLUMN functional_issue TEXT NOT NULL DEFAULT ''");
  }
  if(!all('PRAGMA table_info(purchases)').some(column=>column.name==='warranty')) {
    db.exec("ALTER TABLE purchases ADD COLUMN warranty TEXT NOT NULL DEFAULT ''");
  }
  if(!all('PRAGMA table_info(purchases)').some(column=>column.name==='return_status')) {
    db.exec("ALTER TABLE purchases ADD COLUMN return_status TEXT NOT NULL DEFAULT 'none'");
  }
  const feeMigration='uniform-platform-fee-1.6';
  if(!all('PRAGMA table_info(orders)').some(column=>column.name==='extra_packages')) {
    db.exec("ALTER TABLE orders ADD COLUMN extra_packages TEXT NOT NULL DEFAULT '[]'");
  }
  if(!all('PRAGMA table_info(orders)').some(column=>column.name==='fee_items')) {
    db.exec('ALTER TABLE orders ADD COLUMN fee_items TEXT');
  }
  if(!all('PRAGMA table_info(orders)').some(column=>column.name==='fee_permille')) {
    db.exec('ALTER TABLE orders ADD COLUMN fee_permille INTEGER NOT NULL DEFAULT 16');
  }
  if(!one('SELECT name FROM migrations WHERE name=?',feeMigration)) {
    run(`UPDATE orders SET fee=${platformFeeSql} WHERE completed IS NOT NULL`);
    run('INSERT INTO migrations(name) VALUES (?)',feeMigration);
  }
  if(!all('PRAGMA table_info(lots)').some(column=>column.name==='flaws')) {
    db.exec("ALTER TABLE lots ADD COLUMN flaws TEXT NOT NULL DEFAULT ''");
    run("UPDATE lots SET flaws=COALESCE((SELECT flaws FROM products WHERE id=lots.product),'')");
  }
  if(!all('PRAGMA table_info(lots)').some(column=>column.name==='sale_price')) {
    db.exec('ALTER TABLE lots ADD COLUMN sale_price INTEGER');
  }
  if(!all('PRAGMA table_info(official_products)').some(column=>column.name==='variant')) {
    db.exec("ALTER TABLE official_products ADD COLUMN variant TEXT NOT NULL DEFAULT ''");
  }
  const migration='test-orders-keep-inventory';
  run("UPDATE purchases SET source='拍拍二手' WHERE TRIM(source)='拍拍二手自营'");
  if(one('SELECT name FROM migrations WHERE name=?',migration)) return;
  for(const item of all("SELECT * FROM orders WHERE type='test' AND (status='pending' OR shipped IS NOT NULL)")) {
    const history=returns(item.id);
    for(const line of lines(item.id)) {
      const reason='修复刷单库存 '+item.number;
      if(item.shipped) {
        stock(line.lot,line.qty,0,0,reason,item.shipped);
        for(const r of history.filter(r=>r.line===line.id && r.qty>0 && r.status!=='open')) {
          const receipt=one("SELECT at FROM audit WHERE entity='批次' AND ref=? AND change LIKE ? ORDER BY id LIMIT 1",line.lot,'售后 #'+r.id+' 收货，%');
          const day=receipt?new Intl.DateTimeFormat('sv-SE',{timeZone:process.env.TZ??'Asia/Shanghai'}).format(new Date(receipt.at.replace(' ','T')+'Z')):r.day;
          if(r.status==='inspection') {
            stock(line.lot,0,0,-r.qty,reason,day);
          } else {
            const good=Number(r.result.split('件')[0]);
            stock(line.lot,-good,0,0,reason,day);
            if(good!==r.qty) run('INSERT INTO stock_movements(lot,day,quantity) VALUES (?,?,?)',line.lot,r.inspected,r.qty-good);
            if(good!==r.qty) run('INSERT INTO stock_movements(lot,day,quantity) VALUES (?,?,?)',line.lot,day,good-r.qty);
          }
          run('UPDATE returns SET recovered=0 WHERE id=?',r.id);
        }
        run('UPDATE lines SET cost=0 WHERE id=?',line.id);
      } else {
        stock(line.lot,line.qty,-line.qty,0,reason);
      }
    }
  }
  run('INSERT INTO migrations(name) VALUES (?)',migration);
});
