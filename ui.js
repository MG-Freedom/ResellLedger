document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button) return;
  if(button.hasAttribute('data-back')) history.back();
  if(button.hasAttribute('data-add')) {
    const items=button.previousElementSibling;
    const template=button.nextElementSibling;
    const clone=(template instanceof HTMLTemplateElement?template.content.firstElementChild:items.firstElementChild).cloneNode(true);
    for(const input of clone.querySelectorAll('input')) input.value=input.defaultValue;
    items.append(clone);
    clone.querySelector('select, input:not([type="hidden"])').focus();
  }
  if(button.hasAttribute('data-remove')) {
    const line=button.closest('.line');
    if(line.parentElement.children.length>1) line.remove();
  }
});
const auctionEstimate=document.querySelector('[data-auction-estimate]');
if(auctionEstimate) {
  const read=input=>input.value!==''&&input.validity.valid?input.valueAsNumber:null;
  const cents=value=>value===null?null:Math.round(value*100);
  const format=value=>value===null?'—':'¥'+(value/100).toFixed(2);
  const render=(name,value)=>{
    const output=auctionEstimate.querySelector('[data-auction-'+name+']');
    if(output.textContent!==value) output.textContent=value;
    return output;
  };
  const update=()=>{
    const input=name=>read(auctionEstimate.querySelector('[name="auction_'+name+'"]'));
    const bid=cents(input('bid'));
    auctionEstimate.querySelector('[data-auction-raise]').disabled=bid===null||bid<=0;
    const extra=cents(input('extra'));
    const shipping=cents(input('shipping'));
    const rate=cents(input('rate'));
    const items=[...auctionEstimate.querySelectorAll('.items .line')].map(line=>({
      line,
      qty:read(line.querySelector('[name="auction_qty"]')),
      retail:cents(read(line.querySelector('[name="auction_retail"]'))),
      price:cents(read(line.querySelector('[name="auction_sale"]')))
    }));
    const count=items.every(item=>item.qty!==null)?items.reduce((sum,item)=>sum+item.qty,0):null;
    const costable=items.filter(item=>item.qty!==null&&item.retail!==null&&item.retail>0);
    const retailTotal=costable.reduce((sum,item)=>sum+item.retail*item.qty,0);
    const missing=items.length-costable.length;
    const unitFee=price=>Math.round(price*rate/10000);
    render('cost-status',[
      bid===null?'请填写上方的「整批拍卖价」，即可计算进货单价。':'',
      missing?`还有 ${missing} 款需要填写数量或大于 0 的新品单价。`:'',
      missing&&bid!==null&&retailTotal>0?'当前仅按资料齐全的商品分摊，补齐后会重算。':''
    ].join(''));
    for(const item of items) {
      const output=item.line.querySelector('[data-auction-unit-cost]');
      const incomplete=item.qty===null||item.retail===null||item.retail<=0;
      const cost=bid!==null&&!incomplete?Math.round(bid*(item.retail/retailTotal)):null;
      output.value=incomplete?'待补资料':bid===null?'待填整批拍卖价':missing?'暂估 '+format(cost):format(cost);
      const profit=cost!==null&&count>0&&item.price!==null&&rate!==null&&shipping!==null&&extra!==null
        ?item.price-cost-unitFee(item.price)-shipping-Math.round(extra/count):null;
      const profitField=item.line.querySelector('[data-auction-line-profit]');
      profitField.value=profit===null?'—':(profit>0?'+':'')+(profit/100).toFixed(2);
      profitField.classList.toggle('order-profit-gain',profit>0);
      profitField.classList.toggle('order-profit-loss',profit<0);
      item.line.querySelector('[data-auction-line-margin]').value=profit!==null&&item.price>0
        ?(profit*100/item.price).toFixed(1)+'%':'—';
    }
    const priced=count!==null&&items.every(item=>item.price!==null);
    const sales=priced?items.reduce((sum,item)=>sum+item.price*item.qty,0):null;
    const fee=priced&&rate!==null
      ?items.reduce((sum,item)=>sum+unitFee(item.price)*item.qty,0):null;
    const freight=count!==null&&shipping!==null?count*shipping:null;
    const profit=[sales,fee,freight,bid,extra].every(value=>value!==null)
      ?sales-fee-freight-bid-extra:null;
    render('qty',count===null?'—':count+' 件');
    render('sales',format(sales));
    render('fee',format(fee));
    render('freight',format(freight));
    const profitOutput=render('profit',profit===null?'—':(profit>0?'+':'')+(profit/100).toFixed(2));
    profitOutput.classList.toggle('order-profit-gain',profit>0);
    profitOutput.classList.toggle('order-profit-loss',profit<0);
    render('margin',profit!==null&&sales>0?(profit*100/sales).toFixed(1)+'%':'—');
  };
  auctionEstimate.querySelector('[data-auction-raise]').addEventListener('click',()=>{
    const bid=auctionEstimate.querySelector('[name="auction_bid"]');
    bid.value=Math.ceil(cents(read(bid))*101/10000);
    update();
  });
  const productLists=new Map([...auctionEstimate.querySelectorAll('#auction-products option')]
    .map(option=>[option.value,option.dataset.priceList]));
  auctionEstimate.addEventListener('input',event=>{
    if(event.target.name==='auction_product') {
      const sale=event.target.closest('.line').querySelector('[name="auction_sale"]');
      sale.setAttribute('list',productLists.get(event.target.value)||'auction-prices');
    }
    update();
  });
  const updateMoveButtons=()=>{
    for(const line of auctionEstimate.querySelector('.items').children) {
      line.querySelector('[data-auction-move="up"]').disabled=!line.previousElementSibling;
      line.querySelector('[data-auction-move="down"]').disabled=!line.nextElementSibling;
    }
  };
  auctionEstimate.addEventListener('click',event=>{
    const button=event.target.closest('[data-auction-move]');
    if(!button) return;
    const line=button.closest('.line');
    if(button.dataset.auctionMove==='up') line.previousElementSibling.before(line);
    else line.nextElementSibling.after(line);
    updateMoveButtons();
    (button.disabled?line.querySelector('[data-auction-move]:enabled'):button)?.focus();
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('button[data-add],button[data-remove]');
    if(button&&event.composedPath().includes(auctionEstimate)) {
      updateMoveButtons();
      update();
    }
  });
  updateMoveButtons();
  update();
  const preview=auctionEstimate.querySelector('[data-auction-preview]');
  const image=auctionEstimate.querySelector('[data-auction-image]');
  const recognize=auctionEstimate.querySelector('[data-auction-recognize]');
  const status=auctionEstimate.querySelector('[data-auction-ocr-status]');
  let recognized=[];
  const showStatus=message=>{
    status.textContent=message;
    status.hidden=!message;
  };
  recognize.addEventListener('click',async()=>{
    preview.hidden=true;
    if(!image.files.length) return showStatus('请先选择一张拍卖商品截图。');
    const body=new FormData();
    body.set('image',image.files[0]);
    recognize.disabled=image.disabled=true;
    showStatus('正在识别图片…');
    try {
      const response=await fetch('/auction-estimate/import',{method:'POST',body});
      const result=await response.json();
      if(!response.ok) throw new Error(result.message);
      recognized=result.items;
      const count=recognized.reduce((sum,item)=>sum+item.qty,0);
      const rows=recognized.map(item=>{
        const row=document.createElement('li');
        const label=document.createElement('label');
        const candidates=item.priceCandidates??[];
        const needsReview=candidates.length>1;
        label.textContent=`${item.name} · ${item.qty} 件 · 新品单价（元）`+
          (needsReview?` · 请核对（候选：${candidates.join(' / ')}）`:'')+
          (item.referenceRetail!==undefined?' · 已带入同款参考价':'');
        const price=document.createElement('input');
        price.type='number';
        price.min='0';
        price.step='0.01';
        if(item.referenceRetail!==undefined) price.value=item.referenceRetail.toFixed(2);
        else if(needsReview) price.placeholder='请输入核对后的价格';
        else price.value=item.retail.toFixed(2);
        label.append(price);
        row.append(label);
        return row;
      });
      preview.querySelector('ul').replaceChildren(...rows);
      const expected=result.total===null?'未识别到截图总件数。':
        `截图标注 ${result.total} 件${count===result.total?'，数量一致。':'，数量有出入，请核对。'}`;
      showStatus(`识别到 ${recognized.length} 款，共 ${count} 件。${expected}请对照原图核对商品名称和新品价。`);
      preview.hidden=false;
    } catch(error) {
      showStatus(error.message||'图片识别失败，请重试。');
    } finally {
      recognize.disabled=image.disabled=false;
    }
  });
  image.addEventListener('change',()=>{
    preview.hidden=true;
    showStatus('');
  });
  auctionEstimate.querySelector('[data-auction-cancel]').addEventListener('click',()=>{
    preview.hidden=true;
    showStatus('');
  });
  auctionEstimate.querySelector('[data-auction-import]').addEventListener('click',()=>{
    const template=auctionEstimate.querySelector('template');
    const prices=[...preview.querySelectorAll('input[type="number"]')];
    if(!prices.every(price=>price.reportValidity())) return;
    const unconfirmed=prices.findIndex((price,index)=>price.value===''&&recognized[index].priceCandidates?.length>1);
    if(unconfirmed!==-1) {
      showStatus('请先填写标有「请核对」的新品单价。');
      prices[unconfirmed].focus();
      return;
    }
    const rows=recognized.map(({name,qty},index)=>{
      const row=template.content.firstElementChild.cloneNode(true);
      row.querySelector('[name="auction_product"]').value=name;
      row.querySelector('[name="auction_qty"]').value=qty;
      row.querySelector('[name="auction_retail"]').value=prices[index].value;
      row.querySelector('[name="auction_sale"]').setAttribute('list',productLists.get(name)||'auction-prices');
      return row;
    });
    auctionEstimate.querySelector('.items').replaceChildren(...rows);
    preview.hidden=true;
    updateMoveButtons();
    update();
    showStatus('商品明细已填入。请核对名称、数量和新品价，再填写预计出售单价。');
  });
}
for(const bar of document.querySelectorAll('[data-stock-width]')) {
  bar.style.width=bar.dataset.stockWidth+'%';
}
document.addEventListener('input',event=>{
  if(event.target.matches('input[name="tracking"]')) {
    const tracking=event.target.value.trim().toUpperCase();
    const carrier=event.target.form?.elements.carrier;
    if(carrier&&tracking.startsWith('JDX')) carrier.value='京东快递';
    else if(carrier&&tracking.startsWith('SF')) carrier.value='顺丰快递';
  }
  if(!event.target.matches('[data-search],[data-in-stock-only],[name="order_type_filter"]')) return;
  const section=event.target.closest('section');
  const query=section.querySelector('[data-search]').value.trim().toLowerCase();
  const inStockOnly=section.querySelector('[data-in-stock-only]')?.checked;
  const orderType=section.querySelector('[name="order_type_filter"]')?.value;
  let total=0;
  for(const row of section.querySelectorAll('tbody tr')) {
    const stockUnits=Number(row.dataset.stockUnits??0);
    row.hidden=!row.textContent.toLowerCase().includes(query)||(inStockOnly&&stockUnits<=0)||
      (orderType==='test'&&!row.querySelector('.order-badge--test'))||
      (orderType==='sale'&&!row.querySelector('.order-badge--sale'));
    if(!row.hidden) total+=stockUnits;
  }
  const count=section.querySelector('[data-stock-total] strong');
  if(count) count.textContent=total;
  const chart=section.querySelector('[data-stock-type-chart]');
  if(chart) {
    const totals=new Map();
    for(const row of section.querySelectorAll('tbody tr:not([hidden])')) {
      const label=row.dataset.stockCategory||'未分类';
      totals.set(label,(totals.get(label)||0)+Number(row.dataset.stockUnits||0));
    }
    const entries=[...totals].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN'));
    const max=Math.max(0,...entries.map(([,qty])=>qty));
    chart.replaceChildren(...entries.map(([label,qty])=>{
      const item=document.createElement('div'); item.className='purchase-type-chart-row';
      const name=document.createElement('span'); name.textContent=label;
      const bar=document.createElement('b'); bar.style.width=(max?qty/max*100:0)+'%';
      const amount=document.createElement('em'); amount.textContent=qty+' 件';
      item.append(name,bar,amount); return item;
    }));
  }
});
document.querySelector('[data-in-stock-only]:checked')?.dispatchEvent(new Event('input',{bubbles:true}));
function updateFulfillment() {
  const mode=document.querySelector('select[name="fulfillment"]');
  if(!mode) return;
  for(const group of mode.form.querySelectorAll('[data-fulfillment]')) {
    const inactive=group.dataset.fulfillment!==mode.value;
    group.hidden=inactive;
    group.disabled=inactive;
  }
}
document.querySelector('select[name="fulfillment"]')?.addEventListener('change',updateFulfillment);
window.addEventListener('pageshow',updateFulfillment);
updateFulfillment();
const orderEntry=document.querySelector('form[action="/orders"]');
document.addEventListener('change',({target})=>{
  if(target.name==='fee_item' && target.checked && ['worry','fast'].includes(target.value)) {
    const other=target.value==='worry'?'fast':'worry';
    target.closest('form,#purchase-records').querySelector(`input[name="fee_item"][value="${other}"]`).checked=false;
  }
});
if(orderEntry) {
  const snNote=orderEntry.elements.sn_note;
  let edited=false;
  function fillSnNote() {
    if(edited) return;
    const serials=[...orderEntry.querySelectorAll('select[name="lot"]:enabled')]
      .map(select=>select.selectedOptions[0]?.dataset.serial).filter(Boolean);
    snNote.value=[...new Set(serials)].join('、');
  }
  snNote.addEventListener('input',()=>{
    edited=true;
    const serial=snNote.value.trim().replace(/^SN\s*(?:码)?\s*[:：]\s*/i,'').toUpperCase();
    if(!serial) return;
    const batches=[...orderEntry.querySelectorAll('select[name="lot"]:enabled')]
      .filter(select=>!select.closest('[data-fulfillment][hidden]'));
    const first=batches[0];
    if(!first||batches.some(select=>select.selectedOptions[0]?.dataset.serial?.toUpperCase()===serial)) return;
    const matches=[...first.options].filter(option=>!option.disabled&&option.dataset.serial?.toUpperCase()===serial);
    if(matches.length===1) first.value=matches[0].value;
  });
  orderEntry.addEventListener('change',event=>{
    if(event.target.matches('select[name="lot"],select[name="fulfillment"]')) fillSnNote();
  });
  document.addEventListener('click',event=>{
    if(event.target.closest('button[data-add],button[data-remove]')?.form===orderEntry) fillSnNote();
  });
  if(snNote.value) edited=true;
  fillSnNote();
}
const orderCountdowns=[...document.querySelectorAll('[data-order-countdown]')].map(element=>({
  element,
  deadline:Date.parse(element.dataset.orderCountdown+'+08:00')
})).filter(({deadline})=>Number.isFinite(deadline));
if(orderCountdowns.length) {
  function updateCountdowns() {
    const now=Date.now();
    let active=false;
    for(const {element,deadline} of orderCountdowns) {
      const compact=element.hasAttribute('data-countdown-compact');
      const remaining=Math.ceil((deadline-now)/1000);
      if(remaining<=0) {
        element.textContent=compact?'等待自动确认':'已到期，等待系统自动确认成交';
        continue;
      }
      const days=Math.floor(remaining/86400);
      const hours=Math.floor(remaining%86400/3600);
      const minutes=Math.floor(remaining%3600/60);
      const seconds=remaining%60;
      const display=`${days}天${hours}小时${minutes}分${seconds}秒`;
      element.textContent=compact?display:'还剩 '+display+' 自动确认成交';
      active=true;
    }
    return active;
  }
  if(updateCountdowns()) {
    const timer=setInterval(()=>{
      if(!updateCountdowns()) clearInterval(timer);
    },1000);
  }
}
document.querySelector('form[data-auto-submit]')?.addEventListener('change',event=>{
  event.currentTarget.requestSubmit();
});
const reportFilter=document.querySelector('[data-report-filter]');
if(reportFilter) {
  const period=reportFilter.elements.period;
  const {start,end}=reportFilter.elements;
  const dates=reportFilter.querySelector('[data-custom-dates]');
  const updateDates=()=>{
    const custom=period.value==='custom';
    dates.hidden=!custom;
    for(const input of dates.querySelectorAll('input')) {
      input.disabled=!custom;
      input.required=custom;
    }
  };
  reportFilter.addEventListener('change',event=>{
    updateDates();
    if(event.target===period&&period.value==='custom') {
      start.value='';
      end.value='';
      end.setCustomValidity('');
      start.focus();
      return;
    }
    end.setCustomValidity(period.value==='custom'&&start.value&&end.value&&start.value>end.value
      ?'结束日期不能早于开始日期':'');
    if(period.value==='custom'&&(!start.value||!end.value)) return;
    reportFilter.requestSubmit();
  });
  updateDates();
}
const purchaseReturnScrollKey='purchase-return-scroll';
document.addEventListener('click',event=>{
  const link=event.target.closest('a[href^="/purchases/"]');
  if(!link||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
  const destination=new URL(link.href);
  if(!/^\/purchases\/\d+\/edit$/.test(destination.pathname)) return;
  sessionStorage.setItem(purchaseReturnScrollKey,JSON.stringify({
    path:location.pathname,top:window.scrollY,left:window.scrollX
  }));
});
window.addEventListener('pageshow',()=>{
  const saved=sessionStorage.getItem(purchaseReturnScrollKey);
  if(!saved) return;
  const position=JSON.parse(saved);
  if(position.path!==location.pathname) return;
  sessionStorage.removeItem(purchaseReturnScrollKey);
  requestAnimationFrame(()=>window.scrollTo({top:position.top,left:position.left,behavior:'instant'}));
});
const purchaseRecords=document.querySelector('#purchase-records');
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-copy-sn]');
  if(!button) return;
  const sn=button.dataset.copySn;
  try {
    if(navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(sn);
    } else {
      const field=document.createElement('textarea');
      field.value=sn;
      field.className='clipboard-field';
      document.body.append(field);
      try {
        field.select();
        if(!document.execCommand('copy')) throw new Error();
      } finally {
        field.remove();
        button.focus();
      }
    }
    button.textContent='已复制';
    setTimeout(()=>{ button.textContent='复制'; },1200);
  } catch {
    window.alert('复制失败，请手动复制 SN 码。');
  }
});
function editPurchaseSalePrice(button) {
  if(button.hidden) return;
  const input=document.createElement('input');
  const unitPrice=button.hasAttribute('data-unit-price');
  input.type='number';
  input.min='0';
  input.step='0.01';
  input.value=button.dataset.price;
  input.required=unitPrice;
  input.setAttribute('aria-label',unitPrice?'进货单价':'出售价格');
  button.hidden=true;
  button.after(input);
  input.select();
  input.focus();
  input.addEventListener('keydown',async event=>{
    if(event.key==='Escape') {
      input.remove();
      button.hidden=false;
      button.focus();
    }
    if(event.key!=='Enter'||!input.reportValidity()) return;
    event.preventDefault();
    input.disabled=true;
    try {
      const response=await fetch('/purchases/batch/'+button.dataset.batch+(unitPrice?'/unit-price':'/sale-price'),{
        method:'POST',headers:{Accept:'application/json'},body:new URLSearchParams({sale_price:input.value})
      });
      const result=await response.json();
      if(!response.ok) throw new Error(result.message);
      button.dataset.price=result.value;
      button.textContent=result.value||'—';
      const profit=button.closest('tr').querySelector('[data-purchase-profit]');
      profit.dataset.purchaseProfit=result.profit??'';
      purchaseRecords.dispatchEvent(new Event('purchase-price-updated'));
      input.remove();
      button.hidden=false;
      button.focus();
    } catch(error) {
      window.alert(error.message);
      input.disabled=false;
      input.focus();
    }
  });
}
purchaseRecords?.addEventListener('dblclick',event=>{
  const button=event.target.closest('.purchase-sale-price');
  if(button) editPurchaseSalePrice(button);
});
purchaseRecords?.addEventListener('click',event=>{
  const button=event.target.closest('.purchase-sale-price');
  if(button&&event.detail===0) editPurchaseSalePrice(button);
});
document.addEventListener('submit',event=>{
  const template=event.submitter?.dataset.confirmTemplateDelete;
  if(template&&!window.confirm(`确定删除模板「${template}」？此操作无法撤销。`)) event.preventDefault();
  const name=event.target.dataset.confirmProductDelete;
  const orderNumber=event.target.dataset.confirmOrderDelete;
  if(orderNumber&&!window.confirm(`确定删除已取消订单 ${orderNumber}？此操作无法撤销。`)) event.preventDefault();
  if(name&&!window.confirm(`确定删除商品「${name}」？此操作无法撤销。`)) event.preventDefault();
});
purchaseRecords?.addEventListener('submit',event=>{
  const id=event.target.dataset.confirmPurchaseDelete;
  if(id&&!window.confirm(`确定删除进货单 #${id}？此操作会删除该单的所有批次并撤销入库，无法撤销。`)) {
    event.preventDefault();
  }
});
if(purchaseRecords) {
  const filter=purchaseRecords.querySelector('select[name="filter"]');
  const skuFilter=purchaseRecords.querySelector('[name="purchase_sku"]');
  const rows=[...purchaseRecords.querySelectorAll('[data-purchase-category]')];
  const warrantySort=purchaseRecords.querySelector('[data-warranty-sort]');
  let warrantyAscending=false;
  const warrantyDate=row=>{
    const parts=row.querySelector('[data-warranty]').textContent.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
    return parts?Number(parts[1])*10000+Number(parts[2])*100+Number(parts[3]):0;
  };
  warrantySort?.addEventListener('click',()=>{
    warrantyAscending=!warrantyAscending;
    warrantySort.textContent='保修情况 '+(warrantyAscending?'↑':'↓');
    warrantySort.closest('th').setAttribute('aria-sort',warrantyAscending?'ascending':'descending');
    const sorted=[...rows].sort((a,b)=>{
      const first=warrantyDate(a);
      const second=warrantyDate(b);
      if(!first||!second) return Number(!first)-Number(!second);
      return warrantyAscending?first-second:second-first;
    });
    rows[0].parentElement.append(...sorted);
  });
  const empty=purchaseRecords.querySelector('[data-purchase-empty]');
  const count=purchaseRecords.querySelector('[data-purchase-count]');
  const profitTotal=purchaseRecords.querySelector('[data-purchase-profit-total]');
  const marginTotal=purchaseRecords.querySelector('[data-purchase-margin-total]');
  const typeTotals=purchaseRecords.querySelector('[data-purchase-type-totals]');
  const typeChart=purchaseRecords.querySelector('[data-purchase-type-chart]');
  const projectedShipping=purchaseRecords.querySelector('[name="projected_shipping"]');
  function filterPurchaseRecords() {
    const bounds=purchaseRecords.getBoundingClientRect();
    const spaceBelow=document.documentElement.scrollHeight-(window.scrollY+bounds.bottom);
    // Keep enough room below the filter to prevent the viewport from snapping upward.
    const minHeight=Math.ceil(window.innerHeight-bounds.top-spaceBelow);
    purchaseRecords.style.minHeight=Math.max(0,minHeight)+'px';
    let visible=0;
    const sku=skuFilter.value.trim().toLowerCase();
    let profit=0;
    let salesTotal=0;
    const totals=new Map();
    const shippingDifference=projectedShipping.validity.valid
      ?Math.round(projectedShipping.valueAsNumber*100)-Math.round(Number(projectedShipping.defaultValue)*100):0;
    const rates={base:6,shop:10,worry:10,fast:15};
    const rate=[...purchaseRecords.querySelectorAll('[name="fee_item"]:checked')].reduce((sum,input)=>sum+rates[input.value],0);
    for(const row of rows) {
      row.hidden=(filter.value!=='all'&&row.dataset.purchaseCategory!==filter.value)||
        (sku!==''&&row.querySelector('[data-purchase-sku]').dataset.purchaseSku.trim().toLowerCase()!==sku);
      const cell=row.querySelector('[data-purchase-profit]');
      const salePrice=row.querySelector('.purchase-sale-price:not([data-unit-price])').dataset.price;
      const unitCents=Math.round(Number(salePrice)*100);
      const feeDifference=Math.round(unitCents*rate/1000)-Math.round(unitCents*26/1000);
      const estimate=cell.dataset.purchaseProfit===''?null:
        Number(cell.dataset.purchaseProfit)-(shippingDifference+feeDifference)*Number(cell.dataset.quantity);
      cell.textContent=estimate===null?'—':(estimate>0?'+':'')+(estimate/100).toFixed(2);
      cell.classList.toggle('order-profit-gain',estimate>0);
      cell.classList.toggle('order-profit-loss',estimate<0);
      const sales=Math.round(Number(salePrice)*100)*Number(cell.dataset.quantity);
      row.querySelector('[data-purchase-margin]').textContent=estimate!==null&&sales>0
        ?(estimate*100/sales).toFixed(1)+'%':'—';
      if(!row.hidden) {
        visible++;
        const skuLabel=row.querySelector('[data-purchase-category-label]').dataset.purchaseCategoryLabel;
        totals.set(skuLabel,(totals.get(skuLabel)||0)+Number(cell.dataset.quantity));
        profit+=estimate??0;
        salesTotal+=sales;
      }
    }
    count.textContent=visible;
    profitTotal.textContent='¥'+(profit/100).toFixed(2);
    marginTotal.textContent=salesTotal>0?(profit*100/salesTotal).toFixed(1)+'%':'—';
    if(typeTotals) {
      typeTotals.style.whiteSpace='pre-line';
      typeTotals.textContent=[...totals].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN')).map(([label,qty])=>`${label} ${qty} 件`).join('\n')||'—';
    }
    if(typeChart) {
      const entries=[...totals].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN'));
      const max=Math.max(0,...entries.map(([,qty])=>qty));
      typeChart.replaceChildren(...entries.map(([label,qty])=>{
        const row=document.createElement('div'); row.className='purchase-type-chart-row';
        const name=document.createElement('span'); name.textContent=label;
        const bar=document.createElement('b'); bar.style.width=(max?Math.max(4,qty/max*100):0)+'%';
        const amount=document.createElement('em'); amount.textContent=qty+' 件';
        row.append(name,bar,amount); return row;
      }));
    }
    profitTotal.classList.toggle('order-profit-gain',profit>0);
    profitTotal.classList.toggle('order-profit-loss',profit<0);
    if(empty) empty.hidden=visible>0;
  }
  filter.addEventListener('change',filterPurchaseRecords);
  skuFilter.addEventListener('input',filterPurchaseRecords);
  projectedShipping.addEventListener('input',filterPurchaseRecords);
  purchaseRecords.addEventListener('purchase-price-updated',filterPurchaseRecords);
  document.addEventListener('change',event=>{
    if(purchaseRecords.contains(event.target)&&event.target.name==='fee_item') filterPurchaseRecords();
  });
  window.addEventListener('pageshow',filterPurchaseRecords);
}
for(const link of document.querySelectorAll('.purchase-photo-link')) {
  const preview=link.querySelector('img');
  function positionPreview() {
    const anchor=link.getBoundingClientRect();
    const width=preview.offsetWidth;
    const height=preview.offsetHeight;
    const above=anchor.top-height-8;
    preview.style.left=Math.max(8,Math.min(anchor.right-width,window.innerWidth-width-8))+'px';
    preview.style.top=Math.max(8,Math.min(above>=8?above:anchor.bottom+8,window.innerHeight-height-8))+'px';
  }
  link.addEventListener('pointerenter',positionPreview);
  link.addEventListener('focus',positionPreview);
}
const imagePreview=document.querySelector('body.image-preview');
for(const upload of document.querySelectorAll('.purchase-photo-upload')) {
  const input=upload.querySelector('input[type="file"]');
  const status=upload.querySelector('[data-purchase-photo-status]');
  let selected=[];
  let saving=false;
  input.form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(saving) return;
    saving=true;
    try {
      const response=await fetch(input.form.action,{
        method:'POST',headers:{Accept:'application/json'},body:new FormData(input.form)
      });
      const result=await response.json();
      if(response.ok) location.assign(result.location);
      else window.alert(result.message);
    } catch {
      window.alert('保存失败，请稍后重试。');
    } finally {
      saving=false;
    }
  });
  upload.querySelector('[data-add-purchase-photo]').addEventListener('click',()=>input.click());
  input.addEventListener('change',()=>{
    const next=[...selected,...input.files];
    if(next.length<=5) selected=next;
    const files=new DataTransfer();
    for(const file of selected) files.items.add(file);
    input.files=files.files;
    status.textContent=next.length>5
      ?`每次最多上传 5 张，已保留之前选择的 ${selected.length} 张。`
      :`已选 ${selected.length} 张，保存后上传。`;
  });
  input.form.addEventListener('reset',()=>{
    selected=[];
    status.textContent='';
  });
}
if(imagePreview) {
  const arrows=[...imagePreview.querySelectorAll('[data-image-key]')];
  for(const arrow of arrows) arrow.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
    event.preventDefault();
    location.replace(arrow.href);
  });
  document.addEventListener('keydown',event=>{
    const arrow=arrows.find(link=>link.dataset.imageKey===event.key);
    if(!arrow || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    location.replace(arrow.href);
  });
  imagePreview.addEventListener('click',event=>{
    if(event.target!==imagePreview) return;
    if(document.referrer && new URL(document.referrer).origin===location.origin && history.length>1) {
      history.back();
    } else {
      location.replace('/purchases');
    }
  });
}
