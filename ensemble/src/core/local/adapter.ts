import type { EngineAdapter, EngineRun, EngineStart } from '../runner'
import type { Connector, RunEvent, Settings, ToolCall } from '../types'
import type { LocalBridge } from '../../platform/types'
import { TOOL_SPECS } from '../tools'

interface Handler {
  emit(e: RunEvent): void
  onTool(call: ToolCall): Promise<string>
  threadId: string
  taskId?: string
}

export class LocalEngine implements EngineAdapter {
  private handlers = new Map<string, Handler>()

  constructor(
    private bridge: LocalBridge,
    private deps: { settings(): Settings; connectors(): Connector[]; ready(): boolean },
  ) {
    bridge.onEvent((runId, e) => {
      this.handlers.get(runId)?.emit(e)
      if (e.type === 'done' || e.type === 'error' || e.type === 'limit-hit') this.handlers.delete(runId)
    })
    bridge.onToolCall(async (runId, call) => {
      const h = this.handlers.get(runId)
      return h ? h.onTool({ ...call, threadId: h.threadId, taskId: h.taskId }) : 'Diese Sitzung ist beendet.'
    })
  }

  available(): boolean {
    return this.deps.ready()
  }

  async start(req: EngineStart, emit: Handler['emit'], onTool: Handler['onTool']): Promise<EngineRun> {
    const runId = req.jobId
    const s = this.deps.settings()
    this.handlers.set(runId, { emit, onTool, threadId: req.threadId, taskId: req.taskId })
    await this.bridge.start({
      runId,
      kind: req.account.kind,
      secret: req.account.existingLogin ? null : req.secret,
      prompt: req.prompt,
      resume: req.resume,
      model: req.model,
      effort: req.effort,
      permission: req.permission,
      system: req.system,
      folders: s.folders,
      plugins: s.plugins,
      terminal: s.terminal,
      connectors: this.deps.connectors().filter((c) => c.enabled && c.source !== 'claude-code'),
      tools: TOOL_SPECS,
    })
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
