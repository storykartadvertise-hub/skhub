const test=require('node:test');
const assert=require('node:assert/strict');
const {server}=require('../connector/server');
const {authorize,parseJSON,zoho}=require('../connector/zoho');
const config={region:'in',org:'123',client_id:'example-id',client_secret:'test-only'};
const inv={customer_id:'10',invoice_id:'90',invoice_number:'Example',date:'2024-02-29',status:'paid'};
const reply=value=>Response.json({code:0,...value});

test('authorization is limited to invoice and contact reads, with exact IDs',()=>{
  const url=new URL(authorize(config,'http://127.0.0.1:47831/oauth/callback','example'));
  assert.equal(url.host,'accounts.zoho.in');
  assert.equal(url.searchParams.get('scope'),'ZohoInvoice.contacts.READ,ZohoInvoice.invoices.READ');
  assert(!url.searchParams.has('client_secret'));
  assert.equal(parseJSON('{"customer_id":9876543210000000123}').customer_id,'9876543210000000123');
  assert.throws(()=>authorize({...config,region:'other'},'',''));
});

test('pagination, duplicate IDs, date range, draft and customer exclusions',async()=>{
  const api=zoho(config,async(url,opts)=>{
    if(url.includes('/oauth/')) return reply({access_token:'test'});
    const u=new URL(url);
    assert.equal(u.origin,'https://www.zohoapis.in');
    assert.equal(u.searchParams.get('customer_id'),'10');
    assert.equal(u.searchParams.get('date_end'),'2024-02-29');
    assert.equal(opts.headers['X-com-zoho-invoice-organizationid'],'123');
    if(u.searchParams.get('page')==='1') return reply({invoices:[inv,
      {...inv,invoice_id:'1',status:'draft'},{...inv,invoice_id:'2',status:'void'},
      {...inv,invoice_id:'3',customer_id:'101'},{...inv,invoice_id:'4',date:'2024-03-01'}],
      page_context:{has_more_page:true}});
    return reply({invoices:[inv,{...inv,invoice_id:'91',status:'overdue'}],page_context:{has_more_page:false}});
  });
  await api.login('example','example');
  assert.deepEqual((await api.invoices('10','2024-02')).map(x=>x.id),['90','91']);
  await assert.rejects(api.invoices('10','2024-13'));
});

test('PDF metadata recheck rejects changed customer, period and status, retries expired access once',async()=>{
  let tokens=0,downloads=0;
  const api=zoho(config,async(url,opts)=>{
    if(url.includes('/oauth/')) {
      tokens++;
      assert.equal(opts.body.get('grant_type'),tokens===1?'authorization_code':'refresh_token');
      return reply({access_token:'fake'+tokens,refresh_token:'test'});
    }
    if(tokens===1) return new Response('',{status:401});
    if(opts.headers.Accept==='application/pdf') {
      downloads++; return new Response('%PDF-test',{headers:{'Content-Type':'application/pdf'}});
    }
    return reply({invoice:url.includes('/91?')?{...inv,invoice_id:'91',status:'void'}:inv});
  });
  await api.login('test','test');
  await assert.rejects(api.pdf('11','2024-02','90'));
  await assert.rejects(api.pdf('10','2024-01','90'));
  await assert.rejects(api.pdf('10','2024-02','91'));
  assert.equal(downloads,0);
  assert.equal((await api.pdf('10','2024-02','90')).toString(),'%PDF-test');
  assert.equal(tokens,2);
});

test('local OAuth, state, session binding, CORS, single-use pairing and disconnect',async t=>{
  const app=server(async(url)=>url.includes('/oauth/')?reply({access_token:'test'}):
    reply({contacts:[{contact_name:'Test',contact_id:'10',contact_type:'customer',email:'irrelevant'}]}));
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.address().port,live='https://storykartadvertise-hub.github.io';
  const call=(path,headers={},body)=>fetch(base+path,{method:body?'POST':'GET',body,headers,redirect:'manual'});
  const post=(origin,data,extra)=>call('/api/zoho',{origin,'content-type':'application/json',...extra},JSON.stringify(data));
  const start=await call('/connect',{origin:base},new URLSearchParams(config));
  const auth=new URL(start.headers.get('location'));
  const cookieOf=r=>r.headers.get('set-cookie').split(';')[0];
  const path='/oauth/callback?state='+auth.searchParams.get('state')+'&code=test';
  assert.match(await (await call(path)).text(),/Authorization expired/);
  const res=await call(path,{cookie:cookieOf(start)});
  assert.equal(res.status,303);
  assert.match(await (await call(path,{cookie:cookieOf(start)})).text(),/Authorization expired/);
  const cookie=cookieOf(res);
  assert.equal((await post(base,{action:'clients'})).status,401);
  assert.equal((await post('https://example.org',{action:'clients'},{cookie})).status,403);
  assert.equal((await post(live,{action:'clients'},{cookie})).status,401);
  const ready=await call('/pair',{origin:base,cookie},'pair');
  const code=(await ready.text()).match(/class="paircode">([A-F0-9]{16})/)[1];
  const {key}=await (await post(live,{action:'pair',code})).json();
  assert(key);
  assert.equal((await post(live,{action:'pair',code})).status,401);
  const headers={authorization:'Bearer '+key};
  const list=await post(live,{action:'clients'},headers);
  assert.deepEqual(await list.json(),[{id:'10',name:'Test',company:''}]);
  assert.equal(list.headers.get('cache-control'),'no-store');
  assert.equal((await post(live,{action:'disconnect'},headers)).status,200);
  assert.equal((await post(base,{action:'clients'},{cookie})).status,401);
});
