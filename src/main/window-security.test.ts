import { describe, expect, it } from 'vitest'
import { isAllowedNavigation, isExternalWebLink, secureWebPreferences } from './window-security'

describe('secureWebPreferences', () => {
  it('isolates the renderer from Node', () => {
    expect(secureWebPreferences('/app/preload.js')).toMatchObject({
      preload: '/app/preload.js',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true
    })
  })
})

describe('isAllowedNavigation', () => {
  it('allows the dev server origin and blocks other sites', () => {
    expect(isAllowedNavigation('http://localhost:5173/#/chat', 'http://localhost:5173/')).toBe(true)
    expect(isAllowedNavigation('https://evil.example/', 'http://localhost:5173/')).toBe(false)
  })

  it('allows only the packaged index.html for file URLs', () => {
    const app = 'file:///Applications/X.app/out/renderer/index.html'
    expect(isAllowedNavigation(`${app}#settings`, app)).toBe(true)
    expect(isAllowedNavigation('file:///etc/passwd', app)).toBe(false)
  })

  it('rejects malformed URLs', () => {
    expect(isAllowedNavigation('not a url', 'http://localhost:5173/')).toBe(false)
  })
})

describe('isExternalWebLink', () => {
  it('accepts http(s) only', () => {
    expect(isExternalWebLink('https://github.com')).toBe(true)
    expect(isExternalWebLink('file:///etc/passwd')).toBe(false)
    expect(isExternalWebLink('javascript:alert(1)')).toBe(false)
    expect(isExternalWebLink('')).toBe(false)
  })
})
