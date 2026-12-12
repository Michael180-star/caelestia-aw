import type { EngineAdapter, EngineRun, EngineStart } from '../runner'
import type { Connector, PermissionLevel, RunEvent, ToolCall } from '../types'
import type { LocalBridge, LocalRunRequest } from '../../platform/types'
import { TOOL_SPECS } from '../tools'

const PERMISSION: Record<PermissionLevel, LocalRunRequest['permission']> = {
  auto: 'auto',
  'ask-risky': 'default',
  'ask-always': 'default',
  full: 'bypassPermissions',
}

export interface LocalDeps {
  bridge: LocalBridge
  folders(): string[]
  terminal(): boolean
  connectors(): Connector[]
}

export class LocalEngine implements EngineAdapter {
  private handlers = new Map<string, { emit: (e: RunEvent) => void; onTool: (call: ToolCall) => Promise<string>; threadId: string; taskId?: string }>()

  constructor(private deps: LocalDeps) {
    deps.bridge.onEvent((runId, e) => {
      const h = this.handlers.get(runId)
      if (!h) return
      h.emit(e)
      if (e.type === 'done' || e.type === 'error' || e.type === 'limit-hit') this.handlers.delete(runId)
    })
    deps.bridge.onToolCall(async (runId, call) => {
      const h = this.handlers.get(runId)
      if (!h) return 'Diese Sitzung ist beendet.'
      return h.onTool({ ...call, threadId: h.threadId, taskId: h.taskId })
    })
  }

  async start(req: EngineStart, emit: (e: RunEvent) => void, onTool: (call: ToolCall) => Promise<string>): Promise<EngineRun> {
    const runId = req.jobId
    this.handlers.set(runId, { emit, onTool, threadId: req.threadId, taskId: req.taskId })
    await this.deps.bridge.start({
      runId,
      kind: req.account.kind,
      secret: req.account.existingLogin ? null : req.secret,
      prompt: req.prompt,
      resume: req.resume,
      model: req.model,
      effort: req.effort,
      permission: PERMISSION[req.permission],
      system: req.system,
      folders: this.deps.folders(),
      terminal: this.deps.terminal(),
      connectors: this.deps.connectors().filter((c) => c.enabled && c.source === 'ensemble'),
      tools: TOOL_SPECS,
    })
    return {
      steer: (text) => this.deps.bridge.steer(runId, text),
      stop: () => {
        this.handlers.delete(runId)
        this.deps.bridge.stop(runId)
      },
      approve: (id, allow) => this.deps.bridge.approve(runId, id, allow),
    }
  }
}
