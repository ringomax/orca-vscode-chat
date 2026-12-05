import { isRecord } from './rpc'

export interface PairingOffer {
  endpoint: string
  publicKeyB64: string
  deviceToken: string
  scope: 'mobile' | 'runtime'
}

export class OrcaError extends Error {
  readonly code: string

  constructor(code?: unknown) {
    super(typeof code === 'string' && /^[a-z_]{1,100}$/.test(code) ? code : 'invalid_protocol')
    this.code = this.message
  }
}

export function parseOffer(value: unknown): PairingOffer {
  try {
    if (typeof value !== 'string' || value.length > 16384) throw new OrcaError('invalid_pairing_code')
    let code = value.trim()
    if (code.startsWith('orca:')) {
      const url = new URL(code)
      if (url.hostname !== 'pair' || !['', '/'].includes(url.pathname)) throw new OrcaError('invalid_pairing_code')
      code = url.searchParams.get('code') || url.hash.slice(1)
    }
    if (!/^[a-zA-Z0-9_+/=-]+$/.test(code)) throw new OrcaError('invalid_pairing_code')
    const offer: unknown = JSON.parse(Buffer.from(code, 'base64url').toString('utf8'))
    if (!isRecord(offer)) throw new OrcaError('invalid_pairing_code')
    if (offer.relay) throw new OrcaError('relay_unsupported')
    if (offer.v !== 2 || (offer.scope !== 'mobile' && offer.scope !== 'runtime')) {
      throw new OrcaError('invalid_pairing_code')
    }
    return validateOffer(offer)
  } catch (error) {
    throw error instanceof OrcaError ? error : new OrcaError('invalid_pairing_code')
  }
}

export function validateOffer(value: unknown): PairingOffer {
  if (!isRecord(value)) throw new OrcaError('invalid_pairing_code')
  const { endpoint, publicKeyB64, deviceToken, scope = 'mobile' } = value
  if (typeof endpoint !== 'string' || (scope !== 'mobile' && scope !== 'runtime') ||
      typeof publicKeyB64 !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(publicKeyB64) ||
      typeof deviceToken !== 'string' || !deviceToken.length || deviceToken.length > 512) {
    throw new OrcaError('invalid_pairing_code')
  }
  let address: URL
  try {
    address = new URL(endpoint)
  } catch {
    throw new OrcaError('invalid_pairing_code')
  }
  if (!['ws:', 'wss:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) {
    throw new OrcaError('invalid_pairing_code')
  }
  if (scope === 'runtime' && !['127.0.0.1', '[::1]'].includes(address.hostname)) {
    throw new OrcaError('runtime_link_requires_loopback')
  }
  return { endpoint: address.href, publicKeyB64, deviceToken, scope }
}
