const API = 'https://api.anthropic.com/v1'
const KEEP = 200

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

function notificationId(runId) {
  let hash = 0
  for (let i = 0; i < runId.length; i++) hash = (hash * 31 + runId.charCodeAt(i)) | 0
  return Math.abs(hash) % 2000000000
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
    const seen = read('seen') || []
    const query = 'limit=100&created_at[gt]=' + encodeURIComponent(new Date(config.since).toISOString())
    const runs = (await get('/deployment_runs?' + query, config.key)).data || []
    const silent = quiet(config, new Date())
    for (const run of runs) {
      const routine = config.routines[run.deployment_id]
      if (!routine || seen.includes(run.id)) continue
      if (!run.error && run.session_id) {
        const session = await get('/sessions/' + run.session_id, config.key)
        if (session.status === 'running' || session.status === 'rescheduling') continue
      }
      seen.push(run.id)
      if (silent || !routine.notify) continue
      CapacitorNotifications.schedule([
        { id: notificationId(run.id), title: routine.title, body: run.error ? config.texts.failed : config.texts.done, autoCancel: true },
      ])
    }
    CapacitorKV.set('seen', JSON.stringify(seen.slice(-KEEP)))
    resolve()
  } catch (e) {
    reject(e)
  }
})
