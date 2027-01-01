const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const fs=require('node:fs/promises');

test.beforeEach(async ({page})=>{
  await page.goto(pathToFileURL(path.resolve(__dirname,'..','reports.html')).href);
});
async function fixture(page, selector, widths) {
  const bytes=await page.evaluate(async widths=>{
    const doc=await PDFLib.PDFDocument.create();
    for(const w of widths) doc.addPage([w,700]);
    return Array.from(await doc.save());
  },widths);
  await page.locator(selector).setInputFiles({name:selector.slice(1)+'.pdf',mimeType:'application/pdf',buffer:Buffer.from(bytes)});
  await expect(page.locator(selector+'Drop')).toHaveClass(/ready/);
}
async function exportWidths(page,selector) {
  const wait=page.waitForEvent('download');
  await page.locator(selector).click();
  const file=await wait;
  const bytes=await fs.readFile(await file.path());
  return page.evaluate(async bytes=>{
    const doc=await PDFLib.PDFDocument.load(new Uint8Array(bytes));
    return doc.getPages().map(p=>Math.round(p.getWidth()));
  },Array.from(bytes));
}
test('preview and export retain invoice order, replacing a file clears the export',async({page})=>{
  await fixture(page,'#report',[321,322]);
  await fixture(page,'#invoice',[401,402]);
  await page.locator('#preview').click();
  await expect(page.locator('#review')).toContainText('page 3');
  expect(await exportWidths(page,'#final')).toEqual([321,322,401,402]);
  await fixture(page,'#invoice',[576]);
  await expect(page.locator('#iCount')).toHaveText('1 page');
  expect(await exportWidths(page,'#download')).toEqual([321,322,576]);
  await page.locator('#invoice').setInputFiles({name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('invalid')});
  await expect(page.locator('#status')).toContainText('valid PDF');
  await page.locator('#download').click();
  await expect(page.locator('#status')).toContainText('Choose the Zoho');
});
test('build with a quoted CSV, zero conversions and optional advance',async({page})=>{
  await page.setViewportSize({width:390,height:810});
  await page.locator('#create').click();
  await page.locator('#client').fill('Sample Studio');
  await page.locator('#csv').setInputFiles({name:'ad.csv',mimeType:'text/csv',buffer:Buffer.from('Ad set,Spend,Conversations\n"Summer, B",120,0')});
  await expect(page.locator('#stats')).toContainText('INR 120.00');
  await expect(page.locator('#stats')).not.toContainText(/NaN|Infinity/);
  await page.locator('#planning summary').click();
  await page.locator('#budget').fill('35000');
  await expect(page.locator('#advance')).toContainText('41,300.00');
  await fixture(page,'#invoice',[500]);
  expect(await exportWidths(page,'#download')).toEqual([595,595,595,500]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('SK Hub opens reporting on mobile and the brand returns home',async({page})=>{
  await page.setViewportSize({width:375,height:812});
  await page.route(/^https?:/,route=>route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname,'..','index.html')).href);
  await page.locator('#tab-reports').click();
  await expect(page.locator('h1')).toHaveText('Monthly Report & Invoice');
  await page.locator('.brand').click();
  await expect(page.locator('#tab-video')).toBeVisible();
});

test('duplicate, missing and removed files block export',async({page})=>{
  await page.locator('#download').click();
  await expect(page.locator('#status')).toContainText('Choose a monthly');
  const same=await page.evaluate(async()=>{
    const pdf=await PDFLib.PDFDocument.create();
    pdf.addPage();
    return Array.from(await pdf.save());
  });
  for(const selector of ['#report','#invoice']) {
    await page.locator(selector).setInputFiles({name:'same.pdf',mimeType:'application/pdf',buffer:Buffer.from(same)});
    await expect(page.locator(selector+'Drop')).toHaveClass(/ready/);
  }
  await page.locator('#download').click();
  await expect(page.locator('#status')).toContainText('identical');
  await page.getByRole('button',{name:'Remove Zoho invoice PDF'}).click();
  await page.locator('#preview').click();
  await expect(page.locator('#status')).toContainText('Choose the Zoho');
});

test('saved PDF survives reload, can be downloaded and deleted',async({page})=>{
  await fixture(page,'#report',[501]);
  await fixture(page,'#invoice',[502]);
  expect(await exportWidths(page,'#download')).toEqual([501,502]);
  await page.locator('#archive').click();
  await expect(page.locator('#status')).toContainText('Saved in this browser');
  await page.reload();
  await page.locator('#history').click();
  expect(await exportWidths(page,'#library button:first-of-type')).toEqual([501,502]);
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Delete',exact:true}).click();
  await expect(page.locator('#library')).toContainText('No PDFs saved');
});

test('manual report validation, snapshot, invalid CSV and mode switch',async({page})=>{
  await page.locator('#create').click();
  await page.locator('#client').fill('Sample Studio');
  const row=page.locator('.campaign input');
  await row.nth(1).fill('101.50');
  await row.nth(2).fill('2');
  await page.locator('#csv').setInputFiles({name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from('Ad set,Spend,Conversations\nDemo,-1,4')});
  await expect(page.locator('#importError')).toContainText('Existing rows were kept');
  await expect(row.nth(1)).toHaveValue('101.50');
  await expect(page.locator('#stats')).toContainText('INR 50.75');
  await page.locator('#reach').fill('150');
  await page.locator('#impressions').fill('120');
  await fixture(page,'#invoice',[542]);
  await page.locator('#download').click();
  await expect(page.locator('#status')).toContainText('cannot exceed');
  await page.locator('#impressions').fill('300');
  await page.getByText('Ads Manager snapshot',{exact:true}).click();
  const png=await page.locator('#stats').screenshot();
  await page.locator('#snapshot').setInputFiles({name:'snapshot.png',mimeType:'image/png',buffer:png});
  await expect(page.locator('#snapshotDrop')).toHaveClass(/ready/);
  const widths=await exportWidths(page,'#download');
  expect(widths.at(-1)).toBe(542);
  expect(widths.slice(0,-1)).toEqual([595,595,595]);
  await page.locator('#existing').click();
  await fixture(page,'#report',[301]);
  expect(await exportWidths(page,'#download')).toEqual([301,542]);
});

test('Zoho auto-fetch, change month, manual choice, no match and manual fallback',async({page})=>{
  const root=path.resolve(__dirname,'..');
  await page.route('https://storykartadvertise-hub.github.io/skhub/**',route=>{
    const name=route.request().url().split('/skhub/')[1];
    if(!['reports.html','reports.css','reports.js','zoho-ui.js','report-master.js','storykart-report.js','report-pdf.js','vendor/pdf-lib.js'].includes(name)) return route.abort();
    return route.fulfill({path:path.join(root,name)});
  });
  const invoice=await page.evaluate(async()=>{
    const pdf=await PDFLib.PDFDocument.create();
    pdf.addPage([420,700]);pdf.addPage([421,700]);
    return Array.from(await pdf.save());
  });
  const calls=[];
  await page.route('http://127.0.0.1:47831/api/zoho',async route=>{
    const headers={'Access-Control-Allow-Origin':'https://storykartadvertise-hub.github.io',
      'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST',
      'Access-Control-Allow-Private-Network':'true'};
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const req=route.request().postDataJSON(); calls.push(req);
    const json=data=>route.fulfill({json:data,headers});
    if(req.action==='pair') return json({key:'test-only'});
    if(req.action==='clients') return json([{id:'10',name:'Sample Studio'},{id:'22',name:'Second Studio'}]);
    if(req.action==='invoices') {
      if(req.customer==='22') return json([]);
      const row={id:'70',number:'EX-70',date:req.month+'-01',status:'paid',currency:'INR',total:600};
      return json(req.month==='2026-12'?[row]:[row,{...row,id:'71',number:'EX-71'}]);
    }
    if(req.action==='pdf') return route.fulfill({body:Buffer.from(invoice),contentType:'application/pdf',headers});
    return json({ok:true});
  });
  await page.goto('https://storykartadvertise-hub.github.io/skhub/reports.html');
  await page.locator('#zohoConnect').click();
  await page.locator('#pairCode').fill('1234567890ABCDEF');
  await page.locator('#pair').click();
  await expect(page.locator('#customer')).toBeVisible();
  await page.locator('#month').fill('2026-12');
  await fixture(page,'#report',[300,301]);
  await page.locator('#customer').selectOption('10');
  await expect(page.locator('#matchStatus')).toContainText('Attached · EX-70');
  expect(await exportWidths(page,'#download')).toEqual([300,301,420,421]);
  await page.locator('#invoicePeriod').selectOption('next');
  await expect(page.locator('#invoiceChoice')).toBeVisible();
  await expect(page.locator('#iCount')).toHaveText('Waiting');
  expect(calls.at(-1).month).toBe('2027-01');
  await page.locator('#invoiceChoice').selectOption('71');
  await expect(page.locator('#matchStatus')).toContainText('Attached · EX-71');
  await page.locator('#customer').selectOption('22');
  await expect(page.locator('#matchStatus')).toContainText('No final invoice');
  await expect(page.locator('#iCount')).toHaveText('Waiting');
  await page.locator('#useUpload').click();
  await fixture(page,'#invoice',[454]);
  expect(await exportWidths(page,'#download')).toEqual([300,301,454]);
  await page.locator('#zohoConnect').click();
  await expect(page.locator('#customer')).toBeHidden();
  await expect(page.locator('#iCount')).toHaveText('Waiting');
});

test('local connector signs in and auto-selects the only final invoice',async({page})=>{
  const {server}=require('../connector/server');
  const bytes=await page.evaluate(async()=>{
    const doc=await PDFLib.PDFDocument.create();
    doc.addPage([532,690]);
    return Array.from(await doc.save());
  });
  const json=data=>Response.json({code:0,...data});
  const invoice={invoice_id:'600',customer_id:'800',date:'2026-11-25',status:'sent',total:100,invoice_number:'SK-TEST'};
  const app=server(async(url,options)=>{
    if(url.includes('/oauth/'))return json({access_token:'test'});
    if(url.includes('/contacts?'))return json({contacts:[{contact_id:'800',contact_name:'Studio'}]});
    if(url.includes('/invoices?'))return json({invoices:[invoice]});
    if(options.headers.Accept==='application/pdf')return new Response(Buffer.from(bytes),{headers:{'Content-Type':'application/pdf'}});
    return json({invoice});
  });
  await new Promise((resolve,reject)=>app.once('error',reject).listen(47831,'127.0.0.1',resolve));
  try {
    const base='http://127.0.0.1:47831';
    await page.goto(base+'/');
    await expect(page.getByRole('button',{name:'Continue to Zoho'})).toBeVisible();
    // Submit the real local form. Replace only the external login redirect
    // with a synthetic callback to keep credentials and traffic on loopback.
    await page.route(base+'/connect',async route=>{
      const request=route.request();
      expect(request.headers().origin).toBe(base);
      const start=await route.fetch({maxRedirects:0});
      const auth=new URL(start.headers().location);
      expect(auth.hostname).toBe('accounts.zoho.in');
      expect(auth.searchParams.has('client_secret')).toBe(false);
      const callback=new URL(auth.searchParams.get('redirect_uri'));
      callback.searchParams.set('state',auth.searchParams.get('state'));
      callback.searchParams.set('code','fixture');
      await route.fulfill({response:start,headers:{...start.headers(),location:callback.href}});
    });
    await page.locator('[name=org]').fill('100');
    await page.locator('[name=client_id]').fill('test-id');
    await page.locator('[name=client_secret]').fill('test-only');
    await page.getByRole('button',{name:'Continue to Zoho'}).click();
    await page.getByRole('button',{name:'Get a code for the live SK Hub tab'}).click();
    await expect(page.locator('.paircode')).toHaveText(/^[A-F0-9]{16}$/);
    await page.getByRole('link',{name:'Back to connector'}).click();
    await page.getByRole('link',{name:'Open connected SK Hub'}).click();
    await expect(page.locator('#customer')).toBeVisible();
    await page.locator('#month').fill('2026-11');
    await page.locator('#customer').selectOption('800');
    await expect(page.locator('#matchStatus')).toContainText('Attached · SK-TEST');
    await fixture(page,'#report',[310]);
    expect(await exportWidths(page,'#download')).toEqual([310,532]);
  } finally {app.close();app.closeAllConnections();}
});
