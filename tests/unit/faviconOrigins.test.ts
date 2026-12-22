import { describe, expect, it } from 'vitest'
import { faviconOrigins } from '../../worker/routes/favicon'

describe('faviconOrigins REQ-21: parent-domain fallback', () => {
  it('returns only the origin for a bare second-level domain', () => {
    expect(faviconOrigins(new URL('https://example.com/'))).toEqual(['https://example.com'])
  })

  it('expands api.example.com to include example.com', () => {
    expect(faviconOrigins(new URL('https://api.example.com/'))).toEqual([
      'https://api.example.com',
      'https://example.com',
    ])
  })

  it('expands three-level subdomain step by step', () => {
    expect(faviconOrigins(new URL('https://v1.api.example.com/'))).toEqual([
      'https://v1.api.example.com',
      'https://api.example.com',
      'https://example.com',
    ])
  })

  it('preserves a non-standard port on the original origin only', () => {
    const result = faviconOrigins(new URL('https://api.example.com:8443/'))
    expect(result[0]).toBe('https://api.example.com:8443')
    // 父域名用标准 https，不带端口
    expect(result[1]).toBe('https://example.com')
  })

  it('does not expand plain IPv4 addresses', () => {
    expect(faviconOrigins(new URL('https://1.2.3.4/'))).toEqual(['https://1.2.3.4'])
  })

  it('does not expand IPv6 addresses', () => {
    expect(faviconOrigins(new URL('https://[2001:db8::1]/'))).toEqual(['https://[2001:db8::1]'])
  })

  it('does not add duplicate origins when input is already a root domain', () => {
    const result = faviconOrigins(new URL('https://github.com/'))
    expect(new Set(result).size).toBe(result.length)
  })

  it('stops at the registrable domain for two-part public suffixes', () => {
    expect(faviconOrigins(new URL('https://api.example.co.uk/'))).toEqual([
      'https://api.example.co.uk',
      'https://example.co.uk',
    ])
    expect(faviconOrigins(new URL('https://v1.api.example.com.cn/'))).toEqual([
      'https://v1.api.example.com.cn',
      'https://api.example.com.cn',
      'https://example.com.cn',
    ])
  })
})
