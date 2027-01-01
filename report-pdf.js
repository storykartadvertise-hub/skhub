// PDF composition is independent of the editor. Imported pages are never redrawn.
const Reports = (() => {
  const { PDFDocument, PDFName, PDFObjectCopier, PDFPage, PDFArray, PDFDict, PDFHexString, PDFNumber, rgb } = PDFLib;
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
  const key = PDFName.of;
  const get = (dict,name) => dict instanceof PDFDict ? dict.lookup(key(name)) : undefined;

  // Named destinations belong to a document, not to individual pages. Resolve
  // names before joining so identical names in different files cannot collide.
  function destinations(source) {
    const named = new Map(), visited = new Set();
    const legacy = get(source.catalog,'Dests');
    if (legacy instanceof PDFDict) for (const [k,v] of legacy.entries()) {
      named.set(k.decodeText(),source.context.lookup(v));
    }
    const pending=[get(get(source.catalog,'Names'),'Dests')];
    while (pending.length) {
      const node=pending.pop();
      if (!(node instanceof PDFDict) || visited.has(node)) continue;
      visited.add(node);
      const list=get(node,'Names'), kids=get(node,'Kids');
      if (list instanceof PDFArray) for(let i=0;i+1<list.size();i+=2) {
        named.set(list.lookup(i)?.decodeText?.(),list.lookup(i+1));
      }
      if (kids instanceof PDFArray) for(let i=0;i<kids.size();i++) pending.push(kids.lookup(i));
    }
    return dest=>{
      if (!dest) return;
      if (dest.decodeText) dest=named.get(dest.decodeText());
      if (dest instanceof PDFDict) dest=get(dest,'D');
      if (dest instanceof PDFArray && dest.size()>=2) return dest;
    };
  }

  function bookmarks(doc, entries) {
    if (!entries.length) return;
    const ctx=doc.context, root=ctx.obj({Type:'Outlines'}), ref=ctx.register(root);
    let last, lastRef;
    for (const {title,dest} of entries) {
      const item=ctx.obj({Title:PDFHexString.fromText(title),Parent:ref,Dest:dest});
      const next=ctx.register(item);
      if (last) {
        last.set(key('Next'),next);
        item.set(key('Prev'),lastRef);
      } else root.set(key('First'),next);
      last=item; lastRef=next;
    }
    root.set(key('Last'),lastRef);
    root.set(key('Count'),PDFNumber.of(entries.length));
    doc.catalog.set(key('Outlines'),ref);
  }

  async function combine(report, invoice, title) {
    const out=await PDFDocument.create();
    out.setTitle(title);
    out.setAuthor('StoryKart Advertise');
    const outline=[];
    for (const source of [report,invoice]) {
      await source.flush();
      // Copy references, not just page dictionaries. Each page is registered
      // once, including pages first reached through a link or a /P backlink.
      const copier=PDFObjectCopier.for(source.context,out.context);
      const pages=source.getPages();
      const refs=pages.map(page=>copier.copy(page.ref));
      const resolve=destinations(source);
      function target(item) {
        const action=get(item,'A');
        return resolve(get(item,'Dest') || (get(action,'S')===key('GoTo') && get(action,'D')));
      }
      for (const [i,page] of pages.entries()) {
        const ref=refs[i], node=out.context.lookup(ref);
        out.addPage(PDFPage.of(node,ref,out));
        const original=page.node.Annots(), copied=node.Annots();
        for(let n=0;n<(original?.size()||0);n++) {
          const dest=target(original.lookup(n));
          if(!dest) continue;
          const link=copied.lookup(n);
          if(get(link,'Dest')) link.set(key('Dest'),copier.copy(dest));
          else get(link,'A').set(key('D'),copier.copy(dest));
        }
      }
      const before=outline.length, seen=new Set();
      const pending=[get(get(source.catalog,'Outlines'),'First')];
      while(pending.length) {
        const item=pending.pop();
        if(!(item instanceof PDFDict) || seen.has(item)) continue;
        seen.add(item);
        const dest=target(item), label=get(item,'Title')?.decodeText?.();
        if(dest && label) outline.push({title:label,dest:copier.copy(dest)});
        pending.push(get(item,'Next'),get(item,'First'));
      }
      if (before===outline.length) outline.push({
        title:source===report?'Monthly report':'Zoho invoice',dest:out.context.obj([refs[0],'Fit'])
      });
    }
    bookmarks(out,outline);
    return out.save({updateFieldAppearances:false});
  }

  function billing(spend,{base,rate,previous,fee}) {
    const paid=Math.round(base*100), used=Math.round(spend*100);
    const charge=n=>Math.round(n*Math.round(rate*100)/10000);
    const extra=used-paid, tax=charge(used)-charge(paid);
    const ads=extra+tax, subtotal=ads+Math.round(previous*100);
    return {advance:(paid+charge(paid))/100,baseTax:charge(paid)/100,
      extra:extra/100,tax:tax/100,ads:ads/100,subtotal:subtotal/100,
      due:(subtotal+Math.round(fee*100))/100};
  }
  async function build(data) {
    return StoryKartReport(data,{total,proposal,billing,bookmarks});
  }
  return {readPDF,combine,build,total,proposal,money,billing};
})();
