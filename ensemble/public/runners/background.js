const API = 'https://api.anthropic.com/v1'
const KEEP = 200
const HANGING_MS = 6 * 3600000
const QUIET = '<ruhig/>'
const TASKS = /```ensemble-tasks[\s\S]*?```/g

function read(key) {
  const entry = CapacitorKV.get(key)
  return entry && entry.value ? JSON.parse(entry.value) : null
}

async function get(path, key) {
  const res = await fetch(API + path, {
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'managed-agents-2026-04-01' },
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return res.json()
}

function minutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function quiet(config, now) {
  const from = minutes(config.quietFrom)
  const to = minutes(config.quietTo)
  const at = now.getHours() * 60 + now.getMinutes()
  return from <= to ? at >= from && at < to : at >= from || at < to
}

function notificationId(tag) {
  let hash = 0
  for (let i = 0; i < tag.length; i++) hash = (hash * 31 + tag.charCodeAt(i)) | 0
  return Math.abs(hash) % 2000000000
}

function summary(text) {
  const body = text.replace(TASKS, '').split(QUIET).join('').trim()
  if (!body && (text.includes(QUIET) || !text.includes('```ensemble-tasks'))) return null
  const first = (body.split(/\n\s*\n/)[0] || '').replace(/^#+\s*/, '')
  return first.length > 280 ? first.slice(0, 279) + '…' : first
}

async function reply(run, key) {
  const session = await get('/sessions/' + run.session_id, key)
  if (session.status === 'running' || session.status === 'rescheduling') return null
  const events = (await get('/sessions/' + run.session_id + '/events?order=asc&limit=200', key)).data || []
  return events
    .filter((e) => e.type === 'agent.message' && Array.isArray(e.content))
    .map((e) => e.content.filter((b) => b && b.type === 'text').map((b) => b.text).join(''))
    .filter((t) => t.trim())
    .join('\n\n')
}

addEventListener('configure', (resolve, reject, config) => {
  try {
    if (config && config.key) CapacitorKV.set('config', JSON.stringify(config))
    else CapacitorKV.remove('config')
    resolve()
  } catch (e) {
    reject(e)
  }
})

addEventListener('check', async (resolve, reject) => {
  try {
    const config = read('config')
    if (!config) return resolve()
    const now = Date.now()
    const since = Math.max(read('cursor') || 0, config.since)
    const seen = read('seen') || []
    const silent = quiet(config, new Date(now))
    const query = 'limit=100&created_at[gt]=' + encodeURIComponent(new Date(since).toISOString())
    const runs = (await get('/deployment_runs?' + query, config.key)).data || []
    let latest = since
    let pending = null
    for (const run of runs) {
      const routine = config.routines[run.deployment_id]
      if (!routine) continue
      const created = Date.parse(run.created_at)
      if (!seen.includes(run.id)) {
        const text = run.error || !run.session_id ? '' : await reply(run, config.key)
        if (text === null) {
          if (now - created < HANGING_MS) pending = pending === null ? created : Math.min(pending, created)
          continue
        }
        seen.push(run.id)
        const body = summary(text)
        if (body !== null && routine.notify && !silent) {
          CapacitorNotifications.schedule([{ id: notificationId('run-' + run.id), title: routine.title, body: body, autoCancel: true }])
        }
      }
      latest = Math.max(latest, created)
    }
    CapacitorKV.set('seen', JSON.stringify(seen.slice(-KEEP)))
    CapacitorKV.set('cursor', JSON.stringify(pending === null ? latest : pending - 1))
    resolve()
  } catch (e) {
    reject(e)
  }
})
