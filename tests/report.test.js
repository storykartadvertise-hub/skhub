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

test('direct, named and GoTo links use real page tree refs, even after invoice offsets',async()=>{
  const name=PDFLib.PDFName.of;
  async function linked() {
    const doc=await PDFLib.PDFDocument.create();
    const a=doc.addPage(),b=doc.addPage();
    const key=PDFLib.PDFString.of('same-name');
    const ctx=doc.context;
    const add=(page,target)=>page.node.addAnnot(ctx.register(ctx.obj({
      Type:'Annot',Subtype:'Link',P:page.ref,Rect:[0,0,20,20],...target
    })));
    doc.catalog.set(name('Names'),ctx.obj({Dests:{Names:[key,[b.ref,'Fit']]}}));
    add(a,{Dest:key});
    add(b,{A:{S:'GoTo',D:[a.ref,'XYZ',null,112,2]}});
    add(b,{Dest:[b.ref,'FitR',5,20,50,200]});
    add(a,{A:{S:'URI',URI:PDFLib.PDFString.of('https://example.org/')}});
    return engine.readPDF(await doc.save());
  }
  const report=await linked(), invoice=await linked();
  for(let run=0;run<2;run++) {
    const result=await engine.readPDF(await engine.combine(report,invoice,'Links'));
    for(const i of [0,2]) {
      const a=result.getPage(i),b=result.getPage(i+1);
      const first=a.node.Annots().lookup(0);
      assert.equal(first.get(name('P')),a.ref);
      assert.equal(first.lookup(name('Dest')).get(0),b.ref);
      const action=b.node.Annots().lookup(0).lookup(name('A'));
      assert.equal(action.lookup(name('D')).get(0),a.ref);
      assert.equal(action.lookup(name('D')).lookup(3).asNumber(),112);
      const zoom=b.node.Annots().lookup(1).lookup(name('Dest'));
      assert.equal(zoom.get(0),b.ref);
      assert.equal(zoom.get(1),name('FitR'));
      assert.equal(zoom.lookup(5).asNumber(),200);
      assert.equal(a.node.Annots().lookup(1).lookup(name('A')).lookup(name('URI')).decodeText(),'https://example.org/');
    }
  }
});

test('prepaid media tax, credit, agency fee and previous dues are reconciled once',()=>{
  assert.equal(engine.billing(150.25,{base:100,rate:18,previous:3,fee:10}).due,72.3);
  assert.equal(engine.billing(0,{base:100,rate:18,previous:0,fee:0}).due,-118);
  assert.equal(engine.billing(0,{base:0,rate:0,previous:0,fee:0}).due,0);
});
vm.runInContext(source('report-master.js'),scope);
vm.runInContext(source('storykart-report.js'),scope);
const data={
  month:'February 2028',period:'2028-02',next:'March 2028',client:'Sample Studio',
  plan:'Sales: Review calls.',work:'New video',budget:100,tax:18,
  rows:[{name:'North',results:0,spend:0},{name:'South',results:0,spend:0}],
  billing:{base:0,rate:0,previous:0,fee:0}
};

test('default template creates three branded pages with invoice following and round-trip links',async()=>{
  const report=await engine.build(data);
  assert.equal(report.getPageCount(),3);
  const invoice=await PDFLib.PDFDocument.create();
  invoice.addPage().setWidth(300);
  const final=await engine.readPDF(await engine.combine(report,invoice,'Test'));
  assert.equal(final.getPageCount(),4);
  const key=PDFLib.PDFName.of;
  for(const [a,b] of [[1,2],[2,1]]) {
    const link=final.getPage(a).node.Annots().lookup(0);
    assert.equal(link.lookup(key('Dest')).get(0),final.getPage(b).ref);
  }
  assert.equal(final.getPage(3).getWidth(),300);
  const root=final.catalog.lookup(key('Outlines'));
  assert.equal(root.lookup(key('Count')).asNumber(),4);
  assert.equal(root.lookup(key('Last')).lookup(key('Dest')).get(0),final.getPage(3).ref);
});

test('overflow retains extra rows and long notes ahead of the invoice',async()=>{
  const report=await engine.build({...data,rows:Array(22).fill(data.rows[0]),work:'One example. '.repeat(200)});
  assert.ok(report.getPageCount()>=6);
});
