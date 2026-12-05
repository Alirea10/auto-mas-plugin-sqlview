const collections = ['scripts', 'accounts', 'queues', 'plans', 'runs', 'games', 'emulators', 'workflows', 'workflow-runs', 'blockly-drafts', 'published-nodes']

function node(tag, text) {
  const item = document.createElement(tag)
  if (text !== undefined) item.textContent = text
  return item
}

function button(text, run) {
  const item = node('button', text)
  item.type = 'button'
  item.onclick = run
  return item
}

function structured(value) {
  if (value !== null && typeof value === 'object') return value
  if (typeof value === 'string' && /^\s*[[{]/.test(value)) {
    try { return JSON.parse(value) } catch { /* Ordinary text beginning with a bracket. */ }
  }
}

export async function mount(element, { query, act, signal }) {
  const style = node('link')
  style.rel = 'stylesheet'
  style.href = new URL('./style.css', import.meta.url).href
  const root = node('div')
  root.className = 'sqlview'
  root.innerHTML = `
    <aside><h3>数据集合</h3><nav aria-label="数据集合"></nav>
      <form class="sv-open"><input aria-label="其他集合名" placeholder="其他集合名" required><button>打开</button></form>
    </aside>
    <section class="sv-main">
      <header><h3></h3><form class="sv-search"><input type="search" placeholder="按记录 ID 查询" aria-label="记录 ID"><button>查询</button></form>
        <button class="sv-reload">刷新</button><button class="sv-add">新增记录</button></header>
      <div class="sv-grid" tabindex="0" aria-label="数据表"><table><thead></thead><tbody></tbody></table></div>
      <footer><span class="sv-count"></span><button class="sv-prev">上一页</button><span class="sv-page"></span><button class="sv-next">下一页</button></footer>
      <p role="status"></p>
    </section>
    <dialog aria-labelledby="sqlview-dialog-title"><header><h3 id="sqlview-dialog-title"></h3><button class="sv-close" aria-label="关闭">关闭</button></header>
      <p class="sv-context"></p><pre tabindex="0"></pre><textarea aria-label="记录 JSON" spellcheck="false"></textarea>
      <p role="alert"></p><div class="sv-dialog-actions"><button class="sv-save">保存记录</button></div>
    </dialog>`
  element.replaceChildren(style, root)
  const el = selector => root.querySelector(selector)
  const dialog = el('dialog'), editor = el('textarea'), preview = el('pre')
  const status = el('[role=status]'), error = el('[role=alert]')
  const names = new Set(collections)
  let collection = 'scripts', offset = 0, size = 40, filter = '', busy = false, editing, original, initial
  const nav = el('nav')

  async function request(work) {
    if (busy || signal.aborted) return
    busy = true
    el('aside').inert = el('.sv-main').inert = true
    root.setAttribute('aria-busy', 'true')
    status.textContent = error.textContent = ''
    try { await work() } catch (cause) {
      if (!signal.aborted) (dialog.open ? error : status).textContent = cause.message || '请求失败'
    } finally {
      busy = false
      el('aside').inert = el('.sv-main').inert = false
      root.removeAttribute('aria-busy')
    }
  }

  function show(title, context, value, edit = false) {
    editing = edit
    el('dialog h3').textContent = title
    el('.sv-context').textContent = context
    error.textContent = ''
    preview.hidden = edit
    editor.hidden = !edit
    el('.sv-dialog-actions').hidden = !edit
    if (edit) {
      original = value
      initial = JSON.stringify(value ?? { id: '' }, null, 2)
      editor.value = initial
    } else {
      preview.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
    }
    dialog.showModal()
    if (edit) editor.focus()
  }
  const mayClose = () => !busy && (!editing || editor.value === initial || window.confirm('放弃未保存的修改？'))
  el('.sv-close').onclick = () => { if (mayClose()) dialog.close() }
  dialog.oncancel = event => { if (!mayClose()) event.preventDefault() }
  dialog.onclose = () => { preview.textContent = editor.value = ''; original = undefined }

  function cell(row, key) {
    const td = node('td')
    const value = row[key]
    if (!Object.hasOwn(row, key) || value === null) {
      td.textContent = Object.hasOwn(row, key) ? 'NULL' : '—'
      td.className = 'sv-null'
      return td
    }
    const data = structured(value)
    if (data !== undefined) {
      const summary = Array.isArray(data) ? '[' + data.length + ' 项]' : '{' + Object.keys(data).length + ' 个字段}'
      const open = button(summary, () => show('JSON 预览', collection + ' / ' + row.id + ' / ' + key, data))
      open.className = 'sv-json'
      open.title = '预览 ' + key
      td.append(open)
    } else {
      const text = String(value)
      td.textContent = text
      td.title = text
      if (typeof value === 'boolean') td.className = value ? 'sv-true' : 'sv-null'
    }
    return td
  }

  function render(rows, more) {
    el('.sv-main h3').textContent = collection
    el('.sv-search input').value = filter
    nav.replaceChildren(...Array.from(names, name => {
      const item = button(name, () => request(() => load(name, 0, '')))
      if (name === collection) item.setAttribute('aria-current', 'true')
      return item
    }))
    const keys = [...new Set(['id', ...rows.flatMap(Object.keys)])]
    const head = node('tr')
    for (const key of [...keys, '操作']) head.append(node('th', key))
    el('thead').replaceChildren(head)
    const body = el('tbody')
    body.replaceChildren()
    for (const row of rows) {
      const tr = node('tr')
      for (const key of keys) tr.append(cell(row, key))
      const actions = node('td')
      actions.append(button('编辑', () => show('编辑记录', collection + ' / ' + row.id, row, true)), button('删除', () => request(async () => {
        if (!window.confirm('从 ' + collection + ' 删除记录 ' + row.id + '？')) return
        await act('sqlview.write', { collection, operation: 'delete', id: row.id, original: row })
        await load(collection, offset, '')
        status.textContent = '记录已删除'
      })))
      tr.append(actions)
      body.append(tr)
    }
    if (!rows.length) {
      const tr = node('tr'), td = node('td', '暂无记录')
      td.colSpan = keys.length + 1
      td.className = 'sv-empty'
      tr.append(td)
      body.append(tr)
    }
    el('.sv-count').textContent = '本页 ' + rows.length + ' 条'
    el('.sv-page').textContent = '第 ' + (1 + Math.floor(offset / size)) + ' 页'
    el('.sv-prev').disabled = !offset
    el('.sv-next').disabled = !more
    el('.sv-grid').scrollTop = 0
  }

  async function load(name, start, id) {
    const page = id ? { rows: [await query('sqlview.get', { collection: name, id })], more: false, pageSize: size }
      : await query('sqlview.list', { collection: name, offset: start })
    if (signal.aborted) return
    if (start && !page.rows.length) return load(name, 0, '')
    collection = name
    offset = start
    size = page.pageSize
    filter = id
    names.add(name)
    render(page.rows, page.more)
  }
  el('.sv-open').onsubmit = event => {
    event.preventDefault()
    const name = el('.sv-open input').value.trim()
    if (name) void request(() => load(name, 0, ''))
  }
  el('.sv-search').onsubmit = event => {
    event.preventDefault()
    void request(() => load(collection, 0, el('.sv-search input').value))
  }
  el('.sv-prev').onclick = () => request(() => load(collection, offset - size, filter))
  el('.sv-next').onclick = () => request(() => load(collection, offset + size, filter))
  el('.sv-reload').onclick = () => request(() => load(collection, offset, filter))
  el('.sv-add').onclick = () => show('新增记录', collection, undefined, true)
  el('.sv-save').onclick = () => request(async () => {
    const row = JSON.parse(editor.value)
    const id = original?.id ?? row?.id
    await act('sqlview.write', { collection, operation: original ? 'update' : 'create', id, original, row })
    dialog.close()
    await load(collection, 0, id)
    status.textContent = '记录已保存'
  })
  await request(() => load(collection, 0, ''))
  return { dispose() { if (dialog.open) dialog.close(); element.replaceChildren() } }
}
