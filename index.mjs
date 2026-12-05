import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const pageSize = 40

function admin(handler) {
  return (input, actor, isCurrent) => {
    if (actor?.role !== 'admin') throw new Error('数据库管理仅对管理员开放')
    if (typeof input.collection !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.collection)) {
      throw new Error('请输入有效的集合名')
    }
    return handler(input, isCurrent)
  }
}

function recordId(id) {
  if (typeof id !== 'string' || !id.length) throw new Error('记录 ID 必须是非空字符串')
  return id
}

export default {
  name: 'auto-mas-plugin-sqlview',
  inject: ['mas.ui', 'mas.database'],
  apply(ctx) {
    const ui = ctx.get('mas.ui')
    const db = ctx.get('mas.database')
    const guard = { capability: 'access.manage' }
    ui.client(ctx, 'sqlview', { root: fileURLToPath(new URL('./client/', import.meta.url)), entry: 'index.mjs', access: guard })
    ui.scope(ctx, { id: 'sqlview', path: '/sqlview', title: '数据库', icon: 'database', view: 'sqlview', components: [] }, {
      'sqlview.list': admin(async ({ collection, offset = 0 }) => {
        if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('无效的分页位置')
        const page = await db.list(collection, { orderBy: { id: 'asc' }, offset, limit: pageSize + 1 })
        const rows = page.slice(0, pageSize)
        return { rows, ids: rows.map(row => row.id), more: page.length > pageSize, pageSize }
      }),
      'sqlview.get': admin(async ({ collection, id }) => {
        const row = await db.get(collection, recordId(id))
        if (!row) throw new Error('记录不存在')
        return row
      }),
    }, {
      'sqlview.write': admin(({ collection, operation, id, row, original }, isCurrent) => {
        recordId(id)
        if (!['create', 'update', 'delete'].includes(operation)) throw new Error('无效的操作')
        if (operation !== 'delete' && (!row || Array.isArray(row) || row.id !== id)) throw new Error('JSON 对象中的 id 必须与记录 ID 一致')
        return db.transaction(async tx => {
          const current = await tx.get(collection, id)
          if (operation === 'create') {
            if (current) throw new Error('该 ID 已存在')
          } else if (!current || !isDeepStrictEqual(current, original)) {
            throw new Error('记录已变化或已删除，请重新读取')
          }
          if (isCurrent && !isCurrent()) throw new Error('当前授权已失效')
          if (operation === 'delete') await tx.remove(collection, id)
          else await tx.put(collection, row)
          return { id }
        })
      }),
    }, { capability: guard.capability })
  },
}
