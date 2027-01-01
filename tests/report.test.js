const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = file => fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const scope = {TextDecoder,TextEncoder,setTimeout,clearTimeout,console};
scope.window = scope;
vm.createContext(scope);
vm.runInContext(source('vendor/pdf-lib.js'),scope);
vm.runInContext(source('report-pdf.js')+'\nwindow.engine=Reports;',scope);
const {engine,PDFLib} = scope;

test('report pages precede the invoice, including rotated pages',async()=>{
  const make = async widths=>{
    const pdf=await PDFLib.PDFDocument.create();
    for(const width of widths) {
      const page=pdf.addPage();
      page.setWidth(width);
      if(width===450) page.setRotation(PDFLib.degrees(90));
    }
    return engine.readPDF(await pdf.save());
  };
  const report=await make([300,320]);
  for (const widths of [[420],[420,450]]) {
    const invoice=await make(widths);
    const merged=await engine.readPDF(await engine.combine(report,invoice,'Test'));
    assert.deepEqual(Array.from(merged.getPages(),p=>p.getWidth()),[300,320,...widths]);
    if(widths.length===2) assert.equal(merged.getPage(3).getRotation().angle,90);
    assert.equal(report.getPageCount(),2);
  }
});

test('cost is based on total spend and total results, zero results are undefined',()=>{
  const t=engine.total([{spend:80.12,results:1},{spend:19.88,results:3}]);
  assert.equal(t.cost,'INR 25.00');
  assert.equal(engine.total([{spend:40,results:0}]).cost,'—');
});

test('next month advance rounds tax to paise',()=>{
  assert.equal(engine.proposal(35000,18).advance,41300);
  assert.equal(engine.proposal(12.34,18).tax,2.22);
});

test('non-PDF input is refused',async()=>{
  await assert.rejects(engine.readPDF(new TextEncoder().encode('example')),/valid PDF/);
});
