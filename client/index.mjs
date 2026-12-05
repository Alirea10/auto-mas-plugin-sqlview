export async function mount(element, { query, act, signal }) {
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = new URL('./style.css', import.meta.url).href
  const panel = document.createElement('fieldset')
  panel.className = 'sqlview'
  panel.innerHTML = `
    <legend>集合记录</legend>
    <form class="sqlview-toolbar">
      <label>集合名<input name="collection" list="sqlview-collections" value="scripts" required></label>
      <datalist id="sqlview-collections"></datalist>
      <label>按 ID 查找<input name="lookup" placeholder="留空浏览集合"></label>
      <button type="submit">查询</button>
    </form>
    <div class="sqlview-columns">
      <section><h3>记录列表</h3><div class="sqlview-ids"></div>
        <nav><button data-mode="prev">上一页</button><span class="sqlview-page"></span><button data-mode="next">下一页</button></nav>
      </section>
      <section><h3 class="sqlview-title"></h3><label>记录 JSON<textarea rows="15" spellcheck="false"></textarea></label>
        <div class="sqlview-buttons"><button data-mode="new">新建记录</button><button data-mode="save"></button><button data-mode="delete">删除记录</button></div>
      </section>
    </div><p role="status" aria-live="polite"></p>`
  element.replaceChildren(style, panel)
  const el = selector => panel.querySelector(selector)
  const form = el('form'), editor = el('textarea'), status = el('[role=status]')
  const button = name => el('[data-mode="' + name + '"]')
  for (const name of ['scripts','accounts','queues','plans','runs','games','emulators','workflows','workflow-runs','blockly-drafts','published-nodes']) {
    const option = document.createElement('option')
    option.value = name
    el('datalist').append(option)
  }
  let collection = 'scripts', offset = 0, size = 40, original, initial = ''
  function edit(row) {
    original = row
    initial = JSON.stringify(row ?? { id: '' }, null, 2)
    editor.value = initial
    el('.sqlview-title').textContent = collection + (row ? ' / ' + row.id : ' / 新记录')
    button('save').textContent = row ? '保存修改' : '添加记录'
    button('delete').disabled = !row
  }
  function mayLeave() {
    return editor.value === initial || window.confirm('放弃尚未保存的编辑？')
  }
  function checkCollection() {
    if (form.elements.collection.value.trim() !== collection) throw new Error('请先点击查询，切换到目标集合')
  }
  async function busy(work) {
    if (panel.disabled || signal.aborted) return
    panel.disabled = true
    status.textContent = ''
    try { await work() } catch (error) { status.textContent = error.message || '请求失败' }
    finally { panel.disabled = false }
  }
  async function list(name, start) {
    let result = await query('sqlview.list', { collection: name, offset: start })
    if (start && !result.ids.length) return list(name, 0)
    collection = name
    offset = start
    size = result.pageSize
    const ids = el('.sqlview-ids')
    ids.replaceChildren()
    if (!result.ids.length) ids.textContent = '集合中暂无记录'
    for (const id of result.ids) {
      const item = document.createElement('button')
      item.textContent = id
      item.onclick = () => busy(async () => { if (mayLeave()) edit(await query('sqlview.get', { collection, id })) })
      ids.append(item)
    }
    el('.sqlview-page').textContent = '第 ' + (Math.floor(offset / size) + 1) + ' 页'
    button('prev').disabled = !offset
    button('next').disabled = !result.more
  }
  form.onsubmit = event => {
    event.preventDefault()
    void busy(async () => {
      if (!mayLeave()) return
      const name = form.elements.collection.value.trim()
      const id = form.elements.lookup.value
      const row = id ? await query('sqlview.get', { collection: name, id }) : undefined
      await list(name, 0)
      edit(row)
    })
  }
  button('prev').onclick = () => busy(() => list(collection, Math.max(0, offset - size)))
  button('next').onclick = () => busy(() => list(collection, offset + size))
  button('new').onclick = () => { if (mayLeave()) { edit(); editor.focus() } }
  button('save').onclick = () => busy(async () => {
    checkCollection()
    const row = JSON.parse(editor.value)
    const operation = original ? 'update' : 'create'
    await act('sqlview.write', { collection, operation, id: original?.id ?? row?.id, row, original })
    edit(row)
    await list(collection, offset)
    status.textContent = '记录已保存'
  })
  button('delete').onclick = () => busy(async () => {
    checkCollection()
    if (!original || !window.confirm('从 ' + collection + ' 删除记录 ' + original.id + '？')) return
    await act('sqlview.write', { collection, operation: 'delete', id: original.id, original })
    edit()
    await list(collection, offset)
    status.textContent = '记录已删除'
  })
  edit()
  await busy(() => list(collection, 0))
  return { dispose() { element.replaceChildren() } }
}
