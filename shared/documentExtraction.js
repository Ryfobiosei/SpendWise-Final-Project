// Cloud remains the default for other clients. The local web entry explicitly
// selects its same-origin companion; failures never switch providers.
let provider = 'cloud'
let companionOrigin = ''

export function configureDocumentExtraction(value, origin = '') {
  if (!['local', 'cloud'].includes(value)) throw new Error('Unknown document extraction provider.')
  if (origin) {
    const url = new URL(origin)
    if (
      url.protocol !== 'http:' ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error('Use a loopback origin for the simulator document reader.')
    origin = url.origin
  }
  companionOrigin = origin
  provider = value
}

export function isLocalDocumentExtraction() {
  return provider === 'local'
}

export async function invokeDocumentExtraction(client, name, options) {
  if (provider !== 'local') return client.functions.invoke(name, options)
  if (!['extract-statement', 'extract-expenses'].includes(name))
    throw new Error('Unknown document extraction operation.')
  const { data, error } = await client.auth.getSession()
  if (error || !data?.session?.access_token) throw new Error('Sign in before reading a document.')
  try {
    const response = await fetch(`${companionOrigin}/api/local-ai/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify(options.body),
      signal: AbortSignal.timeout(300_000),
    })
    if (!response.ok) return { data: null, error: { context: response } }
    return { data: await response.json(), error: null }
  } catch {
    throw new Error('Cannot connect to your document reader. Check that it is online, then retry.')
  }
}
