import type { RunEvent } from '../types'
import { Requeue, SessionGone, type EngineAdapter, type EngineRun, type EngineStart } from '../runner'
import { FireError } from './fire'
import { ResumeGone, type CloudHub } from './hub'

const ATTEMPTS = 4

async function persist(write: () => Promise<void>): Promise<void> {
  for (let i = 0; i < ATTEMPTS; i++) {
    try {
      return await write()
    } catch {
      if (i < ATTEMPTS - 1) await new Promise((r) => setTimeout(r, 2000 * 2 ** i))
    }
  }
}

export class CloudEngine implements EngineAdapter {
  constructor(
    private hub: CloudHub,
    private keepAliveMin: () => number,
  ) {}

  available(): boolean {
    return this.hub.ready()
  }

  async start(req: EngineStart, emit: (e: RunEvent) => void): Promise<EngineRun> {
    let run = req.attach && req.resume ? req.resume : null
    let url = run ? this.hub.url(run) : null
    if (!run) {
      try {
        const sent = await this.hub.dispatch({
          job: { id: req.jobId, kind: req.kind, title: req.title, prompt: req.prompt, system: req.system, threadId: req.threadId, taskId: req.taskId, routineId: req.routineId, origin: req.origin, createdAt: req.createdAt, state: req.state },
          account: req.account,
          gear: req.gear,
          keepAliveMin: this.keepAliveMin(),
          resume: req.resume,
        })
        run = sent.run
        url = sent.url
      } catch (e) {
        if (e instanceof ResumeGone) throw new SessionGone()
        if (e instanceof FireError && e.reason !== 'other') throw new Requeue(e.message)
        throw e
      }
    }
    const id = run
    emit({ type: 'session', sessionId: id, url })
    return {
      steer: (text) => void persist(() => this.hub.note(id, req.jobId, text)),
      stop: () => void persist(() => this.hub.cancel(id, req.jobId)),
      approve: () => undefined,
    }
  }
}
