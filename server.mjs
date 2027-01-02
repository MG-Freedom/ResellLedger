import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import * as ledger from './ledger.mjs';
import * as view from './views.mjs';


const imageDir=join(ledger.data,'images');
mkdirSync(imageDir,{recursive:true});
const files=new Map([
  ['/style.css',['text/css; charset=utf-8',readFileSync(new URL('./style.css',import.meta.url))]],
  ['/ui.js',['text/javascript; charset=utf-8',readFileSync(new URL('./ui.js',import.meta.url))]]
]);
const imageTypes={png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif'};
function send(response,status,body,type='text/html; charset=utf-8') {
  response.writeHead(status,{'Content-Type':type});
  response.end(body);
}
function redirect(response,path) {
  response.writeHead(303,{Location:path});
  response.end();
}
function imageExtension(bytes) {
  if(bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'png';
  if(bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) return 'jpg';
  if(['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6))) return 'gif';
  if(bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'webp';
  throw new Error('请上传 PNG、JPEG、GIF 或 WebP 图片');
}
const MiB=1024*1024;
const maxImageSize=7*MiB;
const maxPurchasePhotos=5;
async function formData(request,limit=maxImageSize+MiB) {
  const chunks=[];
  let length=0;
  for await(const chunk of request) {
    length+=chunk.length;
    if(length>limit) throw new Error('请求过大，每张图片上限为 7 MB');
    chunks.push(chunk);
  }
  return new Request('http://localhost',{method:'POST',headers:{'Content-Type':request.headers['content-type']??'application/x-www-form-urlencoded'},body:Buffer.concat(chunks)}).formData();
}
async function saveImage(upload) {
  if(!(upload instanceof File)||!upload.size) return null;
  ledger.check(upload.size<=maxImageSize,'图片上限为 7 MB');
  const bytes=Buffer.from(await upload.arrayBuffer());
  const image=randomUUID()+'.'+imageExtension(bytes);
  writeFileSync(join(imageDir,image),bytes,{flag:'wx'});
  return image;
}
let auctionOcrRunning=false;
async function recognizeAuction(upload) {
  ledger.check(upload instanceof File&&upload.size>0&&upload.size<=maxImageSize,'请选择不超过 7 MB 的截图');
  const bytes=Buffer.from(await upload.arrayBuffer());
  imageExtension(bytes);
  ledger.check(!auctionOcrRunning,'正在识别另一张截图，请稍后再试');
  auctionOcrRunning=true;
  try {
    const read=dpi=>new Promise((resolve,reject)=>{
      const installed=process.platform==='win32'&&process.env.ProgramFiles
        ?join(process.env.ProgramFiles,'Tesseract-OCR','tesseract.exe'):null;
      const executable=process.env.TESSERACT_PATH||(installed&&existsSync(installed)?installed:'tesseract');
      const localLanguages=join(ledger.data,'tessdata');
      const languageArgs=existsSync(join(localLanguages,'chi_sim.traineddata'))&&existsSync(join(localLanguages,'eng.traineddata'))
        ?['--tessdata-dir',localLanguages]:[];
      const child=execFile(executable,
        ['stdin','stdout',...languageArgs,'-l','chi_sim+eng','--psm','6',...(dpi?['--dpi',String(dpi)]:[]),'-c','thresholding_method=2'],{timeout:20000,maxBuffer:512*1024},(error,output)=>{
          if(error) reject(new Error(error.code==='ENOENT'?'服务器未安装 Tesseract 中文识别组件':'截图识别失败，请检查中文识别组件或换一张清晰的截图'));
          else resolve(output);
        });
      child.stdin.on('error',()=>{});
      child.stdin.end(bytes);
    });
    const parse=raw=>{
      const text=raw.normalize('NFKC').replace(/(?<=[\p{Script=Han}])[ \t]+(?=[\p{Script=Han}])/gu,'');
      const total=Number(text.match(/全部\s*商品\s*(\d+)\s*件/)?.[1]??text.match(/全部\s*\((\d+)\)/)?.[1])||null;
      const pattern=/^[^\n]*?(?<![\d.,])(\d+(?:[.,]\d{1,2})?)(?:[ \t]*共[ \t]*|[ \t]+)(\d+)[ \t]*件/gm;
      const items=[];
      let start=0;
      for(const match of text.matchAll(pattern)) {
        const lines=text.slice(start,match.index).split(/\r?\n/);
        start=match.index+match[0].length;
        if(/全部\s*商品/.test(match[0])) continue;
        const heading=lines.findLast(line=>/\d\s*成新.{4,}/.test(line)&&!/^\s*自营/.test(line))
          ??lines.findLast(line=>/(?:微软|xbox|microsoft)/i.test(line));
        const name=heading?.replace(/^.*?[【\[]\s*\d+\s*成新\s*[】\]]\s*/,'').trim();
        items.push({name:name||'待核对商品',retail:Number(match[1].replace(',','.')),qty:Number(match[2])});
      }
      return {items,total};
    };
    const passes=[];
    for(const dpi of [300,null,600]) passes.push(parse(await read(dpi)));
    const total=passes.find(pass=>pass.total!==null)?.total??null;
    const complete=pass=>total!==null&&pass.items.reduce((sum,item)=>sum+item.qty,0)===total;
    const primary=passes.find(complete)??passes.reduce((best,pass)=>pass.items.length>best.items.length?pass:best);
    const items=primary.items;
    const aligned=passes.filter(pass=>pass.items.length===items.length&&pass.items.every((item,index)=>item.qty===items[index].qty));
    for(const [index,item] of items.entries()) {
      const prices=aligned.map(pass=>pass.items[index].retail);
      item.retail=prices.find(price=>prices.filter(value=>value===price).length>prices.length/2)??item.retail;
      item.priceCandidates=[...new Set(prices)].sort((a,b)=>a-b);
      if(item.priceCandidates.length>1) {
        // Retail prices verified against the auction example.
        const references=[
          [/Xbox\s*无线控制器\s*2020\s*基础款(?:\s*[（(]?(?:黑色?|白色?)[）)]?)?\s*$/i,398],
          [/Xbox\s+Nano\s*口袋(?:手柄)?\s*$/i,329],
          [/Xbox\s*无线控制器\s*磨砂黑\s*\+\s*USB(?:-C?)?(?:\s*线缆)?\s*$/i,398]
        ];
        const reference=references.find(([pattern])=>pattern.test(item.name));
        if(reference) item.referenceRetail=reference[1];
      }
    }
    ledger.check(items.length,'没有识别到同时包含新品价和数量的商品，请上传清晰的商品清单截图');
    return {items,total};
  } finally {
    auctionOcrRunning=false;
  }
}
async function saveProduct(form,id) {
  const name=ledger.required(form.get('name'));
  const sku=ledger.required(form.get('sku'));
  const image=await saveImage(form.get('image'));
  let retiredImage;
  try {
    const fields=[sku,name,form.get('model'),form.get('grade'),form.get('flaws'),form.get('location')];
    if(id===undefined) {
      ledger.run('INSERT INTO products(sku,name,model,grade,flaws,location,image) VALUES (?,?,?,?,?,?,?)',...fields,image);
    } else {
      retiredImage=ledger.transaction(()=>{
        const product=ledger.one('SELECT image FROM products WHERE id=?',id);
        ledger.check(product,'商品不存在');
        const nextImage=image??(form.has('remove_image')?null:product.image);
        ledger.run('UPDATE products SET sku=?,name=?,model=?,grade=?,flaws=COALESCE(?,flaws),location=?,image=? WHERE id=?',...fields,nextImage,id);
        return product.image!==nextImage?product.image:null;
      });
    }
  } catch(error) {
    if(image) rmSync(join(imageDir,image));
    throw error;
  }
  if(retiredImage) {
    try { rmSync(join(imageDir,retiredImage),{force:true}); }
    catch(error) { console.error('Could not remove superseded product image',error); }
  }
}
async function savePurchase(form,id) {
  const photos=form.getAll('product_image').filter(file=>file instanceof File&&file.size);
  ledger.check(photos.length<=maxPurchasePhotos,'每次最多上传 5 张商品图片');
  const uploads=[];
  const retired=[];
  let report;
  try {
    for(const photo of photos) uploads.push(await saveImage(photo));
    report=await saveImage(form.get('report_image'));
    ledger.transaction(()=>{
      const purchaseId=ledger.purchase(form,id);
      const removals=new Set(form.getAll('remove_product_image'));
      for(const {image} of ledger.purchasePhotos(purchaseId)) {
        if(!removals.has(image)) continue;
        ledger.run('DELETE FROM purchase_photos WHERE purchase_id=? AND image=?',purchaseId,image);
        ledger.run('DELETE FROM purchase_images WHERE purchase_id=? AND image=?',purchaseId,image);
        retired.push(image);
      }
      for(const image of uploads) ledger.run('INSERT INTO purchase_photos VALUES (?,?)',purchaseId,image);
      if(report) {
        const previous=ledger.purchaseRecord(purchaseId).report_image;
        if(previous) retired.push(previous);
        ledger.run('INSERT INTO purchase_reports VALUES (?,?) ON CONFLICT(purchase_id) DO UPDATE SET image=excluded.image',purchaseId,report);
      }
    });
  } catch(error) {
    for(const image of [...uploads,report].filter(Boolean)) rmSync(join(imageDir,image),{force:true});
    throw error;
  }
  for(const image of retired) {
    try { rmSync(join(imageDir,image),{force:true}); }
    catch(error) { console.error('Could not remove superseded purchase image',error); }
  }
}
function csvCell(value) {
  let cell=String(value??'');
  if(typeof value==='string' && /^[\s]*[=+\-@\t\r]/.test(cell)) cell="'"+cell;
  return '"'+cell.replaceAll('"','""')+'"';
}
const defaultPages=new Map([['/',view.home],['/inventory',view.inventory],['/orders',view.ordersPage],['/after-sales',view.afterSalesPage],['/audit',view.auditPage]]);
const orderActions=new Set(['confirm','cancel','delete','shipping','complete','type','ordered','sn','replace','fees','buyer-freight','direct-name','amount']);
defaultPages.set('/inventory/sold',view.soldProducts);
defaultPages.set('/inventory/prices',view.productPrices);
const returnActions=new Set(['add','receive','inspect','refund','compensation']);
const host=process.env.HOST??'127.0.0.1';
const port=Number(process.env.PORT??5179);

createServer(async (request,response)=>{
  response.setHeader('Cache-Control','no-store');
  response.setHeader('X-Content-Type-Options','nosniff');
  response.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const url=new URL(request.url,'http://localhost');
  const path=url.pathname;
  const salePricePath=path.match(/^\/purchases\/batch\/(\d+)\/(sale-price|unit-price)$/);
  const purchasePost=request.method==='POST'&&(path==='/purchases'||/^\/purchases\/\d+\/edit$/.test(path)||salePricePath);
  const purchaseJson=purchasePost&&request.headers.accept==='application/json';
  if(request.method==='GET' && files.has(path)) {
    const [type,body]=files.get(path);
    return send(response,200,body,type);
  }
  try {
    if(request.method==='POST') {
      const origin=request.headers.origin;
      ledger.check(!origin || (origin!=='null' && new URL(origin).host===request.headers.host),'请求来源无效');
      ledger.check(request.headers['sec-fetch-site']!=='cross-site','请求来源无效');
    }
    const editPath=path.match(/^\/inventory\/(\d+)\/edit$/);
    const officialEdit=path.match(/^\/official-direct\/(\d+)\/edit$/);
    const productDeletePath=path.match(/^\/inventory\/(\d+)\/delete$/);
    const purchaseEditPath=path.match(/^\/purchases\/(\d+)\/edit$/);
    const purchaseDeletePath=path.match(/^\/purchases\/(\d+)\/delete$/);
    const purchaseOrigin=url.searchParams.get('from')??'';
    const purchaseReturn=purchaseEditPath&&/^\/(?:inventory(?:\/\d+\/edit)?|orders)$/.test(purchaseOrigin)
      ?purchaseOrigin:'/purchases';
    const orderPath=path.match(/^\/orders\/(\d+)(?:\/([a-z]+(?:-[a-z]+)*))?$/);
    if(request.method==='GET') {
      if(path==='/auction-estimate') {
        const selected=url.searchParams.get('template');
        const item=selected&&selected!=='new'?ledger.one('SELECT * FROM auction_templates WHERE id=?',selected):null;
        ledger.check(!selected||selected==='new'||item,'拍卖模板不存在');
        return send(response,200,view.auctionEstimate(item,selected==='new'));
      }
      if(path==='/purchases') {
        const previousFilter=url.searchParams.get('issues')==='1'?'issues':url.searchParams.get('returns')==='1'?'returns':'all';
        return send(response,200,view.purchases(url.searchParams.get('filter')??previousFilter));
      }
      if(defaultPages.has(path)) return send(response,200,defaultPages.get(path)());
      if(path==='/official-direct'||officialEdit) {
        const item=officialEdit?ledger.one('SELECT * FROM official_products WHERE id=?',Number(officialEdit[1])):undefined;
        ledger.check(!officialEdit||item,'直发商品不存在');
        return send(response,200,view.officialProducts(item));
      }
      if(editPath) {
        const product=ledger.one('SELECT * FROM products WHERE id=?',Number(editPath[1]));
        if(product) return send(response,200,view.editProduct(product));
      }
      if(purchaseEditPath) {
        const id=Number(purchaseEditPath[1]);
        const purchase=ledger.purchaseRecord(id);
        if(purchase) return send(response,200,view.editPurchase(purchase,ledger.purchaseLots(id),purchaseReturn));
      }
      if(orderPath && !orderPath[2] && ledger.order(Number(orderPath[1]))) return send(response,200,view.orderPage(Number(orderPath[1])));
      if(path==='/reports'||path==='/export') {
        const range=ledger.reportRange(url.searchParams);
        const type=url.searchParams.get('type')??'all';
        ledger.check(['all','sale','test'].includes(type),'筛选条件无效');
        if(path==='/reports') return send(response,200,view.reports(range,type));
        const columns=view.columns(type);
        const rows=[['订单号','日期','事项',...columns.map(c=>c[1])],...ledger.report(range,type).map(e=>[e.number,e.day,e.label,...columns.map(([key])=>(e[key]??0)/(key==='qty'?1:100))])];
        response.setHeader('Content-Disposition','attachment; filename="resellledger-'+type+'-'+(range.start?range.start+'_'+range.end:'all')+'.csv"');
        return send(response,200,'\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'),'text/csv; charset=utf-8');
      }
      const image=path.match(/^\/(images|image-preview)\/([a-f0-9-]{36}\.(png|jpg|webp|gif))$/);
      if(image) {
        try {
          const bytes=readFileSync(join(imageDir,image[2]));
          if(image[1]==='image-preview') {
            const photo=ledger.one('SELECT purchase_id FROM purchase_photos WHERE image=?',image[2]);
            const gallery=photo?ledger.purchasePhotos(photo.purchase_id).map(entry=>entry.image):[];
            return send(response,200,view.imagePreview(image[2],gallery));
          }
          return send(response,200,bytes,imageTypes[image[3]]);
        }
        catch(error) { if(error.code!=='ENOENT') throw error; }
      }
    }
    if(request.method==='POST') {
      const purchaseForm=path==='/purchases'||purchaseEditPath;
      const form=await formData(request,purchaseForm?(maxPurchasePhotos+1)*maxImageSize+MiB:undefined);
      if(path==='/auction-estimate/import') {
        return send(response,200,JSON.stringify(await recognizeAuction(form.get('image'))),'application/json; charset=utf-8');
      }
      const auctionDelete=path.match(/^\/auction-estimate\/(\d+)\/delete$/);
      if(auctionDelete) {
        ledger.run('DELETE FROM auction_templates WHERE id=?',auctionDelete[1]);
        return redirect(response,'/auction-estimate');
      }
      if(path==='/auction-estimate') {
        const id=ledger.saveAuctionTemplate(form,form.get('save')==='copy'?null:form.get('template_id'));
        return redirect(response,'/auction-estimate?template='+id);
      }
      if(path==='/official-direct'||officialEdit) {
        ledger.transaction(()=>ledger.saveOfficialProducts(form,officialEdit?Number(officialEdit[1]):undefined));
        return redirect(response,'/official-direct');
      }
      if(salePricePath) {
        const id=Number(salePricePath[1]);
        const unitPrice=salePricePath[2]==='unit-price';
        const column=unitPrice?'price':'sale_price';
        const value=form.get('sale_price')?.trim();
        ledger.check(value!==undefined&&(!unitPrice||value!==''),'请填写价格');
        const price=value===''?null:ledger.money(value);
        const batch=ledger.transaction(()=>{
          if(unitPrice) ledger.check(!ledger.one(
            "SELECT 1 FROM lines l JOIN orders o ON o.id=l.order_id WHERE l.lot=? AND o.type<>'test' LIMIT 1",id
          ),'已关联普通销售的批次不能修改进货单价');
          const updated=ledger.one(`UPDATE lots SET ${column}=? WHERE id=? RETURNING sale_price,price,qty,allocation`,price,id);
          ledger.check(updated,'批次不存在');
          ledger.audit('批次',id,(unitPrice?'修改进货单价 ':'修改出售价格 ')+(price===null?'清空':(price/100).toFixed(2)));
          return updated;
        });
        return send(response,200,JSON.stringify({value:price===null?'':(price/100).toFixed(2),profit:ledger.projectedPurchaseProfit(batch)}),'application/json; charset=utf-8');
      }
      if(productDeletePath) {
        ledger.transaction(()=>ledger.deleteProduct(Number(productDeletePath[1])));
        return redirect(response,'/inventory');
      }
      if(purchaseDeletePath) {
        ledger.transaction(()=>ledger.deletePurchase(Number(purchaseDeletePath[1])));
        return redirect(response,'/purchases#purchase-records');
      }
      if(path==='/inventory'||editPath) {
        await saveProduct(form,editPath?Number(editPath[1]):undefined);
        return redirect(response,'/inventory');
      }
      if(purchaseForm) {
        await savePurchase(form,purchaseEditPath?Number(purchaseEditPath[1]):undefined);
        if(purchaseJson) return send(response,200,JSON.stringify({location:purchaseReturn}),'application/json; charset=utf-8');
        return redirect(response,purchaseReturn);
      }
      if(path==='/orders') {
        const id=ledger.transaction(()=>ledger.createOrder(form));
        return redirect(response,path+'/'+id);
      }
      if(orderPath && (orderActions.has(orderPath[2])||returnActions.has(orderPath[2]))) {
        const id=Number(orderPath[1]);
        const action=orderPath[2];
        const fromList=['shipping','complete'].includes(action)&&form.get('from_list')==='1';
        if(fromList&&action==='complete') form.set('day',ledger.today());
        ledger.transaction(()=> (orderActions.has(action)?ledger.changeOrder:ledger.afterSales)(id,action,form));
        if(action==='compensation') return redirect(response,'/after-sales');
        return redirect(response,fromList||action==='delete'?'/orders':'/orders/'+id);
      }
    }
    send(response,404,view.layout('页面不存在','<p><a href="/">返回工作台</a></p>'));
  } catch(error) {
    let message=error.message;
    if(message.includes('UNIQUE constraint failed')) message='商品编号或订单号已存在';
    if(error.code==='ERR_SQLITE_ERROR' && !error.message.includes('UNIQUE constraint failed')) {
      console.error(error);
      message='保存失败，请检查录入的数据';
    }
    if(purchaseJson||path==='/auction-estimate/import') return send(response,400,JSON.stringify({message}),'application/json; charset=utf-8');
    send(response,400,view.layout('操作未完成','<section><p role="alert">'+view.escape(message)+'</p><button type="button" data-back>返回上一页</button></section>'));
  }
}).listen(port,host,()=>{
  function checkDeadlines() {
    try { ledger.completeDueOrders(); }
    catch(error) { console.error('自动确认成交检查失败',error); }
  }
  checkDeadlines();
  setInterval(checkDeadlines,60_000).unref();
  console.log('ResellLedger listening on http://'+host+':'+port);
});
