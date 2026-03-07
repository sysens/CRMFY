"use client"

export function downloadFile(url: string, fileName?: string): void {
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.target = "_blank"
  anchor.rel = "noopener noreferrer"
  if (fileName) {
    anchor.download = fileName
  }

  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

export function printFile(url: string, title?: string): void {
  const printWindow = window.open("", "_blank", "noopener,noreferrer,width=960,height=720")
  if (!printWindow) {
    window.open(url, "_blank", "noopener,noreferrer")
    return
  }

  const safeTitle = title ?? "Fayl"
  printWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>${safeTitle}</title>
        <style>
          html, body { margin: 0; height: 100%; background: #111; }
          iframe { border: 0; width: 100%; height: 100%; }
        </style>
      </head>
      <body>
        <iframe src="${url}" onload="setTimeout(() => window.print(), 250)"></iframe>
      </body>
    </html>
  `)
  printWindow.document.close()
  printWindow.focus()
}
