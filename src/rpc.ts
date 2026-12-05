export type RpcParams = Readonly<Record<string, unknown>> & {
  readonly sessionId?: string | null
  readonly envelope?: { readonly sessionId: string }
  readonly forkFrom?: { readonly sessionId: string }
}

export type Cancel = () => void

export interface RpcStream {
  stream(method: string, params: RpcParams | null, next: (value: unknown) => void, fail: (error: Error) => void): Cancel
}

export interface RpcClient extends RpcStream {
  call(method: string, params: RpcParams | null): Promise<unknown>
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
