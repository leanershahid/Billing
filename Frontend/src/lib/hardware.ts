// Peripheral support that works from the browser:
//  • Receipt / label / kitchen printers – printed through the OS driver via a hidden iframe (80mm / 58mm / label sizes)
//  • Barcode scanners – keyboard-wedge (they type the code + Enter); handled by the POS scan input & useScanner()
//  • Scales – Web Serial API (Chrome/Edge) reading the weight string the scale streams
//  • Cash drawer – ESC/POS kick pulse sent to the receipt printer over Web Serial, when configured
import { useEffect, useRef } from 'react'

export function printHtml(html: string, opts: { width?: string; title?: string } = {}) {
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument!
  doc.open()
  doc.write(`<!doctype html><html><head><title>${opts.title ?? 'Print'}</title><style>
    @page { margin: 4mm; size: ${opts.width ?? '80mm'} auto; }
    body { font-family: 'Inter', Arial, sans-serif; font-size: 12px; color: #000; margin: 0; width: ${opts.width ?? '72mm'}; }
    .c { text-align: center } .r { text-align: right } .b { font-weight: 700 } .s { font-size: 10px }
    table { width: 100%; border-collapse: collapse } td { padding: 1px 0; vertical-align: top }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0 }
    .big { font-size: 16px; font-weight: 700 }
    .label { width: 58mm; height: 38mm; padding: 2mm; box-sizing: border-box; page-break-after: always; overflow: hidden; border: 0 }
    .label .n { font-weight: 700; font-size: 13px } .label .p { font-size: 20px; font-weight: 800 }
    .barcode { font-family: 'Libre Barcode 128', monospace; font-size: 36px; line-height: 1 }
  </style></head><body>${html}</body></html>`)
  doc.close()
  iframe.contentWindow!.focus()
  setTimeout(() => {
    iframe.contentWindow!.print()
    setTimeout(() => iframe.remove(), 1000)
  }, 250)
}

// ---------------- Web Serial (scale, cash drawer) ----------------
type SerialPortLike = {
  open(o: { baudRate: number }): Promise<void>
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
  close(): Promise<void>
}
const serial = (navigator as unknown as { serial?: { requestPort(): Promise<SerialPortLike>; getPorts(): Promise<SerialPortLike[]> } }).serial

export const hardwareSupport = { serial: !!serial }

let scalePort: SerialPortLike | null = null
let drawerPort: SerialPortLike | null = null

/** Ask the user to pick the scale's serial port (once), then read a stable weight in kg. */
export async function readScaleWeight(baudRate = 9600, timeoutMs = 4000): Promise<number | null> {
  if (!serial) return null
  if (!scalePort) {
    scalePort = await serial.requestPort()
    await scalePort.open({ baudRate })
  }
  const reader = scalePort.readable!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const deadline = Date.now() + timeoutMs
  try {
    while (Date.now() < deadline) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value)
      // Most scales stream lines such as "ST,GS,+  0.452kg" or "  0.452 kg"
      const matches = [...buffer.matchAll(/([+-]?\d+\.\d+)\s*(kg|g|lb)?/gi)]
      if (matches.length) {
        const m = matches[matches.length - 1]
        let w = parseFloat(m[1])
        const unit = (m[2] ?? 'kg').toLowerCase()
        if (unit === 'g') w = w / 1000
        if (unit === 'lb') w = w * 0.453592
        return Math.round(w * 1000) / 1000
      }
    }
  } finally {
    reader.releaseLock()
  }
  return null
}

/** Pulse the cash drawer through an ESC/POS receipt printer connected via serial/USB-serial. */
export async function openCashDrawer(): Promise<boolean> {
  if (!serial) return false
  try {
    if (!drawerPort) {
      drawerPort = await serial.requestPort()
      await drawerPort.open({ baudRate: 9600 })
    }
    const writer = drawerPort.writable!.getWriter()
    await writer.write(new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa])) // ESC p 0 25 250
    writer.releaseLock()
    return true
  } catch {
    drawerPort = null
    return false
  }
}

/**
 * Global keyboard-wedge scanner listener: scanners "type" very fast and end with Enter.
 * Calls onScan when ≥ minLength chars arrive within ~40ms of each other, even when no input has focus.
 */
export function useScanner(onScan: (code: string) => void, enabled = true, minLength = 6) {
  const buf = useRef('')
  const last = useRef(0)
  const cb = useRef(onScan)
  cb.current = onScan
  useEffect(() => {
    if (!enabled) return
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
      const now = Date.now()
      if (now - last.current > 50) buf.current = ''
      last.current = now
      if (e.key === 'Enter') {
        if (buf.current.length >= minLength) { cb.current(buf.current); e.preventDefault() }
        buf.current = ''
      } else if (e.key.length === 1) buf.current += e.key
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [enabled, minLength])
}
