// PDF composition is independent of the editor. Imported pages are never redrawn.
const Reports = (() => {
  const { PDFDocument, PDFName, StandardFonts, rgb } = PDFLib;
  const money = n => 'INR ' + n.toLocaleString('en-IN', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const total = rows => {
    const spend = rows.reduce((sum, row) => sum + Math.round(row.spend * 100), 0) / 100;
    const results = rows.reduce((sum, row) => sum + row.results, 0);
    return { spend, results, cost: results ? money(spend / results) : '—' };
  };
  function proposal(budget, rate) {
    const base = Math.round(budget * 100);
    const tax = Math.round(base * Math.round(rate * 100) / 10000);
    return { tax: tax / 100, advance: (base + tax) / 100 };
  }
  async function readPDF(bytes) {
    if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-')) {
      throw Error('Choose a valid PDF file.');
    }
    let doc;
    try {
      doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
      if (!doc.getPages().length) throw Error();
    } catch {
      throw Error('Cannot read this PDF. Export an unlocked, undamaged copy and try again.');
    }
    const form = doc.catalog.lookup(PDFName.of('AcroForm'));
    if (form?.get?.(PDFName.of('SigFlags')) || form?.get?.(PDFName.of('XFA'))) {
      throw Error('Use an unsigned, static PDF. A merge cannot preserve digital signatures or XFA forms.');
    }
    return doc;
  }
  async function combine(report, invoice, title) {
    const out = await PDFDocument.create();
    out.setTitle(title);
    out.setAuthor('StoryKart Advertise');
    for (const source of [report, invoice]) {
      const pages = await out.copyPages(source, source.getPageIndices());
      pages.forEach(page => out.addPage(page));
    }
    return out.save({updateFieldAppearances:false});
  }

  async function build(data) {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const ink = rgb(.094,.094,.094), red = rgb(.702,.125,.141);
    const grey = rgb(.34,.36,.40), mist = rgb(.88,.89,.91);
    const W = 595.28, H = 841.89, left = 48, width = W - left * 2;
    let page, y;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const measure = (s, size) => {
      ctx.font = size + 'px Arial, sans-serif';
      return ctx.measureText(s).width;
    };
    // Use the browser shaping engine for text outside the built-in fonts.
    async function text(s, x, top, size, heavy = false, color = ink, max = width) {
      const font = heavy ? bold : regular;
      try {
        const w = font.widthOfTextAtSize(s, size);
        page.drawText(s, {x, y:H-top, size: size * Math.min(1,max/(w||1)), font, color});
      } catch {
        const scale = 4;
        canvas.width = Math.ceil(max * scale);
        canvas.height = Math.ceil(size * 2 * scale);
        ctx.scale(scale, scale);
        ctx.font = (heavy ? '700 ' : '400 ') + size + 'px Arial, sans-serif';
        ctx.fillStyle = color === red ? '#b32024' : '#181818';
        ctx.fillText(s, 0, size * 1.35, max);
        const image = await pdf.embedPng(canvas.toDataURL());
        page.drawImage(image, {x, y:H-top-size*.65, width:max, height:size*2});
      }
    }
    function line(top) {
      page.drawLine({start:{x:left, y:H-top}, end:{x:W-left, y:H-top}, thickness:.7,color:mist});
    }
    async function start(title) {
      page = pdf.addPage([W,H]);
      page.drawRectangle({x:left,y:H-57,width:6,height:15,color:red});
      await text('StoryKart Advertise',left+14,55,12,true);
      await text(data.month, W-147,55,10,true,grey,99);
      line(74);
      await text(data.client,left,111,15,true,red);
      await text(title,left,157,31,true);
      line(777);
      await text('MONTHLY MARKETING REPORT',left,799,8,true,grey);
      await text(String(pdf.getPageCount()).padStart(2,'0'),W-65,799,10,true,red);
      y=200;
    }
    async function space(height, title) {
      if (y+height > 763) await start(title);
    }
    async function notes(title, value) {
      if (!value) return;
      await space(65,title);
      await text(title,left,y,15,true);
      y+=27;
      const segments = new Intl.Segmenter(undefined, {granularity:'grapheme'});
      for (const para of value.split(/\r?\n/)) {
        let row='';
        async function flush() {
          await space(20,title);
          if (row) await text(row.trimEnd(),left,y,11.5,false,ink);
          row=''; y+=19;
        }
        for (const word of para.split(/(\s+)/)) {
          if (measure(row+word,11.5)>width && row) await flush();
          if (measure(word,11.5)>width) {
            for (const {segment} of segments.segment(word)) {
              if (measure(row+segment,11.5)>width) await flush();
              row+=segment;
            }
          } else if (row || word.trim()) row+=word;
        }
        await flush();
      }
      y+=20;
    }
    await start('Performance overview');
    const totals = total(data.rows);
    const metrics = [
      ['Messaging conversations', totals.results.toLocaleString('en-IN')],
      ['Ad spend', money(totals.spend)],
      ['Cost per conversation', totals.cost]
    ];
    if (data.reach!==null) metrics.push(['Accounts reached', data.reach.toLocaleString('en-IN')]);
    if (data.impressions!==null) metrics.push(['Impressions', data.impressions.toLocaleString('en-IN')]);
    if (data.reach && data.impressions!==null) metrics.push(['Frequency',(data.impressions/data.reach).toFixed(2)]);
    for (const [i,[label,n]] of metrics.entries()) {
      const x=left+i%3*170, t=y+Math.floor(i/3)*68;
      await text(label,x,t,10,false,grey);
      await text(n,x,t+26,18,true,i===0?red:ink,156);
    }
    y+=Math.ceil(metrics.length/3)*68+10;
    line(y-10);
    await text('Meta Ads',left,y+24,15,true);
    y+=55;
    const xs = [48,241,362,441];
    async function tableRow(values, header=false) {
      for (const [i,s] of values.entries()) {
        await text(s,xs[i],y,header?9:10.5,header,header?grey:ink,(xs[i+1]||560)-xs[i]-12);
      }
      y+=28;
    }
    const headers=['Ad set','Spend','Results','Cost per result'];
    await tableRow(headers,true);
    const peak=Math.max(...data.rows.map(row=>row.results));
    for (const row of data.rows) {
      if (y+24>763) {await start('Meta Ads'); await tableRow(headers,true);}
      if (row.results) page.drawRectangle({x:left,y:H-y-9,width:172*row.results/peak,height:2.5,color:red});
      await tableRow([row.name,money(row.spend),String(row.results),total([row]).cost]);
      y+=8;
    }
    await space(30,'Meta Ads');
    await text('Bars compare messaging conversations. These counts do not measure sales.',left,y,9,false,grey);
    y+=43;
    await notes('Key findings',data.findings);
    if (data.image) {
      const img = data.image.type==='image/png' ? await pdf.embedPng(data.image.bytes) : await pdf.embedJpg(data.image.bytes);
      const fit=img.scaleToFit(width,525);
      await space(fit.height+38,'Campaign evidence');
      await text('Meta Ads Manager snapshot',left,y,15,true);
      page.drawImage(img,{x:left,y:H-y-fit.height-20,...fit});
      y+=fit.height+60;
    }
    if (data.work || data.plan || data.budget!==null) {
      await start('Delivery & next steps');
      await notes('Work delivered',data.work);
      await notes('Action plan',data.plan);
      if (data.budget!==null) {
        const {tax,advance}=proposal(data.budget,data.tax);
        await space(175,'Advertising plan');
        line(y-12);
        await text(data.next+'   /   Proposed advertising budget',left,y+18,15,true);
        await text('Meta ad spend before tax',left,y+53,11);
        await text(money(data.budget),330,y+53,11,true);
        await text('Tax ('+data.tax+'%)',left,y+78,11);
        await text(money(tax),330,y+78,11,true);
        await text('Proposed advance',left,y+117,15,true,red);
        await text(money(advance),330,y+117,15,true,red,210);
        await text('For next month’s campaign. Separate from this month’s invoice.',left,y+145,10,false,grey);
      }
    }
    return pdf;
  }
  return {readPDF,combine,build,total,proposal,money};
})();
