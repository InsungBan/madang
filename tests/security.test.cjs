// Local regression tests only; the website does not depend on Node.js.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

class Element {
  constructor(tag = '') {
    this.tag = tag;
    this.children = [];
    this.listeners = {};
    this.value = '';
    this.textContent = '';
    this.dataset = {};
    this.classList = { toggle() {} };
  }
  addEventListener(event, callback) { this.listeners[event] = callback; }
  setAttribute() {}
  focus() {}
  reset() {}
  reportValidity() { return true; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  querySelectorAll(selector) {
    return descendants(this).filter(item => selector === 'button'
      ? item.tag === 'button' : item.className === selector.slice(1));
  }
  set innerHTML(_) { throw new Error('Unsafe HTML output'); }
}
function descendants(element) {
  return element.children.flatMap(child => [child, ...descendants(child)]);
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const session = id => ({ user: { id, email: `${id}@example.com` }, access_token: `token-${id}` });
const order = title => ({ book_title: title, quantity: 2, unit_price: 15000, created_at: '2026-12-15T00:00:00Z' });

function setup(key = 'sb_publishable_test') {
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id);
  };
  const state = { timers: [], requests: [], rpcs: [], patterns: [], clients: [], verifiedTokens: [], confirm: true };
  const auth = {
    onAuthStateChange(callback) { state.authChanged = callback; callback('INITIAL_SESSION', null); return { data: {} }; },
    getUser(token) {
      state.verifiedTokens.push(token);
      return Promise.resolve({ data: { user: state.verifiedUser || { id: token?.slice(6) } }, error: state.verifyError || null });
    },
    signOut() { return new Promise(resolve => { state.logoutResolve = resolve; }); },
    signInWithPassword() { return new Promise(resolve => { state.loginResolve = resolve; }); },
  };
  const client = {
    auth,
    from(table) {
      const query = {
        select() { return this; },
        eq(column, value) { assert.equal(column, 'user_id'); this.user = value; return this; },
        order(column, options) { (this.sort ||= []).push([column, options]); return this; },
        ilike(column, pattern) { assert.equal(column, 'title'); state.patterns.push(pattern); return this; },
        range() {
          if (table === 'books') {
            state.bookCalls = (state.bookCalls || 0) + 1;
            const books = state.books ?? [{ id: 1, title: '<img src=x onerror=alert(1)>', author: '<script>bad()</script>', price: 15000 }];
            return Promise.resolve({ data: books, error: state.bookError || null, count: books.length });
          }
          assert.equal(table, 'orders');
          return new Promise(resolve => state.requests.push({ user: query.user, sort: query.sort, resolve }));
        },
      };
      return query;
    },
  };
  const sdk = { createClient(url, keyValue, options) {
    state.clients.push({ url, key: keyValue, options });
    if (!options?.accessToken) return client;
    return { rpc(name, args) {
      return new Promise(resolve => state.rpcs.push({ name, args, token: options.accessToken, resolve }));
    } };
  } };
  vm.runInNewContext(source, {
    document: { querySelector: get, createElement: tag => new Element(tag), createDocumentFragment: () => new Element() },
    window: {
      BOOKSTORE_CONFIG: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: key },
      supabase: sdk,
      confirm(text) { state.confirmText = text; return state.confirm; },
    },
    Intl, Error, URL, setTimeout: callback => state.timers.push(callback),
  });
  state.get = get;
  state.switchTo = id => state.authChanged(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? session(id) : null);
  state.flush = async () => { while (state.timers.length) state.timers.shift()(); await tick(); };
  return state;
}

(async () => {
  const s = setup();
  await tick();
  const get = s.get;
  const elements = descendants(get('#book-list'));
  assert.ok(elements.some(e => e.textContent === '<img src=x onerror=alert(1)>'));
  const button = elements.find(e => e.className === 'purchase-button');
  const quantity = elements.find(e => e.type === 'number');
  button.listeners.click();
  assert.equal(s.rpcs.length, 0);

  s.switchTo('A'); await s.flush();
  s.switchTo('B'); await s.flush();
  assert.equal(s.requests[0].user, 'A');
  assert.equal(s.requests[1].user, 'B');
  assert.equal(s.requests[1].sort[0][0], 'created_at');
  assert.equal(s.requests[1].sort[0][1].ascending, false);
  s.requests[1].resolve({ data: [order('B order')], count: 1, error: null }); await tick();
  s.requests[0].resolve({ data: [order('A private order')], count: 1, error: null }); await tick();
  assert.ok(descendants(get('#orders-list')).some(e => e.textContent === 'B order'));
  assert.ok(!descendants(get('#orders-list')).some(e => e.textContent === 'A private order'));

  for (const value of [NaN, 0, 11, 1.5]) { quantity.valueAsNumber = value; button.listeners.click(); }
  await tick(); assert.equal(s.rpcs.length, 0);
  quantity.valueAsNumber = 2;
  s.confirm = false; button.listeners.click(); await tick(); assert.equal(s.rpcs.length, 0);
  s.confirm = true; button.listeners.click(); button.listeners.click(); await tick();
  assert.equal(s.rpcs.length, 1);
  assert.equal(button.disabled, true);
  assert.equal(s.rpcs[0].name, 'purchase_book');
  assert.equal(JSON.stringify(s.rpcs[0].args), JSON.stringify({ p_book_id: 1, p_quantity: 2 }));
  assert.equal(s.verifiedTokens[0], 'token-B');
  assert.equal(await s.rpcs[0].token(), 'token-B');
  assert.ok(s.confirmText.includes('30,000'));
  s.rpcs[0].resolve({ error: { message: 'sensitive database error' } }); await tick();
  assert.equal(get('#purchase-celebration').hidden, true);
  assert.ok(!get('#purchase-status').textContent.includes('sensitive database error'));
  assert.equal(button.disabled, false);

  button.listeners.click(); await tick();
  s.rpcs[1].resolve({ error: null }); await tick();
  assert.equal(get('#purchase-celebration').hidden, false);
  assert.equal(get('#celebration-title').textContent, '<img src=x onerror=alert(1)>');
  get('#close-celebration').listeners.click();
  assert.equal(get('#purchase-celebration').hidden, true);
  assert.ok(get('#purchase-status').textContent.includes('\uBAA8\uC758 \uAD6C\uB9E4\uAC00 \uC644\uB8CC\uB418\uC5C8\uC2B5\uB2C8\uB2E4'));
  assert.equal(s.requests.length, 3);
  s.requests[2].resolve({ data: [order('new B order')], count: 1, error: null }); await tick();

  button.listeners.click(); await tick();
  s.switchTo('A'); await s.flush();
  assert.equal(get('#purchase-celebration').hidden, true);
  assert.equal(await s.rpcs[2].token(), 'token-B');
  s.rpcs[2].resolve({ error: null }); await tick();
  assert.equal(get('#purchase-status').textContent, '');
  s.requests[3].resolve({ data: [order('A order')], count: 1, error: null }); await tick();
  const logout = get('#logout-button').listeners.click();
  assert.equal(get('#orders-list').children.length, 0);
  s.switchTo('B');
  s.logoutResolve({ error: null }); await logout;
  assert.ok(get('#auth-user').textContent.includes('B@example.com'));

  const searches = ['%_\\', "'; DROP TABLE books; --", '<img src=x onerror=alert(1)>'];
  for (const text of searches) {
    get('#search-input').value = text;
    get('#search-form').listeners.submit({ preventDefault() {} }); await tick();
    assert.equal(s.patterns.at(-1), `%${text.replace(/[\\%_]/g, '\\$&')}%`);
  }
  const count = s.patterns.length;
  get('#search-input').value = 'x'.repeat(101);
  get('#search-form').listeners.submit({ preventDefault() {} }); await tick();
  assert.equal(s.patterns.length, count);
  s.bookError = { message: 'sensitive db details' };
  get('#search-input').value = '';
  get('#search-form').listeners.submit({ preventDefault() {} }); await tick();
  assert.ok(!get('#status').textContent.includes('sensitive db details'));

  s.bookError = null;
  s.books = [
    { id: 10, title: '<b>random one</b>', author: 'One', price: 1000 },
    { id: 11, title: 'random two', author: 'Two', price: 2000 },
  ];
  get('#search-input').value = 'keep my search';
  const patternsBeforeRandom = s.patterns.length;
  const callsBeforeRandom = s.bookCalls;
  const randomPending = get('#random-button').listeners.click();
  assert.equal(get('#random-button').disabled, true);
  await get('#random-button').listeners.click();
  await randomPending;
  assert.equal(s.bookCalls, callsBeforeRandom + 1);
  assert.equal(get('#random-button').disabled, false);
  const firstRandom = descendants(get('#random-result')).find(e => e.className === 'book-card').dataset.bookId;
  await get('#random-button').listeners.click();
  const nextRandom = descendants(get('#random-result')).find(e => e.className === 'book-card').dataset.bookId;
  assert.notEqual(firstRandom, nextRandom);
  assert.equal(get('#search-input').value, 'keep my search');
  assert.equal(s.patterns.length, patternsBeforeRandom);
  s.books = [s.books[0]];
  await get('#random-button').listeners.click();
  await get('#random-button').listeners.click();
  assert.ok(descendants(get('#random-result')).some(e => e.textContent === '<b>random one</b>'));
  s.books = [];
  await get('#random-button').listeners.click();
  assert.equal(get('#random-result').children.length, 0);
  s.bookError = { message: 'private random error' };
  await get('#random-button').listeners.click();
  assert.equal(get('#random-button').disabled, false);
  assert.ok(!get('#random-status').textContent.includes('private random error'));

  const bad = setup('sb_secret_do_not_use'); await tick();
  assert.equal(bad.clients.length, 0);
  const mismatch = setup(); await tick(); mismatch.switchTo('A');
  mismatch.verifiedUser = { id: 'B' };
  const controls = descendants(mismatch.get('#book-list'));
  controls.find(e => e.type === 'number').valueAsNumber = 1;
  controls.find(e => e.className === 'purchase-button').listeners.click(); await tick();
  assert.equal(mismatch.rpcs.length, 0);

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /integrity="sha384-/);
  assert.ok(!html.includes('unsafe-inline'));
  assert.ok(!source.includes('innerHTML'));
  console.log('PASS: security regression, random selection/repeat/empty/error states, search isolation, purchase celebration success-only and dismissal');
})().catch(error => { console.error(error); process.exitCode = 1; });
