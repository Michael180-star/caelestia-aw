export function focusedOutput(json: string): string | null {
  try {
    const outputs = JSON.parse(json) as { name?: unknown; focused?: unknown }[]
    const focused = Array.isArray(outputs) ? outputs.find((o) => o.focused === true && typeof o.name === 'string') : undefined
    return (focused?.name as string | undefined) ?? null
  } catch {
    return null
  }
}

export function fitInside(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
