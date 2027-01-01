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
  expect(await exportWidths(page,'#download')).toEqual([595,595,500]);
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
  expect(widths.slice(0,-1)).toEqual([595]);
  await page.locator('#existing').click();
  await fixture(page,'#report',[301]);
  expect(await exportWidths(page,'#download')).toEqual([301,542]);
});
