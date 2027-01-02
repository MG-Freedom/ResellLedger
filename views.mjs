import { purchaseReturnStatuses, purchasePhotos, listOrders, all, today, order, lines, shipmentCost, projectedPurchaseProfit, returns, report, reportRange, reportPeriods, inventoryValue, inventoryAt, directPlatforms, testShippingCost, beijingMinute } from './ledger.mjs';

import { batchIssue } from './ledger.mjs';
export const escape = (value='') => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const h=escape;
const yuan=n=>(Number(n??0)/100).toFixed(2);
const status={draft:'待确认',pending:'待发货',shipped:'已发货',completed:'已完成',cancelled:'已取消',refund_open:'退款中',refunded:'已退款',inspection:'退货待检查'};
const types=[['sale','普通销售'],['test','刷单']];
const carriers=['京东快递','中通快递','顺丰快递','申通快递'];
function carrierSelect(current='',optional=false) {
  const names=carriers.includes(current)||!current?carriers:[...carriers,current];
  const options=[['','请选择快递公司'],...names.map(name=>[name,name])];
  return select('快递公司','carrier',options,current??'',!optional);
}

const payers=[['seller','卖家'],['buyer','买家'],['platform','平台补贴']];
const field=(label,name,type='text',value='',attributes='')=>`<label>${label}<input type="${type}" name="${name}" value="${h(value)}" ${attributes}></label>`;
const amount=(label,name,value=0)=>field(label,name,'number',yuan(value),'min="0" step="0.01"');
const qty=(value=1)=>field('数量','qty','number',value,'min="1" required');
const date=(label='日期',value=today())=>field(label,'day','date',value,'required');
const select=(label,name,options,current,required=true)=>`<label>${label}<select name="${name}"${required?' required':''}>${options.map(([value,title,serial,issue])=>`<option value="${h(value)}" ${String(value)===String(current)?'selected':''}${serial?` data-serial="${h(serial)}"`:''}${issue?' disabled':''}>${h(title)}${issue?' · '+h(issue):''}</option>`).join('')}</select></label>`;
const form=(action,content,button,attributes='')=>`<form method="post" action="${action}" ${attributes}><div class="fields">${content}</div><button>${button}</button></form>`;
const card=(title,body,className='')=>`<section${className?` class="${className}"`:''}><h2>${title}</h2>${body}</section>`;
const row=(values,{stockUnits,className,category,stockCategory,hidden}={})=>`<tr${stockUnits===undefined?'':` data-stock-units="${stockUnits}"`}${stockCategory?` data-stock-category="${h(stockCategory)}"`:''}${className?` class="${h(className)}"`:''}${category?` data-purchase-category="${h(category)}"`:''}${hidden?' hidden':''}>`+values.map(value=>'<td>'+value+'</td>').join('')+'</tr>';
const table=(headers,rows)=>rows.length?`<div class="scroll"><table><thead><tr>${headers.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`:'<p class="empty">暂无记录</p>';
const repeat=fields=>`<div class="items"><div class="line">${fields}<button type="button" class="secondary" data-remove>移除</button></div></div><button type="button" class="secondary" data-add>添加一行</button>`;
const link=(id,label)=>`<a href="/orders/${id}">${h(label)}</a>`;
export function layout(title,body) {
  const navigation=[['/','工作台'],['/inventory','商品库存'],['/inventory/prices','商品售价'],['/official-direct','官网直发'],['/auction-estimate','拍卖利润测算'],['/purchases','进货管理'],['/orders','订单管理'],['/inventory/sold','已出售商品'],['/after-sales','售后管理'],['/reports','经营报表'],['/audit','操作记录']];
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)} · ResellLedger</title><link rel="stylesheet" href="/style.css"><script src="/ui.js" defer></script></head><body><aside><a class="brand" href="/">鱼仓有数<small>ResellLedger</small></a><nav>${navigation.map(([path,label])=>`<a ${title===label?'aria-current="page"':''} href="${path}">${label}</a>`).join('')}</nav></aside><main><header><h1>${h(title)}</h1></header>${body}</main></body></html>`;
}
function productForm(action,p={},names=[]) {
  const imageOptions=p.image?`<label>当前图片<a href="/image-preview/${h(p.image)}"><img class="thumb" src="/images/${h(p.image)}" alt="当前商品图片"></a></label><label class="checkbox"><input type="checkbox" name="remove_image">移除当前图片</label>`:'';
  const suggestions=names.length?`<datalist id="product-names">${names.map(name=>`<option value="${h(name)}"></option>`).join('')}</datalist>`:'';
  return form(action,field('商品名称','name','text',p.name,names.length?'required list="product-names"':'required')+suggestions+
    field('内部编号','sku','text',p.sku,'required')+
    field('型号','model','text',p.model)+field('成色','grade','text',p.grade)+
    field('存放位置','location','text',p.location)+
    '<label>商品图片<input type="file" name="image" accept="image/png,image/jpeg,image/webp,image/gif"></label>'+
    imageOptions,'保存商品','enctype="multipart/form-data"');
}
export function editProduct(product) {
  const batches=all(`SELECT b.id,b.purchase,b.qty,b.available,b.held,b.inspection,
    i.day,i.note,i.functional_issue,i.return_status
    FROM lots b JOIN purchases i ON i.id=b.purchase WHERE b.product=? ORDER BY b.id DESC`,product.id);
  const records=table(['批次','进货日期','SN 码','入库数量','可售','占用','待检查','功能问题','退货状态','操作'],
    batches.map(batch=>row([
      batch.id,h(batch.day),h(purchaseSerial(batch.note)??batch.note)||'—',
      batch.qty,batch.available,batch.held,batch.inspection,h(batch.functional_issue)||'—',
      h(purchaseReturnStatuses.get(batch.return_status)),
      `<a href="/purchases/${batch.purchase}/edit?from=/inventory/${product.id}/edit">编辑进货单</a>`
    ],{className:purchaseRowClass(batch)})));
  return layout('编辑商品',card(h(product.name),productForm('/inventory/'+product.id+'/edit',product)+
    '<p class="form-back"><a href="/inventory">取消并返回商品库存</a></p>')+card('进货批次',records));
}
const copyValueButton=(value,label)=>` <button type="button" class="purchase-copy-sn" data-copy-sn="${h(value)}" aria-label="复制${h(label)}">复制</button>`;
const copySerialButton=serial=>copyValueButton(serial,' SN 码');
function purchaseSerial(note) {
  const text=note?.trim()??'';
  return text.match(/^SN\s*(?:码)?\s*[:：]\s*([A-Z0-9-]+)$/i)?.[1]
    ??text.match(/^(?=[A-Z0-9]*\d)[A-Z0-9]{14,16}$/i)?.[0];
}
function quantityBars(entries) {
  const max=entries.reduce((largest,[,qty])=>Math.max(largest,qty),0);
  return entries.map(([label,qty])=>`<div class="purchase-type-chart-row"><span>${h(label)}</span><b data-stock-width="${max?qty/max*100:0}"></b><em>${qty} 件</em></div>`).join('')||'<span>—</span>';
}
export function inventory() {
  const serials=new Map();
  for(const record of all(`SELECT b.id AS batch_id,b.product,b.purchase,b.flaws,i.note,i.functional_issue,i.return_status,i.warranty,
    (SELECT COUNT(*) FROM returns r JOIN lines l ON l.id=r.line
      WHERE l.lot=b.id AND r.qty>0 AND r.status IN ('inspection','closed')) AS return_count
    FROM lots b JOIN purchases i ON i.id=b.purchase
    WHERE i.return_status<>'returned' AND (b.available>0 OR b.held>0 OR b.inspection>0) ORDER BY b.id`)) {
    const serial=purchaseSerial(record.note)||record.note?.trim();
    if(!serial&&!record.warranty&&!record.flaws&&!record.return_count) continue;
    if(!serials.has(record.product)) serials.set(record.product,new Map());
    const productSerials=serials.get(record.product);
    const issue=record.functional_issue?.trim();
    const key=serial??record.batch_id;
    if(issue||!productSerials.has(key)) {
      const highlight=issue?` class="inventory-serial ${purchaseRowClass(record)}" title="${h(issue)}"`:'';
      const link=serial?`<a href="/purchases/${record.purchase}/edit?from=/inventory"${highlight}>${h(serial)}</a>`+copySerialButton(serial):'—';
      productSerials.set(key,{link:link+(record.return_count?` <small>退货 ${record.return_count} 次</small>`:''),warranty:h(record.warranty)||'—',flaws:h(record.flaws)||'—'});
    }
  }
  const items=all(`SELECT p.*,
    COALESCE(SUM(b.available) FILTER (WHERE i.return_status<>'returned'),0) AS available,
    COALESCE(SUM(b.held) FILTER (WHERE i.return_status<>'returned'),0) AS held,
    COALESCE(SUM(b.inspection) FILTER (WHERE i.return_status<>'returned'),0) AS inspection,
    COUNT(b.id) AS batch_count
    FROM products p LEFT JOIN lots b ON b.product=p.id LEFT JOIN purchases i ON i.id=b.purchase GROUP BY p.id`)
    .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.sku.localeCompare(b.sku,'zh-CN',{numeric:true}));
  const stockUnits=p=>Number(p.available||0)+Number(p.held||0)+Number(p.inspection||0);
  const total=items.reduce((sum,p)=>sum+stockUnits(p),0);
  const stockStats=new Map();
  for(const p of items) { const label=[p.model,p.grade].filter(Boolean).join(' / ')||'未分类'; stockStats.set(label,(stockStats.get(label)||0)+stockUnits(p)); }
  const stockEntries=[...stockStats].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN'));
  const stockChart=quantityBars(stockEntries);
  const filters='<div class="fields inventory-filters">'+field('搜索商品','search','search','','placeholder="名称、编号、SN 码、成色" data-search')+
    '<label><input type="checkbox" data-in-stock-only checked>只显示有库存</label>'+
    `<output class="inventory-total" data-stock-total>共 <strong>${total}</strong> 件货</output></div><div class="purchase-type-chart inventory-type-chart" data-stock-type-chart>${stockChart}</div>`;
  return layout('商品库存',card('库存概览',filters+table(['商品','内部编号','SN 码','保修情况','型号 / 成色','瑕疵描述','可售','占用','待检查','操作'],items.map(p=>{
    const records=[...(serials.get(p.id)?.values()??[])];
    return row([
    (p.image?`<a href="/image-preview/${h(p.image)}"><img class="thumb" src="/images/${h(p.image)}" alt=""></a> `:'')+h(p.name),h(p.sku),
    records.map(record=>record.link).join('<br>')||'—',records.map(record=>record.warranty).join('<br>')||'—',
    h([p.model,p.grade].filter(Boolean).join(' / ')),records.map(record=>record.flaws).join('<br>')||'—',
    p.available,p.held,p.inspection,
    `<a href="/inventory/${p.id}/edit" aria-label="编辑 ${h(p.name)}">编辑</a>`+
    (p.batch_count?'':` <form class="purchase-delete" method="post" action="/inventory/${p.id}/delete" data-confirm-product-delete="${h(p.name)}"><button type="submit">删除</button></form>`)
    ],{stockUnits:stockUnits(p),stockCategory:[p.model,p.grade].filter(Boolean).join(' / ')||'未分类'});
  })),'inventory-overview')+card('登记商品',productForm('/inventory',{},[...new Set(items.map(p=>p.name))].sort((a,b)=>a.localeCompare(b,'zh-CN')))));
}
const productPriceColors=[
  [/粉/,'pink'],[/紫/,'purple'],[/红/,'red'],[/黄/,'yellow'],
  [/蓝/,'blue'],[/绿/,'green'],[/白/,'white'],[/黑/,'black']
];
function listedProductPrices() {
  return all(`SELECT p.id,p.name,p.sku,p.model,p.grade,b.sale_price,COUNT(b.id) AS batches,
    COALESCE((SELECT SUM(s.available+s.held+s.inspection) FROM lots s WHERE s.product=p.id),0) AS stock_units
    FROM products p LEFT JOIN lots b ON b.product=p.id AND b.sale_price IS NOT NULL
    GROUP BY p.id,b.sale_price ORDER BY b.sale_price`)
    .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.sku.localeCompare(b.sku,'zh-CN',{numeric:true}));
}
export function productPrices() {
  const prices=listedProductPrices();
  return layout('商品售价',card('售价一览',
    '<div class="fields inventory-filters">'+
    field('搜索商品','search','search','','data-search placeholder="商品名称或内部编号"')+
    '<label><input type="checkbox" data-in-stock-only>只显示有库存</label></div>'+
    table(['商品','内部编号','成色','出售价格','批次数'],prices.map(p=>{
      const color=productPriceColors.find(([pattern])=>pattern.test(p.name+' '+(p.model??'')))?.[1];
      return row([
      `<a href="/inventory/${p.id}/edit">${h(p.name)}</a>`,h(p.sku),h(p.grade)||'—',
      p.sale_price==null?'未填写':'¥'+yuan(p.sale_price),p.batches
      ],{stockUnits:p.stock_units,className:color?'product-price-'+color:undefined});
    }))));
}
export function officialProducts(item={}) {
  const path='/official-direct';
  const groups=new Map();
  for(const product of all('SELECT * FROM official_products ORDER BY name,variant,id')) {
    if(!groups.has(product.name)) groups.set(product.name,[]);
    groups.get(product.name).push(product);
  }
  const variantLine=(p={})=>`<div class="line">
    <input type="hidden" name="variant_id" value="${p.id??''}">
    ${field('规格','variant','text',p.variant)}
    ${field('出售单价','sale_price','number',p.id?yuan(p.sale_price):'','min="0" step="0.01" required')}
    ${field('官网代发价（0 表示无货）','supplier_price','number',p.id?yuan(p.supplier_price):'','min="0" step="0.01" required')}
    ${field('官网链接','url','url',p.url,'required')}
    ${p.id?'':'<button type="button" class="secondary" data-remove>移除</button>'}
  </div>`;
  const variants=item.id?groups.get(item.name):[{}];
  const fields=field('商品名称','name','text',item.name,'required')+
    `<div class="items">${variants.map(variantLine).join('')}</div><button type="button" class="secondary" data-add>添加规格</button><template>${variantLine()}</template>`;
  const rows=[...groups].map(([name,products])=>{
    const details=products.map(p=>{
      const outOfStock=p.supplier_price===0;
      const profit=p.sale_price-p.supplier_price-Math.round(p.sale_price*16/1000);
      const color=profit>0?'order-profit-gain':profit<0?'order-profit-loss':'';
      return [h(p.variant)||'—','¥'+yuan(p.sale_price),outOfStock?'<span class="order-profit-gain">无货</span>':'¥'+yuan(p.supplier_price),
        outOfStock?'—':`<span class="${color}">${profit>0?'+':''}${yuan(profit)}</span>`,
        !outOfStock&&p.sale_price>0?(profit*100/p.sale_price).toFixed(1)+'%':'—',
        `<a href="${h(p.url)}" target="_blank" rel="noopener noreferrer">打开官网</a>`];
    });
    return row([h(name),...details[0].map((_,index)=>details.map(values=>values[index]).join('<br>')),
      `<a href="${path}/${products[0].id}/edit#official-product-form">编辑</a>`]);
  });
  const variantCount=[...groups.values()].reduce((sum,products)=>sum+products.length,0);
  return layout('官网直发',card('直发商品',
    `<p class="inventory-total">共 <strong>${groups.size}</strong> 种商品，<strong>${variantCount}</strong> 条规格记录</p>`+
    table(['商品','规格','出售单价','官网代发价','预估利润','利润率','官网链接','操作'],rows),'official-products')+
    card(item.id?'编辑直发商品':'登记直发商品',
      `<div id="official-product-form">${form(item.id?path+'/'+item.id+'/edit':path,fields,'保存商品')}${item.id?`<p><a href="${path}">取消编辑</a></p>`:''}</div>`));
}
export function auctionEstimate(item,blank=false) {
  const products=[
    ['Xbox 2020 彩色款（红）',2,423],['Xbox Nano 口袋手柄',5,329],['Xbox 红色限定款',2,598],
    ['Xbox 磨砂黑＋USB-C 线缆',16,398],['Xbox 绿色款',2,558],['Xbox 同步充电套件＋USB-C 线缆',2,159],
    ['Xbox Elite 2 黑色',1,1398],['Xbox 2020 基础款（黑）',2,398],['Xbox Elite 2 白色',5,940],
    ['Xbox 紫蓝彩色款',2,423],['Xbox 粉色款',2,423],['Xbox 2020 基础款（白）',5,398]
  ];
  const retailByName=new Map(products.map(([name,,retail])=>[name,retail*100]));
  retailByName.set('Xbox 战争机器限量版',59800);
  retailByName.set('Xbox X25周年定制版',55800);
  const settings=item?JSON.parse(item.settings):{bid:null,extra:0,shipping:1500,rate:160};
  const lines=settings.lines??(blank?[['',1]]:products.map(([name,qty])=>[name,qty]));
  const templates=all('SELECT id,name FROM auction_templates ORDER BY id DESC');
  const options=new Map([...products,...lines].filter(([name])=>name).map(([name])=>[name,new Set()]));
  const allPrices=new Set();
  for(const product of listedProductPrices()) {
    const name=[product.name,product.sku,product.grade].filter(Boolean).join(' · ');
    if(!options.has(name)) options.set(name,new Set());
    if(product.sale_price==null) continue;
    options.get(name).add(product.sale_price);
    allPrices.add(product.sale_price);
  }
  const productOptions=[...options].map(([name,prices],index)=>({
    name,prices,listId:prices.size?'auction-prices-'+index:'auction-prices'
  }));
  const priceList=(id,prices)=>`<datalist id="${id}">${[...prices].sort((a,b)=>a-b)
    .map(price=>`<option value="${yuan(price)}"></option>`).join('')}</datalist>`;
  const decimal=value=>value==null?'':yuan(value);
  const line=(name='',qty=1,price=null,retail=retailByName.get(name))=>`<div class="line">
    ${field('商品','auction_product','text',name,'list="auction-products"')}
    ${field('数量','auction_qty','number',qty,'min="1" step="1"')}
    ${field('新品单价','auction_retail','number',decimal(retail),'min="0" step="0.01"')}
    <label>估算进货单价<input type="text" data-auction-unit-cost value="—" readonly></label>
    ${field('预计出售单价','auction_sale','number',decimal(price),`list="${productOptions.find(option=>option.name===name)?.listId??'auction-prices'}" min="0" step="0.01"`)}
    <label>预估利润<input type="text" size="9" data-auction-line-profit value="—" readonly></label>
    <label>利润率<input type="text" size="6" data-auction-line-margin value="—" readonly></label>
    <button type="button" class="secondary" data-remove>移除</button>
    <button type="button" class="secondary" data-auction-move="up">上移</button>
    <button type="button" class="secondary" data-auction-move="down">下移</button>
  </div>`;
  const templateOptions=[['','示例模板'],...templates.map(template=>[template.id,template.name])];
  if(blank) templateOptions.unshift(['new','空白模板']);
  const picker=`<form method="get" action="/auction-estimate" class="fields" data-auto-submit>
    ${select('打开模板','template',templateOptions,blank?'new':item?.id??'',false)}
    <a href="/auction-estimate?template=new">新建空白模板</a>
  </form>`;
  return layout('拍卖利润测算',card('整批利润测算',picker+`<form method="post" action="/auction-estimate" data-auction-estimate>
    <input type="hidden" name="template_id" value="${item?.id??''}">
    <div class="fields">
      ${field('模板名称','template_name','text',item?.name??'','maxlength="100" required')}
      <button name="save" value="update">保存模板</button>
      ${item?'<button class="secondary" name="save" value="copy">另存为新模板</button>':''}
      ${item?`<button class="secondary" type="submit" formaction="/auction-estimate/${item.id}/delete" formnovalidate data-confirm-template-delete="${h(item.name)}">删除模板</button>`:''}
    </div>
    <div class="fields">
      ${field('整批拍卖价','auction_bid','number',decimal(settings.bid),'min="0" step="0.01"')}
      <button type="button" class="secondary" data-auction-raise disabled>加价 1%</button>
      ${field('整批其他费用','auction_extra','number',decimal(settings.extra),'min="0" step="0.01"')}
      ${field('每件出货快递费','auction_shipping','number',decimal(settings.shipping),'min="0" step="0.01"')}
      ${field('平台费率（%）','auction_rate','number',decimal(settings.rate),'min="0" max="100" step="0.01"')}
    </div>
    <div class="tiles" aria-live="polite">
      ${tile('商品数量','<b data-auction-qty>—</b>')}
      ${tile('预计销售额','<b data-auction-sales>—</b>')}
      ${tile('预计平台费','<b data-auction-fee>—</b>')}
      ${tile('预计出货快递费','<b data-auction-freight>—</b>')}
      ${tile('预计净利润','<b data-auction-profit>—</b>')}
      ${tile('预计利润率','<b data-auction-margin>—</b>')}
    </div>
    <p>估算进货单价 = 整批拍卖价 × 该款新品单价 ÷ 整批新品总值。<span data-auction-cost-status aria-live="polite"></span></p>
    <div class="fields">
      <label>从图片导入<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-auction-image></label>
      <button type="button" class="secondary" data-auction-recognize>识别图片</button>
    </div>
    <p data-auction-ocr-status role="status" hidden></p>
    <div data-auction-preview hidden>
      <h3>识别结果</h3>
      <ul></ul>
      <button type="button" class="secondary" data-auction-import>用识别结果替换商品明细</button>
      <button type="button" class="secondary" data-auction-cancel>取消</button>
    </div>
    <div class="items">${lines.map(([name,qty,price,retail])=>line(name,qty,price,retail)).join('')}</div>
    <button type="button" class="secondary" data-add>添加商品</button><template>${line()}</template>
    <datalist id="auction-products">${productOptions.map(({name,listId})=>
      `<option value="${h(name)}" data-price-list="${listId}"></option>`).join('')}</datalist>
    ${priceList('auction-prices',allPrices)}
    ${productOptions.filter(({prices})=>prices.size).map(({listId,prices})=>priceList(listId,prices)).join('')}
  </form>`));
}
export function soldProducts() {
  const items=all(`SELECT o.*,l.lot,l.qty,l.cost AS line_cost,b.price AS purchase_price,
    COALESCE(p.name,d.product_name,'未分类') AS name,p.model,p.grade,p.sku,i.note AS purchase_note
    FROM orders o JOIN lines l ON l.order_id=o.id
    LEFT JOIN lots b ON b.id=l.lot LEFT JOIN products p ON p.id=b.product
    LEFT JOIN purchases i ON i.id=b.purchase LEFT JOIN direct_shipments d ON d.order_id=o.id
    WHERE o.type='sale' AND (o.status IN ('pending','shipped') OR o.completed IS NOT NULL)
    ORDER BY o.shipped DESC,o.shipped_time DESC,o.id DESC,l.id`);
  const orderAmounts=new Map(items.map(item=>[item.id,item.amount]));
  const profits=new Map();
  let shippedOrders=0;
  let shippingTotal=0;
  for(const item of items) {
    if(profits.has(item.id)) continue;
    const cost=lines(item.id).reduce((total,line)=>total+
      (item.shipped||!line.purchase?line.cost:shipmentCost(line,line)),0);
    const result=orderProfit(item,cost);
    profits.set(item.id,result);
    if(item.shipped) {
      shippedOrders++;
      shippingTotal+=result.shipping;
    }
  }
  const sales=[...orderAmounts.values()].reduce((total,amount)=>total+amount,0);
  const totals=[...profits.values()];
  const totalProfit=metrics(totals,'profit');
  const gross=metrics(totals,'gross');
  const profitColor=totalProfit>0?'order-profit-gain':totalProfit<0?'order-profit-loss':'';
  const profitText=(totalProfit>0?'+':'')+yuan(totalProfit);
  const summary=`<div class="tiles">${tile('成交额','¥'+yuan(sales))}${tile('交易笔数',orderAmounts.size+' 笔')}
    ${tile('总预估利润',`<b class="${profitColor}">${profitText}</b>`)}
    ${tile('总利润率',gross>0?(totalProfit*100/gross).toFixed(1)+'%':'—')}
    ${tile('快递平均成本',shippedOrders?'¥'+yuan(shippingTotal/shippedOrders):'—')}</div>`;
  return layout('已出售商品',summary+card('销售商品',
    '<p><a href="/inventory">返回商品库存</a></p>'+
    `<div class="purchase-type-chart inventory-type-chart" role="group" aria-label="各类别售出件数">${quantityBars(purchaseTypeStats(items))}</div>`+
table(['商品','内部编号','批次','SN 码','数量','单价','订单金额','服务费','快递费','预估利润','利润率','发货日期','成交日期','订单','状态'],items.map(item=>{
      const {gross,fee,shipping,profit}=profits.get(item.id);
      const color=profit>0?'order-profit-gain':profit<0?'order-profit-loss':'';
      return row([
      `<span class="sold-product-name" title="${h(item.name)}">${h(item.name)}</span>`,h(item.sku||'—'),item.lot??'—',
      h(purchaseSerial(item.purchase_note)||item.sn_note||'—'),
      item.qty,yuan(item.purchase_price??Math.round(item.line_cost/item.qty)),'¥'+yuan(item.amount),
      fee>0?`<span class="order-profit-loss">${yuan(-fee)}</span>`:yuan(0),
      shipping>0?`<span class="order-profit-loss">${yuan(-shipping)}</span>`:yuan(0),
      `<span class="${color}" title="整笔订单利润">${profit>0?'+':''}${yuan(profit)}</span>`,
      gross>0?(profit*100/gross).toFixed(1)+'%':'—',
      h(item.shipped||'—'),h(item.completed||'—'),link(item.id,item.number),orderBadge(item.status,status[item.status])
      ]);
    }))));
}
export function imagePreview(filename,gallery=[]) {
  const index=gallery.indexOf(filename);
  const count=gallery.length;
  const previous=index>0?`<a class="image-nav" data-image-key="ArrowLeft" href="/image-preview/${h(gallery[index-1])}" aria-label="上一张"></a>`:'';
  const next=index>=0&&index<count-1?`<a class="image-nav" data-image-key="ArrowRight" href="/image-preview/${h(gallery[index+1])}" aria-label="下一张"></a>`:'';
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>图片预览</title><link rel="stylesheet" href="/style.css"><script src="/ui.js" defer></script></head><body class="image-preview">${previous}<img src="/images/${h(filename)}" alt="图片预览">${next}</body></html>`;
}
function purchaseFields(p={}) {
  const reportLink=p.report_image?`<a href="/image-preview/${h(p.report_image)}">查看已上传报告</a>`:'';
  const photos=p.id?purchasePhotos(p.id):[];
  const productPreview=photos.map(({image},index)=>`<div class="purchase-photo-item">
    <a href="/image-preview/${h(image)}"><img class="thumb" src="/images/${h(image)}" alt="查看商品原图"></a>
    <label class="purchase-photo-remove" title="标记删除，再点一次可撤销">
      <input type="checkbox" name="remove_product_image" value="${h(image)}" aria-label="删除第 ${index+1} 张商品图片">
      <span aria-hidden="true">×</span>
    </label>
  </div>`).join('');
  return field('进货日期','day','date',p.day??today(),p.locked?'readonly':'required')+
    field('货源','source','text',p.source,'required')+amount('进货运费','freight',p.freight)+
    field('SN 码','note','text',p.note)+field('功能问题','functional_issue','text',p.functional_issue,'placeholder="如：右摇杆漂移"')+
    field('保修情况','warranty','text',p.warranty,'placeholder="将于 2027/3/21 结束 或 已过保"')+
    select('进货退货状态','return_status',[...purchaseReturnStatuses],p.return_status??'none')+
    '<div><label>测试报告图片<input type="file" name="report_image" accept="image/png,image/jpeg,image/webp,image/gif"></label>'+reportLink+'</div>'+
    '<div class="purchase-photo-upload"><label>商品图片（最多 5 张，每张 ≤ 7 MB）<input type="file" name="product_image" multiple accept="image/png,image/jpeg,image/webp,image/gif"></label>'+
    '<div class="purchase-photo-thumbnails">'+productPreview+
    '<button type="button" class="secondary" data-add-purchase-photo aria-label="继续添加商品图片" title="继续添加商品图片">＋</button></div>'+
    '<small role="status" data-purchase-photo-status></small></div>';
}
function purchaseLine(products,b={}) {
  const readonly=b.linked?' readonly':'';
  return select('商品','product',b.linked?products.filter(([id])=>id===b.product):products,b.product)+
    field('数量','qty','number',b.qty??1,'min="1" required'+readonly)+
    field('进货单价','price','number',yuan(b.price),'min="0" step="0.01"'+readonly)+
    field('出售价格','sale_price','number',b.sale_price==null?'':yuan(b.sale_price),'min="0" step="0.01"')+
    field('瑕疵描述','batch_flaws','text',b.flaws);
}
export function editPurchase(purchase,batches,returnPath='/purchases') {
  const products=all('SELECT * FROM products ORDER BY name').map(p=>[p.id,p.sku+' · '+p.name]);
  const locked=batches.some(b=>b.linked);
  const details=batches.map(b=>`<div class="line"><strong>批次 ${b.id}${b.linked?'（已关联订单）':''}</strong>
    ${b.customer_returns?orderBadge('refunded',`客户退货 · ${b.customer_returns} 次`):''}
    ${b.pending_customer_returns?orderBadge('refund_open',`客户退货处理中 · ${b.pending_customer_returns} 次`):''}
    ${purchaseLine(products,b)}</div>`).join('');
  return layout('编辑进货单',card('进货单 #'+purchase.id,
    (locked?'<p>已关联订单的批次明细和进货日期已锁定。</p>':'')+
    form('/purchases/'+purchase.id+'/edit?from='+encodeURIComponent(returnPath),purchaseFields({...purchase,locked})+'<div class="items">'+details+'</div>','保存修改','enctype="multipart/form-data"')+
    `<p class="form-back"><a href="${h(returnPath)}">取消并返回${returnPath==='/orders'?'订单管理':returnPath==='/inventory'?'商品库存':returnPath.startsWith('/inventory/')?'编辑商品':'进货管理'}</a></p>`));
}
function purchaseNote(record) {
  const note=h(record.note);
  if(!record.product_image) return note;
  const image=h(record.product_image);
  return `<a class="purchase-photo-link" href="/image-preview/${image}">${note||'查看商品图片'}
    <img class="purchase-photo-preview" loading="lazy" src="/images/${image}" alt="">
  </a>`;
}
function purchaseRowClass(record) {
  if(record.return_status==='returned') return 'purchase-returned';
  if(record.return_status==='pending') return 'purchase-return-pending';
  if(record.functional_issue?.trim()) return 'purchase-functional-issue';
}
function purchaseTypeStats(records) {
  const totals=new Map();
  for(const record of records) {
    const label=(record.model||record.name)+' / '+(record.grade||'未分类');
    totals.set(label,(totals.get(label)||0)+record.qty);
  }
  return [...totals].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN'));
}
export function purchases(filter='all') {
  const modes=new Map([['all','全部'],['returns','退货商品'],['issues','待登记退货商品'],['repair','需要维修']]);
  if(!modes.has(filter)) filter='all';
  const products=all('SELECT * FROM products ORDER BY name').map(p=>[p.id,p.sku+' · '+p.name]);
  const records=all(`SELECT b.*,p.name,p.sku,p.model,p.grade,i.day,i.source,i.freight,i.note,i.functional_issue,i.warranty,i.return_status,
    EXISTS(SELECT 1 FROM lines l JOIN orders o ON o.id=l.order_id WHERE l.lot=b.id AND o.type<>'test') AS price_locked,
    EXISTS(SELECT 1 FROM lots linked JOIN lines l ON l.lot=linked.id WHERE linked.purchase=i.id) AS linked,
    (SELECT image FROM purchase_photos WHERE purchase_id=i.id ORDER BY rowid LIMIT 1) AS product_image
    FROM lots b JOIN purchases i ON i.id=b.purchase JOIN products p ON p.id=b.product
    ORDER BY b.id DESC`);
  let visibleCount=0;
  let visibleProfit=0;
  let visibleSales=0;
  const rows=records.map(record=>{
    const category=['pending','returned'].includes(record.return_status)?'returns':
      record.return_status==='repair'?'repair':
      record.return_status==='none'&&record.functional_issue?.trim()?'issues':'normal';
    const hidden=filter!=='all'&&filter!==category;
    const profit=projectedPurchaseProfit(record);
    if(!hidden) {
      visibleCount++;
      visibleProfit+=profit??0;
      visibleSales+=(record.sale_price??0)*record.qty;
    }
    const productName=h(record.sku+' · '+record.name);
    return row([
      record.purchase,h(record.day),h(record.source),
      `<span class="purchase-record-text purchase-product-name" data-purchase-sku="${h(record.sku)}" data-purchase-category-label="${h((record.model||record.name)+' / '+(record.grade||'未分类'))}" title="${productName}">${productName}</span>`,record.id,record.qty,
      record.price_locked?`<span title="已关联普通销售，进货单价已锁定">${yuan(record.price)}</span>`:`<button type="button" class="purchase-sale-price" data-batch="${record.id}" data-price="${yuan(record.price)}" data-unit-price title="双击填写进货单价">${yuan(record.price)}</button>`,
      `<button type="button" class="purchase-sale-price" data-batch="${record.id}" data-price="${record.sale_price==null?'':yuan(record.sale_price)}" title="双击填写出售价格">${record.sale_price==null?'—':yuan(record.sale_price)}</button>`,
      `<span data-purchase-profit="${profit??''}" data-quantity="${record.qty}" class="${profit>0?'order-profit-gain':profit<0?'order-profit-loss':''}">${profit===null?'—':(profit>0?'+':'')+yuan(profit)}</span>`,
      `<span data-purchase-margin>${record.sale_price>0?(profit*100/(record.sale_price*record.qty)).toFixed(1)+'%':'—'}</span>`,
      purchaseNote(record)+(record.note?.trim()?copySerialButton(purchaseSerial(record.note)??record.note.trim()):''),
      record.functional_issue?`<span class="purchase-record-text purchase-issue-text" title="${h(record.functional_issue)}">${h(record.functional_issue)}</span>`:'—',
      record.flaws?`<span class="purchase-record-text purchase-issue-text" title="${h(record.flaws)}">${h(record.flaws)}</span>`:'—',
      `<span class="purchase-record-text" data-warranty title="${h(record.warranty)}">${h(record.warranty)||'—'}</span>`,
      h(purchaseReturnStatuses.get(record.return_status)),
      `<a href="/purchases/${record.purchase}/edit" aria-label="编辑进货单 ${record.purchase}">编辑</a>`+
      (record.linked?'':` <form class="purchase-delete" method="post" action="/purchases/${record.purchase}/delete" data-confirm-purchase-delete="${record.purchase}"><button type="submit">删除</button></form>`)
    ],{className:purchaseRowClass(record),category,hidden});
  });
  const typeStats=purchaseTypeStats(records);
  const maxTypeQty=Math.max(0,...typeStats.map(([,qty])=>qty));
  const typeChart=typeStats.length?typeStats.map(([label,qty])=>`<div class="purchase-type-chart-row"><span>${h(label)}</span><b style="width:${maxTypeQty?Math.max(4,qty/maxTypeQty*100):0}%"></b><em>${qty} 件</em></div>`).join(''):'<span>—</span>';
  const toggle=`<div class="fields">${select('筛选','filter',[...modes],filter)}
    ${field('内部编号','purchase_sku','search','','placeholder="输入完整内部编号"')}
    <output class="inventory-total">共 <strong data-purchase-count>${visibleCount}</strong> 条记录</output>
    <output class="inventory-total">预估总利润 <strong data-purchase-profit-total class="${visibleProfit>0?'order-profit-gain':visibleProfit<0?'order-profit-loss':''}">¥${yuan(visibleProfit)}</strong></output>
    <output class="inventory-total">总利润率 <strong data-purchase-margin-total>${visibleSales>0?(visibleProfit*100/visibleSales).toFixed(1)+'%':'—'}</strong></output>
    <output class="inventory-total purchase-type-totals">
      <span data-purchase-type-totals>${typeStats.map(([label,qty])=>`${h(label)} ${qty} 件`).join('<br>')||'—'}</span>
      <div class="purchase-type-chart" data-purchase-type-chart>${typeChart}</div>
    </output>
    ${field('快递成本（元/单）','projected_shipping','number','10.00','min="0" step="0.01" required')}${feeFields()}</div>`;
  const headers=['进货单','日期','货源','商品','批次','数量','单价','出售价格','预估利润','利润率','SN 码','功能问题','瑕疵','<button type="button" class="purchase-warranty-sort" data-warranty-sort>保修情况 ↕</button>','退货状态','操作'];
  const empty=rows.length?`<p class="empty" data-purchase-empty${visibleCount?' hidden':''}>没有符合条件的进货记录</p>`:'';
  return layout('进货管理',card('确认入库',products.length?form('/purchases',purchaseFields()+
    repeat(purchaseLine(products,{product:records[0]?.product})),'确认入库','enctype="multipart/form-data"'):'<p>请先<a href="/inventory">登记商品</a>。</p>')+
    card('进货记录','<div id="purchase-records">'+toggle+table(headers,rows)+empty+'</div>'));
}
function orderBadge(kind,label) {
  return `<span class="order-badge order-badge--${h(kind)}">${h(label)}</span>`;
}
function orderProfit(o,cost) {
  const gross=o.amount+o.buyer_freight;
  const shipping=o.payer==='buyer'?0:o.freight;
  if(!o.completed&&['refund_open','inspection','refunded'].includes(o.status)) {
    const refunds=returns(o.id).reduce((total,r)=>total+r.refund+r.freight-r.compensation,0);
    return {gross,fee:0,shipping,profit:gross-shipping-refunds};
  }
  const fee=o.completed?o.fee:Math.round(gross*o.fee_permille/1000);
  const afterSales=o.type==='sale'&&o.completed?returns(o.id).filter(r=>r.status==='closed')
    .reduce((total,r)=>total+r.recovered-r.refund-r.freight+r.compensation,0):0;
  return {gross,fee,shipping,profit:(o.type==='test'?0:gross+o.subsidy-cost-o.extra)-shipping-fee+afterSales};
}
function orderTable(items,showDeadline=false) {
  const headers=['订单号','商品名称','下单时间','类型','发货方式','状态','成交金额','快递公司','快递单号','买家备注'];
  if(showDeadline) {
    headers.splice(-1,0,'自动确认倒计时','SN 码备注','操作');
    headers.splice(6,2,'进货成本','成交金额','利润','快递公司');
  }
  const productName=(detail,orderId)=>{
    if(showDeadline) return [...new Set(detail.filter(line=>line.name).map(line=>{
      const name=h(line.name);
      const attrs=`class="order-product-name" title="${name}"`;
      const href=line.purchase?`/purchases/${line.purchase}/edit?from=/orders`:`/orders/${orderId}#direct-name`;
      return `<a ${attrs} href="${href}">${name}</a>`;
    }))].join('<br>')||'—';
    const names=[...new Set(detail.map(line=>line.name).filter(Boolean))].join('、');
    return names?`<span class="order-product-name" title="${h(names)}">${h(names)}</span>`:'—';
  };
  const listAction=o=>{
    const button=(action,label)=>`<form method="post" action="/orders/${o.id}/${action}"><button name="from_list" value="1">${label}</button></form>`;
    if(o.status==='pending'&&o.tracking?.trim()) return button('shipping','发货');
    if(o.status==='shipped'&&!o.completed) return button('complete','确认成交');
    if(o.status==='cancelled') return `<form method="post" action="/orders/${o.id}/delete" data-confirm-order-delete="${h(o.number)}"><button>删除</button></form>`;
    return '—';
  };
  return table(headers,items.map(o=>{
    const packages=[o,...JSON.parse(o.extra_packages??'[]')];
    const detail=lines(o.id);
    const cost=detail.reduce((total,line)=>total+(line.purchase?shipmentCost(line,line):line.cost),0);
    let profitCell='—';
    if(showDeadline&&o.status!=='cancelled') {
      const {profit}=orderProfit(o,cost);
      const color=profit>0?'order-profit-gain':profit<0?'order-profit-loss':'';
      const value=(profit>0?'+':profit<0?'-':'')+yuan(Math.abs(profit));
      profitCell=`<span class="${color}"${o.completed?'':' title="按已登记费用预估"'}>${value}</span>${o.completed?'':' <small>预估</small>'}`;
    }
    return row([
    link(o.id,o.number)+copyValueButton(o.number,'订单号'),
    productName(detail,o.id),
    `<a href="/orders/${o.id}#ordered-time">${h([o.day,o.ordered_time].filter(Boolean).join(' '))}</a>`,
    orderBadge(o.type,o.type==='sale'?'普通销售':'刷单'),
    h(o.platform?o.platform+'直发':'库存发货'),
    orderBadge(o.status,status[o.status]),
    ...(showDeadline?[detail.length?yuan(cost):'—']:[]),
    showDeadline&&['draft','pending','shipped'].includes(o.status)&&!o.completed
      ?`<a href="/orders/${o.id}#order-amount" title="修改成交金额">${yuan(o.amount)}</a>`:yuan(o.amount),
    ...(showDeadline?[profitCell]:[]),packages.map(p=>h(p.carrier)).join('<br>'),packages.map(p=>h(p.tracking)).join('<br>'),
    ...(showDeadline?[o.status==='shipped'&&o.auto_complete_at
      ?`<span class="order-countdown" data-order-countdown="${h(o.auto_complete_at)}" data-countdown-compact title="北京时间 ${h(o.auto_complete_at.replace('T',' '))}">${h(o.auto_complete_at.replace('T',' '))}</span>`:'—',o.sn_note?h(o.sn_note)+copyValueButton(o.sn_note,' SN 码备注'):'—']:[]),
    ...(showDeadline?[listAction(o)]:[]),
    h(o.buyer)
    ]);
  }));
}
function feeFields(selected=['base','shop','worry']) {
  return '<input type="hidden" name="fee_options" value="1">'+
    [['base','基础服务费 0.6%'],['shop','鱼小铺 1%'],['worry','无忧卖 1%'],['fast','加速无忧卖 1.5%']].map(([key,label])=>
      `<label class="checkbox"><input type="checkbox" name="fee_item" value="${key}" ${selected.includes(key)?'checked':''}>${label}</label>`).join('');
}
export function ordersPage() {
  const lots=all(`SELECT b.*,p.sku,p.name,p.grade,i.note,i.functional_issue,i.return_status FROM lots b JOIN products p ON p.id=b.product
    JOIN purchases i ON i.id=b.purchase WHERE i.return_status NOT IN ('pending','returned') ORDER BY (b.available>0) DESC,b.id DESC`);
  const options=lots.map(b=>[
    b.id,
    [b.name,b.sku,b.grade?.trim()||'成色未登记',`批次 ${b.id}（可售 ${b.available}）`].join(' · '),
    purchaseSerial(b.note),batchIssue(b)
  ]);
  const hasStock=options.length>0;
  const modes=hasStock?[['stock','库存发货'],['direct','平台直发']]:[['direct','平台直发']];
  const feeOptions=feeFields();
  const stockFields=hasStock?'<fieldset class="fulfillment" data-fulfillment="stock">'+repeat(select('商品批次','lot',options)+qty())+'</fieldset>':'';
  const directFields='<fieldset class="fulfillment" data-fulfillment="direct"'+(hasStock?' hidden disabled':'')+'><div class="line">'+
    select('采购平台','platform',directPlatforms.map(name=>[name,name]))+field('采购单号','supplier_number')+
    field('商品名称','direct_name','text','','required')+field('数量','direct_qty','number',1,'min="1" required')+
    field('采购总成本（含采购运费）','direct_cost','number','','min="0" step="0.01" required')+'</div></fieldset>';
  const entry = card('录入订单',form('/orders',field('闲鱼订单号','number','text','','required')+field('下单时间（北京时间）','day','datetime-local',beijingMinute(),'required')+select('订单类型','type',types)+select('发货方式','fulfillment',modes)+amount('成交金额','amount')+amount('卖家运费（包邮）','freight')+amount('买家另付运费','buyer_freight')+amount('其他直接支出','extra')+field('SN 码备注','sn_note')+carrierSelect('',true)+field('快递单号','tracking')+field('备注','note')+field('买家备注','buyer')+feeOptions+stockFields+directFields+'<label class="checkbox"><input type="checkbox" name="confirm" checked>保存时确认订单</label>','保存订单'));
  return layout('订单管理',card('订单列表',entry+'<div class="fields">'+
    field('搜索订单','search','search','','data-search placeholder="订单号、商品名称、SN 码、类型、买家、状态" style="width:min(330px, 100%)"')+
    select('订单类型','order_type_filter',[['all','全部'],...types],'all')+'</div>'+
    '<div class="order-list">'+orderTable(listOrders(),true)+'</div>'));
}
export function orderPage(id) {
  const o=order(id);
  const detail=lines(id);
  const endpoint='/orders/'+id;
  const action=(name,fields,label)=>form(endpoint+'/'+name,fields,label);
  const sections=[card('订单 '+h(o.number),`<p>${o.type==='sale'?'普通销售':'刷单'} · ${status[o.status]} · ${h([o.day,o.ordered_time].filter(Boolean).join(' '))}</p><p>成交 ¥${yuan(o.amount)} · 买家运费 ¥${yuan(o.buyer_freight)} · 卖家运费 ¥${yuan(o.payer==='buyer'?0:o.freight)} · 平台服务费 ¥${yuan(o.fee)} · 其他支出 ¥${yuan(o.extra)}</p><p>${h(o.buyer)} ${h(o.note)}</p>`+(o.platform?'<p>'+h(o.platform)+'直发 · 采购单号 '+h(o.supplier_number||'—')+'</p>':'')+table(['商品',o.platform?'来源':'批次','数量',o.platform?'采购总成本':'出库成本'],detail.map(l=>row([h(l.sku?l.sku+' · '+l.name:l.name),o.platform?h(o.platform):l.lot,l.qty,yuan(l.cost)])))+
    (o.status==='draft'?action('confirm','',o.type==='sale'&&!o.platform?'确认并占用库存':'确认订单'):'')+(['draft','pending'].includes(o.status)?action('cancel','','取消订单'):'')+
    (o.status!=='cancelled'?action('type',select('订单类型','type',types,o.type)+field('修改原因','reason','text','','placeholder="发货后修改须填写"'),'更新类型'):''))];
  if(o.platform) sections.push('<section id="direct-name"><h2>修改直发商品名称</h2>'+
    action('direct-name',field('商品名称','direct_name','text',detail[0]?.name,'required'),'保存商品名称')+'</section>');
  if(o.status!=='cancelled') {
    const legacy={0:[],6:['base'],10:['shop'],15:['fast'],16:['base','shop'],20:['shop','worry'],21:['base','fast'],25:['shop','fast'],26:['base','shop','worry'],31:['base','shop','fast']};
    const selected=o.fee_items?.split(',')??legacy[o.fee_permille];
    sections.push(card('平台服务费',action('fees',feeFields(selected),'保存服务费')));
  }
  if(['draft','pending','shipped'].includes(o.status)&&!o.completed) {
    sections.push(card('买家另付运费',action('buyer-freight',amount('买家另付运费（元）','buyer_freight',o.buyer_freight),'保存买家运费')));
    sections.push('<section id="order-amount"><h2>修改成交金额</h2>'+
      action('amount',amount('成交金额（元）','amount',o.amount),'保存成交金额')+'</section>');
  }
  if(!o.platform && o.status!=='cancelled') {
    const used=new Set(detail.map(line=>line.lot));
    const physicalReturns=new Set(returns(id).filter(entry=>entry.qty>0).map(entry=>entry.line));
    const batches=all(`SELECT b.id,b.available,p.sku,p.name,i.day,i.functional_issue,i.return_status FROM lots b
      JOIN products p ON p.id=b.product JOIN purchases i ON i.id=b.purchase WHERE i.return_status NOT IN ('pending','returned') ORDER BY b.id DESC`);
    const replacements=detail.filter(line=>line.lot&&!physicalReturns.has(line.id)).map(line=>{
      const options=batches.filter(batch=>!used.has(batch.id) &&
        (o.type!=='sale'||(!o.shipped||batch.day<=o.shipped) &&
          ((o.status!=='pending'&&!o.shipped)||batch.available>=line.qty)))
        .map(batch=>[batch.id,`${batch.sku} · ${batch.name} · 批次 ${batch.id}（可售 ${batch.available}）`,null,batchIssue(batch)]);
      return '<p>'+h(line.sku+' · '+line.name)+' · 批次 '+line.lot+'</p>'+
        (options.length?action('replace',`<input type="hidden" name="line" value="${line.id}">`+
          select('新商品批次','lot',[['','请选择批次'],...options]),'保存更换'):'<p>暂无可更换批次。</p>');
    });
    if(replacements.length) sections.push(card('更换商品批次',replacements.join('')));
  }
  const warranties=detail.map(line=>(detail.length>1&&line.lot?'批次 '+line.lot+'：':'')+h(line.warranty?.trim()||'未登记'));
  sections.push(card('SN 码备注',action('sn',field('SN 码备注','sn_note','text',o.sn_note)+
    '<div>保修情况<br>'+warranties.join('<br>')+'</div>','保存 SN 码备注')));
  sections.push('<section id="ordered-time"><h2>修改下单时间</h2>'+
    action('ordered',field('下单时间（北京时间）','day','datetime-local',o.day+'T'+(o.ordered_time??'00:00'),'required'),'保存下单时间')+
    '</section>');
  const packageRow=(p={})=>'<div class="line">'+carrierSelect(p.carrier)+field('快递单号','tracking','text',p.tracking,'required')+'<button type="button" class="secondary" data-remove>移除</button></div>';
  const packageFields='<div class="items">'+[o,...JSON.parse(o.extra_packages??'[]')].map(packageRow).join('')+'</div><button type="button" class="secondary" data-add>添加快递</button><template>'+packageRow()+'</template>';
  if(o.status==='pending'||o.shipped) sections.push(card('物流与快递成本',action('shipping',field('发货时间（北京时间）','day','datetime-local',o.shipped?o.shipped+'T'+(o.shipped_time??'23:59'):beijingMinute(),'required')+packageFields+amount('卖家实付快递成本（合计）','freight',o.freight)+select('承担方','payer',payers,o.payer)+amount('平台补贴','subsidy',o.subsidy)+field('快递备注','note','text',o.shipping_note),o.shipped?'更新物流':'确认发货')));
  if(o.shipped && !o.completed) {
    const countdown=o.status==='shipped'&&o.auto_complete_at?
      `<p class="order-countdown" data-order-countdown="${h(o.auto_complete_at)}">自动确认时间（北京时间） <time datetime="${h(o.auto_complete_at)}+08:00">${h(o.auto_complete_at.replace('T',' '))}</time></p>`:'';
    sections.push(card('确认成交',countdown+action('complete',date('成交日期'),'确认成交')));
  }
  if(o.shipped) {
    const records=returns(id).map(r=>{
      const rid=`<input type="hidden" name="return_id" value="${r.id}">`;
      const next=r.status==='inspection' && o.type==='sale'?action('inspect',rid+field('恢复可售数量','good','number',r.qty,'min="0" max="'+r.qty+'" required')+field('检查结果','result','text','','required'),'完成检查'):
        r.status==='open' && (o.type==='sale'||r.qty===0)?action(r.qty?'receive':'refund',rid,r.qty?'登记收货':'确认退款'):
        r.status==='closed'&&r.qty===0&&o.type==='sale'&&!o.platform
          ?action('receive',rid+field('实际退回数量','received_qty','number',1,'min="1" required'),'补登退货收货'):'';
      return row([h(r.name),h(r.day),yuan(r.refund),yuan(r.freight),r.qty,({open:'处理中',inspection:'待检查',closed:'已处理'})[r.status],h(r.note),h(r.result),`<div id="return-${r.id}">${next}</div>`]);
    });
    sections.push(card('售后记录',table(['商品','退款日期','退款','退货运费','退货数量','进度','备注','检查结果','操作'],records)));
    sections.push(card('登记售后',action('add',select('商品','line',detail.map(l=>[l.id,l.lot?l.name+' · 批次 '+l.lot:l.name]))+date('退款日期')+amount('退款金额','refund')+amount('退货快递成本','freight')+(o.type==='sale'&&!o.platform?field('退货数量（仅退款填 0）','qty','number','0','min="0" required'):'<input type="hidden" name="qty" value="0">')+field('备注','note'),'登记售后')));
  }
  return layout('订单详情',sections.join(''));
}
export function afterSalesPage() {
  const records=all(`SELECT r.*,o.number,o.id AS oid,o.completed,o.type,l.lot,
    o.amount+o.buyer_freight-CASE WHEN o.payer='buyer' THEN 0 ELSE o.freight END
      -SUM(r.refund+r.freight-r.compensation) OVER (PARTITION BY o.id) AS retained,
    COALESCE(p.name,d.product_name) AS name
    FROM returns r JOIN lines l ON l.id=r.line JOIN orders o ON o.id=l.order_id
    LEFT JOIN lots b ON b.id=l.lot LEFT JOIN products p ON p.id=b.product
    LEFT JOIN direct_shipments d ON d.order_id=o.id ORDER BY r.id DESC`);
  return layout('售后管理',card('售后进度',table(['订单','商品','日期','退款','退货数量','买家退货补偿','预计净留金额','进度','结果'],
    records.map(r=>row([link(r.oid,r.number),h(r.name),h(r.day),yuan(r.refund),r.qty,
      r.type==='sale'?form('/orders/'+r.oid+'/compensation',`<input type="hidden" name="return_id" value="${r.id}">`+amount('实收（元）','compensation',r.compensation),'保存'):'—',
      r.completed?'—':`<span class="${r.retained>0?'order-profit-gain':r.retained<0?'order-profit-loss':''}">${r.retained>0?'+':''}${Number(yuan(r.retained))}</span>`,
      ({open:'处理中',inspection:'待检查',closed:'已处理'})[r.status],h(r.result)+
      (r.status==='closed'&&r.qty===0&&r.type==='sale'&&r.lot?`<a href="/orders/${r.oid}#return-${r.id}">补登退货收货</a>`:'')])))));
}
export const metrics=(entries,key)=>entries.reduce((sum,e)=>sum+(e[key]??0),0);
const tile=(name,value,breakdown)=>breakdown
  ?`<div class="tile shipping-tile" tabindex="0" aria-describedby="${breakdown.id}">
    <span>${name}</span><strong>${value}</strong>
    <div class="shipping-breakdown" id="${breakdown.id}" role="tooltip">
      <div>普通销售 <b>${breakdown.sale}</b></div>
      <div>刷单 <b>${breakdown.test}</b></div>
    </div></div>`
  :`<div class="tile"><span>${name}</span><strong>${value}</strong></div>`;
export function home() {
  const month=today().slice(0,7);
  const range=reportRange(new URLSearchParams());
  const entries=report(range,'sale');
  const waiting=all("SELECT orders.*,d.platform FROM orders LEFT JOIN direct_shipments d ON d.order_id=orders.id WHERE status='pending' ORDER BY id DESC");
  const after=all("SELECT orders.*,d.platform FROM orders LEFT JOIN direct_shipments d ON d.order_id=orders.id WHERE status IN ('refund_open','inspection') ORDER BY id DESC");
  const saleShipping=metrics(entries.filter(e=>e.label==='成交'),'shipping');
  const testShipping=testShippingCost(month);
  const saleFees=metrics(entries,'fee');
  const testFees=metrics(report(range,'test'),'fee');
  const netProfit=metrics(entries,'profit')-testShipping-testFees;
  const profitTile=tile('本月已确认利润',(netProfit<0?'-':'')+'¥'+yuan(Math.abs(netProfit)));
  const shippingTile=`<div class="tile shipping-tile" tabindex="0" aria-describedby="shipping-breakdown">
    <span>本月快递成本</span><strong>¥${yuan(saleShipping+testShipping)}</strong>
    <div class="shipping-breakdown" id="shipping-breakdown" role="tooltip">
      <div>普通订单 <b>¥${yuan(saleShipping)}</b></div>
      <div>刷单 <b>¥${yuan(testShipping)}</b></div>
    </div>
  </div>`;
  const feeTile=tile('本月平台服务费','¥'+yuan(saleFees+testFees));
  return layout('工作台',`<div class="tiles">${tile('本月成交额','¥'+yuan(metrics(entries,'sales')))}${profitTile}${shippingTile}${feeTile}${tile('当前库存成本','¥'+yuan(inventoryValue()))}</div>`+
    card('待发货（'+waiting.length+'）',orderTable(waiting))+card('待处理售后（'+after.length+'）',orderTable(after)));
}
export const columns=(type)=>type==='test'?[['sales','刷单金额'],['qty','商品数'],['shipping','快递成本'],['fee','平台服务费']]:[['sales','成交额'],['refund','退款额'],['cost','商品成本'],['shipping','快递成本'],['fee','平台服务费'],['profit','利润']];
export function reports(range,type) {
  const {period,start,end}=range;
  const entries=report(range,type);
  const cols=columns(type);
  const testEntries=type==='test'?entries:entries.filter(entry=>
    entry.label==='刷单快递成本'||entry.label==='刷单成交');
  const breakdown=(key,total,test,format)=>type==='all'
    ?{id:'report-breakdown-'+key,sale:format(total-test),test:format(test)}:undefined;
  const currency=value=>'¥'+yuan(value);
  const amounts=cols.map(([key,label])=>{
    const total=metrics(entries,key);
    return tile(label,key==='qty'?total:currency(total),
      ['sales','shipping','fee'].includes(key)?breakdown(key,total,metrics(testEntries,key),currency):undefined);
  });
  if(type==='test') {
    amounts.unshift(tile('刷单订单数',entries.filter(entry=>entry.label==='刷单').length));
  } else {
    const count=entries.filter(e=>e.label==='成交'||e.label==='刷单成交').length;
    const testCount=testEntries.filter(e=>e.label==='刷单成交').length;
    amounts.splice(1,0,tile('交易成功笔数',count+' 笔',breakdown('count',count,testCount,n=>n+' 笔')));
    const sales=metrics(entries,'sales');
    const net=metrics(entries.filter(e=>e.label==='成交'),'sales')-metrics(entries,'refund');
    amounts.push(tile('利润率',net?(metrics(entries,'profit')/net*100).toFixed(1)+'%':'—'),tile('客单价',count?'¥'+yuan(sales/count):'—'),tile(end?'期末库存成本':'当前库存成本','¥'+yuan(end?inventoryAt(end):inventoryValue())));
  }
  if(type==='all'||type==='test') {
    amounts.push(tile('刷单总成本','¥'+yuan(metrics(testEntries,'shipping')+metrics(testEntries,'fee'))));
  }
  const query=new URLSearchParams({period,type});
  const detailCols=cols.map(column=>{
    if(column[0]==='sales' && type!=='test') return ['cost','商品成本'];
    if(column[0]==='cost') return ['sales','成交额'];
    return column;
  });
  if(period==='custom') {
    query.set('start',start);
    query.set('end',end);
  }
  return layout('经营报表',card('筛选',`<form method="get" action="/reports" data-report-filter><div class="fields">${select('日期范围','period',reportPeriods,period)}${select('订单类型','type',type==='sale'?[['all','全部'],...types]:[['all','全部'],types[1]],type)}<div class="fields" data-custom-dates>${field('开始日期','start','date',start||today())}${field('结束日期','end','date',end||today())}</div><a class="button secondary" href="/export?${h(query.toString())}">导出 CSV</a></div></form>`)+
    `<div class="tiles report-summary">${amounts.join('')}</div>`+card('报表明细',table(['订单','日期','事项',...detailCols.map(c=>c[1])],entries.map(e=>row([
      link(e.id,e.number),h(e.day),e.label,...detailCols.map(([key])=>{
        const value=e[key]??0;
        if(key==='qty') return value;
        if((key==='shipping'||key==='fee') && value>0) return `<span class="order-profit-loss">${yuan(-value)}</span>`;
        if(key!=='profit'||value===0) return yuan(value);
        return `<span class="${value>0?'order-profit-gain':'order-profit-loss'}">${value>0?'+':''}${yuan(value)}</span>`;
      })
    ]))),'report-details'));
}
export function auditPage() {
  return layout('操作记录',card('库存与订单变更',table(['时间','对象','记录编号','变更'],all('SELECT * FROM audit ORDER BY id DESC').map(a=>row([h(a.at)+' UTC',h(a.entity),a.ref,h(a.change)])))));
}
