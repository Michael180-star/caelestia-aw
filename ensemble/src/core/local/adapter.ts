import { SessionGone, type EngineAdapter, type EngineRun, type EngineStart } from '../runner'
import type { Connector, RunEvent, Settings, ToolCall } from '../types'
import type { LocalBridge } from '../../platform/types'
import { loginRef } from '../accounts'
import { isCommand } from '../cloud/gear'
import { PC_TOOLS } from '../toolSpecs'
import { uid } from '../ids'
import { isFinal } from './sdkEvents'

interface Handler {
  emit(e: RunEvent): void
  onTool(call: ToolCall): Promise<string>
  threadId: string
  taskId?: string
}

export class LocalEngine implements EngineAdapter {
  private handlers = new Map<string, Handler>()
  private told = new Map<string, string>()

  constructor(
    private bridge: LocalBridge,
    private deps: { settings(): Settings; connectors(): Connector[]; ready(): boolean; now?(): number },
  ) {
    bridge.onEvent((runId, e) => {
      this.handlers.get(runId)?.emit(e)
      if (isFinal(e)) this.handlers.delete(runId)
    })
    bridge.onToolCall(async (runId, call) => {
      const h = this.handlers.get(runId)
      return h ? h.onTool({ ...call, threadId: h.threadId, taskId: h.taskId }) : 'Diese Sitzung ist beendet.'
    })
  }

  available(): boolean {
    return this.deps.ready()
  }

  private message({ prompt, state, resume }: EngineStart, timeZone: string): string {
    if (isCommand(prompt)) return prompt
    const clock = new Date(this.deps.now?.() ?? Date.now()).toLocaleString('de-AT', { dateStyle: 'full', timeStyle: 'short', timeZone })
    const news = state && !(resume && this.told.get(resume) === state) ? `\n\n${state}` : ''
    return `<ensemble>\nJetzt ist ${clock}.${news}\n</ensemble>\n\n${prompt}`
  }

  async start(req: EngineStart, emit: Handler['emit'], onTool: Handler['onTool']): Promise<EngineRun> {
    const runId = uid('run')
    const s = this.deps.settings()
    const hear = (e: RunEvent) => {
      if (e.type === 'session' && req.state && !isCommand(req.prompt)) this.told.set(e.sessionId, req.state)
      emit(e)
    }
    this.handlers.set(runId, { emit: hear, onTool, threadId: req.threadId, taskId: req.taskId })
    const started = await this.bridge
      .start({
        runId,
        kind: req.account.kind === 'api' ? 'api' : 'subscription',
        secret: req.secret,
        login: loginRef(req.account),
        prompt: this.message(req, s.timezone),
        resume: req.resume,
        budgetUsd: req.account.kind === 'api' ? req.budgetUsd : null,
        model: req.model,
        effort: req.effort,
        permission: req.permission,
        gear: req.gear,
        system: req.system,
        folders: s.folders,
        plugins: s.plugins,
        terminal: s.terminal,
        screen: s.screen,
        browser: s.browser ? { visible: s.browserVisible } : null,
        connectors: this.deps.connectors().filter((c) => c.enabled && c.source !== 'claude-code'),
        tools: PC_TOOLS,
        executor: req.executor ? { account: req.executor.id, reservePct: req.executor.weeklyReservePct, web: s.webTools } : null,
      })
      .catch((err: unknown) => {
        this.handlers.delete(runId)
        throw err
      })
    if (started === 'gone') {
      this.handlers.delete(runId)
      throw new SessionGone()
    }
    return {
      steer: (text) => this.bridge.steer(runId, text),
      stop: () => {
        this.handlers.delete(runId)
        this.bridge.stop(runId)
      },
      approve: (id, allow) => this.bridge.approve(runId, id, allow),
    }
  }
}
