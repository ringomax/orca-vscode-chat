class OrcaError extends Error {
  constructor(code) {
    super(/^[a-z_]{1,100}$/.test(code ?? '') ? code : 'invalid_protocol')
    this.code = this.message
  }
}

function parseOffer(value) {
  try {
    if (typeof value !== 'string' || value.length > 16384) throw new Error()
    let code = value.trim()
    if (code.startsWith('orca:')) {
      const url = new URL(code)
      if (url.hostname !== 'pair' || !['', '/'].includes(url.pathname)) throw new Error()
      code = url.searchParams.get('code') || url.hash.slice(1)
    }
    if (!/^[a-zA-Z0-9_+/=-]+$/.test(code)) throw new Error()
    const { v, scope, relay, ...fields } = JSON.parse(Buffer.from(code, 'base64url'))
    if (relay) throw new OrcaError('relay_unsupported')
    if (v !== 2 || !['mobile', 'runtime'].includes(scope)) throw new OrcaError('invalid_pairing_code')
    return validateOffer({ ...fields, scope })
  } catch (error) {
    throw error instanceof OrcaError ? error : new OrcaError('invalid_pairing_code')
  }
}

function validateOffer({ endpoint, publicKeyB64, deviceToken, scope = 'mobile' }) {
  const address = new URL(endpoint)
  if (!['mobile', 'runtime'].includes(scope) || !['ws:', 'wss:'].includes(address.protocol) || address.username || address.password ||
      address.search || address.hash || typeof publicKeyB64 !== 'string' ||
      !/^[A-Za-z0-9+/]{43}=$/.test(publicKeyB64) ||
      typeof deviceToken !== 'string' || !deviceToken.length || deviceToken.length > 512) {
    throw new OrcaError('invalid_pairing_code')
  }
  if (scope === 'runtime' && !['127.0.0.1', '[::1]'].includes(address.hostname)) {
    throw new OrcaError('runtime_link_requires_loopback')
  }
  return { endpoint: address.href, publicKeyB64, deviceToken, scope }
}

module.exports = { OrcaError, parseOffer, validateOffer }
